// Every AI button in the app calls a function in this file. Each one sends an
// action name and content to /api/generate, which holds the prompts and the
// Claude API key. No prompt text or key is in the app.
//
// The user sees one button per folder, "Generate content". Behind it, in order:
//   1. buildTopicTable: the folder's new files are read once into its topic
//      table (saved on the device; the user never sees it as a table).
//   2. generateFlashcards / addMoreFlashcards: Claude fills question rows for
//      the topics; every row becomes a multiple-choice flashcard.
//   3. generateLesson: each new or changed topic gets a visual lesson, made
//      from the topic and its questions.
// When everything is made, the same button reads "Generate more flashcards".

import { useSyncExternalStore } from 'react'
import {
  db,
  getSyllabus,
  getTopicsForFolder,
  type LessonExample,
  type LessonStep,
  type PracticeQuestion,
  type Topic,
  type TopicLesson,
} from '../db.ts'
import { getAccessToken, setCredits } from '../auth.ts'

export class GenerateError extends Error {}

// Thrown when the user taps Cancel. Nothing from a cancelled request is saved.
export class CancelledError extends GenerateError {
  constructor() {
    super('Cancelled.')
  }
}

// Vercel accepts request bodies up to 4.5 MB.
const MAX_BODY_BYTES = 4_000_000
// Files are sent to buildTopicTable in batches of about this much text.
const BATCH_CHARS = 2_500_000
// Topics are sent to the flashcard actions this many at a time.
const TOPICS_PER_REQUEST = 10

// ---------- What is running right now ----------
// Shared by every copy of a button, so the same folder or topic shows
// "Generating…" on every screen and can't be started twice.

const running = new Set<string>()
const listeners = new Set<() => void>()
let snapshot = ''

function setRunning(key: string, on: boolean) {
  if (on) running.add(key)
  else running.delete(key)
  snapshot = [...running].sort().join('|')
  listeners.forEach((l) => l())
}

// Each run can be cancelled with cancelRun(key). A run started inside another
// (a lesson inside "Generate content") is cancelled with it.
const controllers = new Map<string, AbortController>()

async function exclusively<T>(
  key: string,
  work: (signal: AbortSignal) => Promise<T>,
  parent?: AbortSignal,
): Promise<T> {
  if (running.has(key)) throw new GenerateError('This is already being generated.')
  const controller = new AbortController()
  const relay = () => controller.abort()
  parent?.addEventListener('abort', relay)
  if (parent?.aborted) controller.abort()
  controllers.set(key, controller)
  setRunning(key, true)
  try {
    return await work(controller.signal)
  } catch (e) {
    if (controller.signal.aborted) throw new CancelledError()
    throw e
  } finally {
    parent?.removeEventListener('abort', relay)
    controllers.delete(key)
    setRunning(key, false)
  }
}

// "Cancel" on a running button.
export function cancelRun(key: string): void {
  controllers.get(key)?.abort()
}

export function useIsRunning(key: string): boolean {
  const current = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => snapshot,
  )
  return current.split('|').includes(key)
}

export function useIsGenerating(folderId: number): boolean {
  return useIsRunning(`content:${folderId}`)
}

// ---------- Progress messages ----------
// What a running folder is doing right now, e.g. "Making flashcards…".

const statuses = new Map<string, string>()
let statusVersion = 0

function setStatus(statusKey: string, text: string | null) {
  if (text) statuses.set(statusKey, text)
  else statuses.delete(statusKey)
  statusVersion++
  listeners.forEach((l) => l())
}

export function useStatus(statusKey: string): string | null {
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => statusVersion,
  )
  return statuses.get(statusKey) ?? null
}

// ---------- Talking to the server ----------

async function callGenerate(payload: Record<string, unknown>, signal: AbortSignal): Promise<Record<string, unknown>> {
  if (signal.aborted) throw new CancelledError()
  if (!navigator.onLine) throw new GenerateError('Needs internet. Connect and try again.')

  const body = JSON.stringify(payload)
  if (new Blob([body]).size > MAX_BODY_BYTES) {
    throw new GenerateError('This is too much text to send at once. Split the folder’s content into smaller folders.')
  }

  const token = await getAccessToken()
  if (!token) throw new GenerateError('Sign in to generate content.')

  let response: Response
  try {
    response = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body,
      signal,
    })
  } catch {
    if (signal.aborted) throw new CancelledError()
    throw new GenerateError('Couldn’t reach the server. Check your connection and try again.')
  }

  const data = await response.json().catch(() => null)
  // The server reports the account's credit balance after each request.
  if (typeof data?.credits === 'number') setCredits(data.credits)
  if (signal.aborted) throw new CancelledError() // cancelled while Claude was working: don't save
  if (response.ok && data) return data
  if (typeof data?.error === 'string') throw new GenerateError(data.error)
  if (response.status === 504) {
    throw new GenerateError('This took too long and was stopped. Try again, or split the folder’s content.')
  }
  throw new GenerateError(`Something went wrong on the server (error ${response.status}). Try again.`)
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
const key = (s: string) => s.trim().toLowerCase()
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const topicRow = (t: Topic) => ({ topic: t.name, courseContent: t.courseContent, explanation: t.explanation })

async function folderContext(folderId: number) {
  const folder = await db.folders.get(folderId)
  if (!folder) throw new GenerateError('This folder no longer exists.')
  const studyClass = await db.classes.get(folder.classId)
  const syllabus = await getSyllabus(folder.classId)
  return {
    folder,
    className: studyClass?.name ?? '',
    folderName: folder.name,
    courseDescription: syllabus?.extractedText?.slice(0, 20000) ?? '',
  }
}

// ---------- 1. Topic table ----------

// Files whose text has been read but not yet put into the topic table.
async function unreadFiles(folderId: number) {
  const items = await db.files.where('folderId').equals(folderId).sortBy('createdAt')
  return items.filter((i) => i.extractedText && !i.inTopicTable)
}

// Reads the folder's new files into its topic table and marks them as read.
// Returns the ids of the topics it added and of the topics it updated.
async function readIntoTopicTable(
  folderId: number,
  signal: AbortSignal,
): Promise<{ added: number[]; updated: number[] }> {
  const { folder, className, folderName, courseDescription } = await folderContext(folderId)
  const files = await unreadFiles(folderId)
  const topicsWanted = folder.topicsWanted?.trim() ?? ''
  const newWanted = topicsWanted !== '' && topicsWanted !== (folder.topicsWantedRead ?? '')
  const added: number[] = []
  const updated: number[] = []
  if (files.length === 0 && !newWanted) return { added, updated }

  // Send the files in batches so a very large folder still fits. With no new
  // files but new wanted topics, one batch with no files is sent.
  const batches: (typeof files)[] = [[]]
  let size = 0
  for (const f of files) {
    const length = f.extractedText!.length
    if (size + length > BATCH_CHARS && batches[batches.length - 1].length > 0) {
      batches.push([])
      size = 0
    }
    batches[batches.length - 1].push(f)
    size += length
  }

  for (const batch of batches) {
    const existing = await getTopicsForFolder(folderId)
    const data = await callGenerate({
      action: 'buildTopicTable',
      className,
      folderName,
      files: batch.map((f) => ({ name: f.name, text: f.extractedText })),
      existingTopics: existing.map(topicRow),
      courseDescription,
      topicsWanted,
    }, signal)
    const rows = Array.isArray(data.topics) ? data.topics : []
    await db.transaction('rw', db.topics, db.files, async () => {
      let order = Math.max(0, ...existing.map((t) => t.order))
      for (const row of rows) {
        if (!isText(row?.topic) || !isText(row?.courseContent) || !isText(row?.explanation)) continue
        const match = existing.find((t) => key(t.name) === key(row.topic))
        if (match) {
          const sources = [match.sourceFiles, row.sourceFiles].filter(isText).join('; ')
          await db.topics.update(match.id, {
            sourceFiles: sources,
            courseContent: row.courseContent,
            explanation: row.explanation,
          })
          if (!added.includes(match.id) && !updated.includes(match.id)) updated.push(match.id)
        } else {
          const id = await db.topics.add({
            classId: folder.classId,
            folderId,
            name: row.topic.trim(),
            sourceFiles: isText(row.sourceFiles) ? row.sourceFiles : '',
            courseContent: row.courseContent,
            explanation: row.explanation,
            order: ++order,
            createdAt: Date.now(),
          })
          added.push(id)
        }
      }
      for (const f of batch) await db.files.update(f.id, { inTopicTable: true })
    })
  }
  if (topicsWanted) await db.folders.update(folderId, { topicsWantedRead: topicsWanted })
  return { added, updated }
}

// ---------- 2. Flashcards ----------

// Asks Claude for question rows: 5 for each topic in `fresh`
// (generateFlashcards), 3 for each topic in `more` (addMoreFlashcards).
// Every row becomes a flashcard under its topic. Returns how many were made.
async function askForQuestions(folderId: number, fresh: Topic[], more: Topic[], signal: AbortSignal): Promise<number> {
  const { folder, className, folderName } = await folderContext(folderId)
  const topics = await getTopicsForFolder(folderId)
  const cards = await db.flashcards.where('folderId').equals(folderId).toArray()
  const questionsOf = (t: Topic) => cards.filter((c) => c.topicId === t.id).map((c) => c.question)
  const byName = new Map(topics.map((t) => [key(t.name), t]))

  let made = 0
  for (const [action, group] of [
    ['generateFlashcards', fresh],
    ['addMoreFlashcards', more],
  ] as const) {
    for (let i = 0; i < group.length; i += TOPICS_PER_REQUEST) {
      const chunk = group.slice(i, i + TOPICS_PER_REQUEST)
      const data = await callGenerate({
        action,
        className,
        folderName,
        topics: chunk.map((t) => ({ ...topicRow(t), existingQuestions: questionsOf(t) })),
      }, signal)
      const now = Date.now()
      const rows = (Array.isArray(data.rows) ? data.rows : [])
        .filter((r) => isText(r?.question) && isText(r?.correctAnswer) && Array.isArray(r?.wrongAnswers))
        .flatMap((r, n) => {
          const topic = byName.get(key(String(r.topic)))
          if (!topic) return []
          return [
            {
              classId: folder.classId,
              folderId,
              topicId: topic.id,
              question: r.question.trim(),
              correctAnswer: r.correctAnswer.trim(),
              wrongAnswers: (r.wrongAnswers as unknown[]).filter(isText).slice(0, 3),
              createdAt: now + n,
            },
          ]
        })
        .filter((r) => r.wrongAnswers.length === 3)
      await db.flashcards.bulkAdd(rows)
      made += rows.length
    }
  }
  return made
}

// ---------- 3. Lessons ----------

const lessonText = (l: TopicLesson) =>
  [l.explanation, ...l.steps.map((s, i) => `Step ${i + 1}: ${s.explanation}`)].join('\n')

function readSteps(v: unknown): LessonStep[] {
  return (Array.isArray(v) ? v : [])
    .filter((s) => isText(s?.explanation))
    .map((s) => ({ visual: s.visual ?? null, explanation: s.explanation }))
}

// Makes (or remakes) the visual lesson for one topic.
export async function generateTopicLesson(topicId: number, parent?: AbortSignal): Promise<string> {
  return exclusively(`topicLesson:${topicId}`, async (signal) => {
    const topic = await db.topics.get(topicId)
    if (!topic) throw new GenerateError('This topic no longer exists.')
    const studyClass = await db.classes.get(topic.classId)
    const questions = (await db.flashcards.where('topicId').equals(topicId).toArray()).map((c) => ({
      question: c.question,
      correctAnswer: c.correctAnswer,
    }))
    const data = await callGenerate({
      action: 'generateLesson',
      className: studyClass?.name ?? '',
      topic: topicRow(topic),
      questions,
    }, signal)
    const lesson = data.lesson as Record<string, unknown> | undefined
    const steps = readSteps(lesson?.steps)
    if (!lesson || !isText(lesson.explanation) || steps.length === 0) {
      throw new GenerateError('The lesson came back in the wrong format. Try again.')
    }
    const practice = lesson.practiceQuestion as PracticeQuestion | null
    await db.transaction('rw', db.topicLessons, async () => {
      await db.topicLessons.where('topicId').equals(topicId).delete()
      await db.topicLessons.add({
        classId: topic.classId,
        folderId: topic.folderId,
        topicId,
        explanation: lesson.explanation as string,
        steps,
        practiceQuestions: practice && isText(practice.question) ? [practice] : [],
        examples: [],
        createdAt: Date.now(),
      })
    })
    return 'Lesson ready.'
  }, parent)
}

// "Another practice question" at the end of a topic's lesson.
export async function addPracticeQuestion(topicId: number): Promise<string> {
  return exclusively(`practice:${topicId}`, async (signal) => {
    const { topic, lesson, className } = await lessonContext(topicId)
    const data = await callGenerate({
      action: 'generateAnotherQuestionInLesson',
      className,
      topic: topicRow(topic),
      lessonText: lessonText(lesson),
      previous: lesson.practiceQuestions.map((q) => q.question),
    }, signal)
    const q = data.practiceQuestion as PracticeQuestion | undefined
    if (!q || !isText(q.question) || !isText(q.answer)) throw new GenerateError('The question came back in the wrong format.')
    await db.topicLessons.update(lesson.id, { practiceQuestions: [...lesson.practiceQuestions, q] })
    return 'Added a practice question.'
  })
}

// "New example" in a topic's lesson.
export async function addLessonExample(topicId: number): Promise<string> {
  return exclusively(`example:${topicId}`, async (signal) => {
    const { topic, lesson, className } = await lessonContext(topicId)
    const data = await callGenerate({
      action: 'generateNewExampleForLesson',
      className,
      topic: topicRow(topic),
      lessonText: lessonText(lesson),
      previous: lesson.examples.map((e) => e.title),
    }, signal)
    const raw = data.example as Record<string, unknown> | undefined
    const steps = readSteps(raw?.steps)
    if (!raw || steps.length === 0) throw new GenerateError('The example came back in the wrong format.')
    const example: LessonExample = { title: isText(raw.title) ? raw.title : 'New example', steps }
    await db.topicLessons.update(lesson.id, { examples: [...lesson.examples, example] })
    return 'Added a new example.'
  })
}

async function lessonContext(topicId: number) {
  const topic = await db.topics.get(topicId)
  const lesson = await db.topicLessons.where('topicId').equals(topicId).first()
  if (!topic || !lesson) throw new GenerateError('Make the lesson for this topic first.')
  const studyClass = await db.classes.get(topic.classId)
  return { topic, lesson, className: studyClass?.name ?? '' }
}

// ---------- What a folder still needs ----------

export interface FolderState {
  hasText: boolean // some content has readable text, or topics the user wants covered
  reading: boolean // some upload's text is still being read
  newFiles: number // files not read into the topic table yet
  newTopicsWanted: boolean // "Topics you want covered" changed since it was last read
  topics: number
  topicsWithoutQuestions: number
  topicsWithoutLesson: number
  flashcards: number
  lessons: number
}

export async function getFolderState(folderId: number): Promise<FolderState> {
  const folder = await db.folders.get(folderId)
  const wanted = folder?.topicsWanted?.trim() ?? ''
  const items = await db.files.where('folderId').equals(folderId).toArray()
  const topics = await db.topics.where('folderId').equals(folderId).toArray()
  const cards = await db.flashcards.where('folderId').equals(folderId).toArray()
  const lessons = await db.topicLessons.where('folderId').equals(folderId).toArray()
  const withQuestions = new Set(cards.map((c) => c.topicId))
  const withLesson = new Set(lessons.map((l) => l.topicId))
  return {
    hasText: items.some((i) => i.extractedText) || wanted !== '',
    reading: items.some((i) => i.extractedText === null && !i.extractionError),
    newFiles: items.filter((i) => i.extractedText && !i.inTopicTable).length,
    newTopicsWanted: wanted !== '' && wanted !== (folder?.topicsWantedRead ?? ''),
    topics: topics.length,
    topicsWithoutQuestions: topics.filter((t) => !withQuestions.has(t.id)).length,
    topicsWithoutLesson: topics.filter((t) => !withLesson.has(t.id)).length,
    flashcards: cards.length,
    lessons: lessons.length,
  }
}

// True when the folder has something new to make: unread files, or topics
// still missing their flashcards or lesson. Then the button reads "Generate
// content"; otherwise "Generate more flashcards".
export function needsContent(state: FolderState): boolean {
  return state.newFiles > 0 || state.newTopicsWanted || state.topicsWithoutQuestions > 0 || state.topicsWithoutLesson > 0 || state.topics === 0
}

// ---------- The one function every Generate button calls ----------
// "Generate content":
//   1. reads new files into the topic table (buildTopicTable),
//   2. makes flashcards: 5 for each new topic, 3 more for each topic the new
//      files added to (generateFlashcards / addMoreFlashcards),
//   3. makes a visual lesson for each new or changed topic, and for any topic
//      still without one (generateLesson).
// "Generate more flashcards" (nothing new to make): 3 more per topic.
// Returns a short message saying what happened.

export async function generateForFolder(folderId: number, parent?: AbortSignal): Promise<string> {
  const statusKey = `content:${folderId}`
  return exclusively(statusKey, async (signal) => {
    try {
      const state = await getFolderState(folderId)
      if (!state.hasText) throw new GenerateError('Add content or topics you want covered first.')

      // Nothing new: more flashcards from what's already there.
      if (!needsContent(state)) {
        setStatus(statusKey, 'Making more flashcards…')
        const made = await askForQuestions(folderId, [], await getTopicsForFolder(folderId), signal)
        return made === 0 ? 'No new flashcards were made. Try again.' : `Added ${plural(made, 'flashcard')}.`
      }

      // 1. Read new files.
      let added: number[] = []
      let updated: number[] = []
      if (state.newFiles > 0 || state.newTopicsWanted) {
        setStatus(
          statusKey,
          state.newFiles > 0 ? `Reading ${plural(state.newFiles, 'new file')}…` : 'Reading the topics you asked for…',
        )
        ;({ added, updated } = await readIntoTopicTable(folderId, signal))
      }
      const topics = await getTopicsForFolder(folderId)
      if (topics.length === 0) throw new GenerateError('No study content was found in these files.')

      // 2. Flashcards.
      const cards = await db.flashcards.where('folderId').equals(folderId).toArray()
      const hasQuestions = (t: Topic) => cards.some((c) => c.topicId === t.id)
      const fresh = topics.filter((t) => !hasQuestions(t))
      const more = topics.filter((t) => hasQuestions(t) && updated.includes(t.id))
      setStatus(statusKey, 'Making flashcards…')
      const made = await askForQuestions(folderId, fresh, more, signal)

      // 3. Lessons.
      const withLesson = new Set(
        (await db.topicLessons.where('folderId').equals(folderId).toArray()).map((l) => l.topicId),
      )
      const needLesson = topics.filter((t) => !withLesson.has(t.id) || added.includes(t.id) || updated.includes(t.id))
      const failed: string[] = []
      for (const [i, t] of needLesson.entries()) {
        setStatus(statusKey, `Making lessons (${i + 1} of ${needLesson.length})…`)
        try {
          await generateTopicLesson(t.id, signal)
        } catch (e) {
          if (e instanceof CancelledError || signal.aborted) throw new CancelledError()
          if (e instanceof GenerateError && /internet|access code|reach the server|setup problem|credits|sign in|sign-in/i.test(e.message)) throw e
          failed.push(t.name)
        }
      }

      const lessonsMade = needLesson.length - failed.length
      const summary = `Made ${plural(made, 'flashcard')} and ${plural(lessonsMade, 'lesson')}.`
      return failed.length
        ? `${summary} Some lessons didn’t finish (${failed.join(', ')}). Tap Generate content to try them again.`
        : summary
    } finally {
      setStatus(statusKey, null)
    }
  }, parent)
}

// ---------- Several folders at once ----------
// "Generate content for N folders": runs generateForFolder() for each folder.

export interface BulkResult {
  done: number
  failed: { folderName: string; message: string }[]
  cancelled: boolean
}

export async function generateForFolders(
  folderIds: number[],
  onProgress: (finished: number) => void,
  signal: AbortSignal,
): Promise<BulkResult> {
  const result: BulkResult = { done: 0, failed: [], cancelled: false }
  for (const [i, folderId] of folderIds.entries()) {
    if (signal.aborted) {
      result.cancelled = true
      break
    }
    try {
      await generateForFolder(folderId, signal)
      result.done++
    } catch (e) {
      if (e instanceof CancelledError || signal.aborted) {
        result.cancelled = true
        break
      }
      const folder = await db.folders.get(folderId)
      result.failed.push({
        folderName: folder?.name ?? 'A folder',
        message: e instanceof Error ? e.message : 'Something went wrong.',
      })
      // Without internet or a valid code, the rest would fail the same way.
      if (e instanceof GenerateError && /internet|access code|reach the server|setup problem|credits|sign in|sign-in/i.test(e.message)) break
    }
    onProgress(i + 1)
  }
  return result
}
