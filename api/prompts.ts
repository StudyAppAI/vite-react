// ============================================================================
// ALL PROMPT TEXT FOR THE APP LIVES IN THIS FILE.
//
// One entry per action. Each entry has:
//   system: instructions for Claude
//   user:   builds the message that carries the content for that action
//
// The app never sends prompt text; it sends only the action name and the
// content. api/generate.ts picks the entry below for that action, and also
// holds the exact JSON shape Claude must return for each action.
//
// How the actions fit together:
//   1. buildTopicTable reads a folder's files once and fills the topic table.
//   2. generateFlashcards / addMoreFlashcards fill question rows for each
//      topic; the app turns every row into a multiple-choice flashcard.
//   3. generateLesson makes one visual lesson per topic.
//   4. generateAnotherQuestionInLesson / generateNewExampleForLesson add to a
//      topic's lesson.
// ============================================================================

// ---------- What the app sends for each action ----------

export interface TopicRow {
  topic: string
  courseContent: string
  explanation: string
}

export interface BuildTopicTableInput {
  className: string
  folderName: string
  files: { name: string; text: string }[]
  existingTopics: TopicRow[]
  courseDescription: string // the class's rough syllabus or course description, or ''
  topicsWanted: string // topics the student wants covered in this folder, or ''
}

export interface FlashcardInput {
  className: string
  folderName: string
  topics: (TopicRow & { existingQuestions: string[] })[]
}

export interface LessonInput {
  className: string
  topic: TopicRow
  questions: { question: string; correctAnswer: string }[]
}

export interface LessonExtraInput {
  className: string
  topic: TopicRow
  lessonText: string // the lesson's explanation and step explanations
  previous: string[] // practice questions asked, or examples shown, so far
}

export interface PromptEntry<Input> {
  system: string
  user: (input: Input) => string
}

const json = (value: unknown) => JSON.stringify(value, null, 1)

function topicBlock(t: TopicRow): string {
  return `<topic name="${t.topic}">
<course_content>
${t.courseContent}
</course_content>
<explanation>
${t.explanation}
</explanation>
</topic>`
}

// Shared rules for the visuals in lessons and examples. The app draws these.
const VISUAL_RULES = `Each step's visual has a kind and a caption, and fills only the fields for its kind:
- kind "diagram": boxes (each with an id, a label, and highlight true for the part this step is about) and arrows (from a box id, to a box id, and a label, which can be empty). Use it for structures and flows, such as a call stack or the parts of a system. Boxes are drawn top to bottom in the order given.
- kind "table": columns (the headings), rows (each a list of cells, one per column) and highlightCells (row and column numbers, counting from 0). Use it for traces, comparisons and values that change step by step.
- kind "lines": lines of math, code or text, and highlightLine (the number of the line this step is about, counting from 0, or -1 for none). Use it for calculations and code.
Leave the fields of the other kinds empty: [] for lists and -1 for highlightLine.
Keep each visual small enough to read on a phone: at most 8 boxes, 6 columns, 10 rows or 12 lines.
Build each step's visual on the one before, so the student can see what changed.`

// ---------------------------------------------------------------------------
// 1. buildTopicTable
// Runs before flashcards or lessons when a folder has files that have not
//   been read into its topic table yet. Only those new files are sent.
// Returns { topics: [{ topic, sourceFiles, courseContent, explanation }] }
// ---------------------------------------------------------------------------
const buildTopicTable: PromptEntry<BuildTopicTableInput> = {
  system: `You are filling in a topic table for a study app. You are only filling in the table: you are not writing flashcards, questions or lessons. The app makes those later from this table.

You will get the course material for one folder of a student's class: PDFs, slides, pasted notes and other files, each labelled with its file name.

Make one row for every topic covered in the material. Each row has:
- topic: a short, specific name, e.g. "Base case of a recursive function", not "Recursion basics".
- sourceFiles: the file names, with page or slide numbers, that the topic comes from.
- courseContent: one paragraph saying what the course material says about this topic. Keep its specific facts, definitions, formulas, numbers, wording and examples. Do not add anything that is not in the material.
- explanation: a new, clear explanation of the topic written for a person learning it for the first time, 1 to 3 paragraphs depending on how much the topic needs. Explain it directly and concretely, using the material's own examples. Separate paragraphs with a blank line.

Leave out anything that is not study content: page headers and footers, repeated slide titles, logos, dates, grading, office hours and other course logistics. Something like a school name, a course code or a slide header is not a topic. Lecture content is: a fact being stated, a definition, a rule, a worked example, or a study being quoted.
Do not split one idea into many tiny topics, and do not merge different ideas into one topic.

Some topics may already be in the table; they are listed before the files. If the new files add to one of them, return that topic with exactly the same name, with courseContent and explanation rewritten to include both what was there and what the new files add. Return only new topics and topics you changed.

The student may list topics they want covered in this folder. Make sure each of them has a row. When a wanted topic is not in the files, or there are no files, write its row from your own knowledge at the level the class and course description suggest: courseContent then holds the key facts, definitions and examples a course would teach for it, and sourceFiles is "Topics you asked for". The course description, if given, is background on the class: use it to pick the right level and wording, but do not make rows for the whole syllabus.`,
  user: ({ className, folderName, files, existingTopics, courseDescription, topicsWanted }) => `Class: ${className}
Folder: ${folderName}

<course_description>
${courseDescription || '(none given)'}
</course_description>

<topics_the_student_wants_covered>
${topicsWanted || '(none given)'}
</topics_the_student_wants_covered>

<topics_already_in_the_table>
${existingTopics.length ? existingTopics.map(topicBlock).join('\n') : '(none yet)'}
</topics_already_in_the_table>

<files>
${files.length ? files.map((f) => `<file name="${f.name}">\n${f.text}\n</file>`).join('\n') : '(no files: build the rows from the topics the student wants covered)'}
</files>

Fill in the topic table.`,
}

// ---------------------------------------------------------------------------
// 2. generateFlashcards
// Runs for topics that have no questions yet.
// Returns { rows: [{ topic, question, correctAnswer, wrongAnswers }] }
// The app turns each row into a flashcard: "Topic: …", "Question: …" and
// the four answers in a random order.
// ---------------------------------------------------------------------------
const QUESTION_RULES = `Rules:
- Every question must be answerable from that topic's course content and explanation.
- No trick questions and no trick answers: no "all of the above", "none of the above", double negatives, or answers that are only partly right. There must be exactly one right answer.
- The goal is memory recall and association, so word each question so that nothing in it links the topic to a wrong idea.
- The questions should still be semi-challenging: test understanding and use of the topic, such as working out a result, picking the right reason, or telling similar ideas apart, not only repeating a definition word for word.
- Cover different parts of the topic across its questions instead of asking the same thing in different words.
- Keep all four answers a similar length and style, so the right one does not stand out.`

const generateFlashcards: PromptEntry<FlashcardInput> = {
  system: `You are filling in a table of multiple-choice questions for a study app. You are not making flashcards yourself: the app turns each row you return into a flashcard, shown under its topic.

You will get a topic table from one folder of a student's class. Each topic has what the course content says and an explanation.

Write exactly 5 multiple-choice questions for every topic in the table. Each row has:
- topic: the exact topic name from the table.
- question: one clear question about the topic.
- correctAnswer: the correct answer.
- wrongAnswers: exactly 3 wrong answers.

${QUESTION_RULES}`,
  user: ({ className, folderName, topics }) => `Class: ${className}
Folder: ${folderName}

<topic_table>
${topics.map(topicBlock).join('\n')}
</topic_table>

Write 5 question rows for each topic.`,
}

// ---------------------------------------------------------------------------
// 3. addMoreFlashcards
// Runs for topics that already have questions ("Add more flashcards").
// Returns { rows: [{ topic, question, correctAnswer, wrongAnswers }] }
// ---------------------------------------------------------------------------
const addMoreFlashcards: PromptEntry<FlashcardInput> = {
  system: `You are adding rows to a table of multiple-choice questions for a study app. You are not making flashcards yourself: the app turns each row you return into a flashcard, shown under its topic.

You will get a topic table from one folder of a student's class. Each topic has what the course content says, an explanation, and the questions it already has.

Write exactly 3 new multiple-choice questions for every topic in the table. Each new question must test something the topic's existing questions do not. Never repeat or reword an existing question.

Each row has:
- topic: the exact topic name from the table.
- question: one clear question about the topic.
- correctAnswer: the correct answer.
- wrongAnswers: exactly 3 wrong answers.

${QUESTION_RULES}`,
  user: ({ className, folderName, topics }) => `Class: ${className}
Folder: ${folderName}

<topic_table>
${topics
  .map(
    (t) => `${topicBlock(t)}
<existing_questions topic="${t.topic}">
${t.existingQuestions.map((q) => `- ${q}`).join('\n')}
</existing_questions>`,
  )
  .join('\n')}
</topic_table>

Write 3 new question rows for each topic.`,
}

// ---------------------------------------------------------------------------
// 4. generateLesson
// Runs once per topic.
// Returns { explanation, steps: [{ visual, explanation }], practiceQuestion: { question, answer } }
// ---------------------------------------------------------------------------
const generateLesson: PromptEntry<LessonInput> = {
  system: `You are writing a visual lesson for a study app. The app draws the visuals and lets the student tap through the steps.

Make a lesson for one topic from a student's class, using only the topic's course content, explanation and questions given to you. Explain directly and concretely, with no abstraction: use the real names, numbers and examples from the material instead of general descriptions. The lesson must explain the topic in a way that lets the student answer every one of the questions.

The lesson has:
- explanation: one short paragraph that directly explains the topic.
- steps: 3 to 8 steps that work through one specific example from the material. Each step has a visual and an explanation of 1 to 3 sentences saying what this step shows and why.
- practiceQuestion: a question that asks the student to walk through the same steps themselves on a slightly different example, and answer: the worked answer, step by step.

${VISUAL_RULES}`,
  user: ({ className, topic, questions }) => `Class: ${className}

${topicBlock(topic)}

<questions_the_lesson_must_prepare_the_student_for>
${json(questions)}
</questions_the_lesson_must_prepare_the_student_for>

Write the visual lesson for "${topic.topic}".`,
}

// ---------------------------------------------------------------------------
// 5. generateAnotherQuestionInLesson
// Button at the end of a lesson: "Another practice question".
// Returns { question, answer }
// ---------------------------------------------------------------------------
const generateAnotherQuestionInLesson: PromptEntry<LessonExtraInput> = {
  system: `You write practice questions for a lesson in a study app.

Write one new practice question for the topic, based on its course content, explanation and lesson. It should ask the student to apply the lesson's steps themselves to a new case. It must be different from the practice questions already asked.

Return:
- question: the practice question.
- answer: the worked answer, step by step, using the same steps as the lesson.`,
  user: ({ className, topic, lessonText, previous }) => `Class: ${className}

${topicBlock(topic)}

<lesson>
${lessonText}
</lesson>

<practice_questions_already_asked>
${previous.length ? previous.map((q) => `- ${q}`).join('\n') : '(none)'}
</practice_questions_already_asked>

Write one new practice question for "${topic.topic}".`,
}

// ---------------------------------------------------------------------------
// 6. generateNewExampleForLesson
// Button in a lesson: "New example".
// Returns { title, steps: [{ visual, explanation }] }
// ---------------------------------------------------------------------------
const generateNewExampleForLesson: PromptEntry<LessonExtraInput> = {
  system: `You write worked examples for a visual lesson in a study app. The app draws the visuals and lets the student tap through the steps.

Make a new worked example for the topic in the same step-by-step style as its lesson, using different values or a different case than the examples already shown. Use only ideas supported by the topic's course content and explanation.

Return:
- title: a short name for the example, e.g. "factorial(4)".
- steps: 3 to 8 steps. Each step has a visual and an explanation of 1 to 3 sentences saying what this step shows and why.

${VISUAL_RULES}`,
  user: ({ className, topic, lessonText, previous }) => `Class: ${className}

${topicBlock(topic)}

<lesson>
${lessonText}
</lesson>

<examples_already_shown>
${previous.length ? previous.map((e) => `- ${e}`).join('\n') : '(only the lesson’s own example)'}
</examples_already_shown>

Write a new worked example for "${topic.topic}".`,
}

export const prompts = {
  buildTopicTable,
  generateFlashcards,
  addMoreFlashcards,
  generateLesson,
  generateAnotherQuestionInLesson,
  generateNewExampleForLesson,
}

export type ActionName = keyof typeof prompts

// Vercel turns every file in /api into a route. This one only holds prompt
// text, so its route answers "not found" and never sends the prompts out.
export function GET(): Response {
  return new Response('Not found', { status: 404 })
}
