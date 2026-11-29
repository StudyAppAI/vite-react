// Every AI button in the app calls a function in this file. Each one sends an
// action name and content to /api/generate, which holds the prompts and the
// Claude API key. No prompt text or key is in the app.
//
// How it fits together:
//   1. A folder's files are read once into its topic table (buildTopicTable).
//   2. Claude fills question rows for each topic; every row becomes a
//      multiple-choice flashcard (generateFlashcards / addMoreFlashcards).
//   3. Each topic gets a visual lesson (generateLesson), which can get more
//      practice questions and examples later.

import { useSyncExternalStore } from 'react'
import {
  db,
  getTopicsForFolder,
  type LessonExample,
  type LessonStep,
  type PracticeQuestion,
  type Topic,
  type TopicLesson,
} from '../db.ts'
import { getToken } from '../auth.ts'

export type GenerateKind = 'flashcards' | 'lesson'

export class GenerateError extends Error {}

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

async function exclusively<T>(key: string, work: () => Promise<T>): Promise<T> {
  if (running.has(key)) throw new GenerateError('This is already being generated.')
  setRunning(key, true)
  try {
    return await work()
  } finally {
    setRunning(key, false)
  }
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

export function useIsGenerating(folderId: number, kind: GenerateKind): boolean {
  return useIsRunning(`${kind}:${folderId}`)
}

// ---------- Talking to the server ----------

async function callGenerate(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!navigator.onLine) throw new GenerateError('Needs internet. Connect and try again.')

  const body = JSON.stringify(payload)
  if (new Blob([body]).size > MAX_BODY_BYTES) {
    throw new GenerateError('This is too much text to send at once. Split the folder’s content into smaller folders.')
  }

  let response: Response
  try {
    response = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${getToken() ?? ''}` },
      body,
    })
  } catch {
    throw new GenerateError('Couldn’t reach the server. Check your connection and try again.')
  }

  const data = await response.json().catch(() => null)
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
  return { folder, className: studyClass?.name ?? '', folderName: folder.name }
}

// ---------- 1. Topic table ----------

// Files whose text has been read but not yet put into the topic table.
async function unreadFiles(folderId: number) {
  const items = await db.files.where('folderId').equals(folderId).sortBy('createdAt')
  return items.filter((i) => i.extractedText && !i.inTopicTable)
}

// Reads the folder's new files into its topic table and marks them as read.
// Returns the ids of the topics it added and of the topics it updated.
async function readIntoTopicTable(folderId: number): Promise<{ added: number[]; updated: number[] }> {
  const { folder, className, folderName } = await folderContext(folderId)
  const files = await unreadFiles(folderId)
  const added: number[] = []
  const updated: number[] = []
  if (files.length === 0) return { added, updated }

  // Send the files in batches so a very large folder still fits.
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
    })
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
  return { added, updated }
}

// Makes sure the topic table has every file in it, and returns its topics.
async function topicsReady(folderId: number): Promise<Topic[]> {
  if ((await unreadFiles(folderId)).length > 0) await readIntoTopicTable(folderId)
  const topics = await getTopicsForFolder(folderId)
  if (topics.length === 0) throw new GenerateError('Add content first.')
  return topics
}

// ---------- 2. Flashcards ----------

// "Generate flashcards", when the folder has files not read yet:
//   1. buildTopicTable reads those files into the topic table, then
//   2. generateFlashcards makes 5 questions for each new topic, and
//      addMoreFlashcards makes 3 for each existing topic the files added to.
// "Add more flashcards", when every file has been read: works from the topic
//   table only, 3 more questions per topic (5 for a topic with none).
// Every row Claude returns becomes a flashcard under its topic.
// Returns how many flashcards were added.
async function fillQuestions(folderId: number): Promise<number> {
  const { folder, className, folderName } = await folderContext(folderId)
  const hasNewFiles = (await unreadFiles(folderId)).length > 0
  const { added, updated } = hasNewFiles ? await readIntoTopicTable(folderId) : { added: [], updated: [] }

  const topics = await getTopicsForFolder(folderId)
  if (topics.length === 0) throw new GenerateError('Add content first.')
  const cards = await db.flashcards.where('folderId').equals(folderId).toArray()
  const questionsOf = (t: Topic) => cards.filter((c) => c.topicId === t.id).map((c) => c.question)

  // Which topics to ask about.
  const wanted = hasNewFiles ? topics.filter((t) => added.includes(t.id) || updated.includes(t.id)) : topics
  const fresh = wanted.filter((t) => questionsOf(t).length === 0)
  const more = wanted.filter((t) => questionsOf(t).length > 0)
  // Also cover any older topic that somehow has no questions yet.
  if (hasNewFiles) fresh.push(...topics.filter((t) => !wanted.includes(t) && questionsOf(t).length === 0))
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
      })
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
export async function generateTopicLesson(topicId: number): Promise<string> {
  return exclusively(`topicLesson:${topicId}`, async () => {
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
    })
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
  })
}

// Makes lessons for the folder's topics: the ones without a lesson, or every
// topic when all of them already have one ("Regenerate lesson").
async function fillLessons(folderId: number): Promise<string> {
  const topics = await topicsReady(folderId)
  const have = new Set((await db.topicLessons.where('folderId').equals(folderId).toArray()).map((l) => l.topicId))
  const missing = topics.filter((t) => !have.has(t.id))
  const todo = missing.length > 0 ? missing : topics
  const failed: string[] = []
  for (const t of todo) {
    try {
      await generateTopicLesson(t.id)
    } catch (e) {
      if (e instanceof GenerateError && /internet|access code|reach the server/i.test(e.message)) throw e
      failed.push(`${t.name}: ${e instanceof Error ? e.message : 'failed'}`)
    }
  }
  const made = todo.length - failed.length
  return failed.length
    ? `Made lessons for ${plural(made, 'topic')}. ${failed.join(' ')}`
    : `Made lessons for ${plural(made, 'topic')}.`
}

// "Another practice question" at the end of a topic's lesson.
export async function addPracticeQuestion(topicId: number): Promise<string> {
  return exclusively(`practice:${topicId}`, async () => {
    const { topic, lesson, className } = await lessonContext(topicId)
    const data = await callGenerate({
      action: 'generateAnotherQuestionInLesson',
      className,
      topic: topicRow(topic),
      lessonText: lessonText(lesson),
      previous: lesson.practiceQuestions.map((q) => q.question),
    })
    const q = data.practiceQuestion as PracticeQuestion | undefined
    if (!q || !isText(q.question) || !isText(q.answer)) throw new GenerateError('The question came back in the wrong format.')
    await db.topicLessons.update(lesson.id, { practiceQuestions: [...lesson.practiceQuestions, q] })
    return 'Added a practice question.'
  })
}

// "New example" in a topic's lesson.
export async function addLessonExample(topicId: number): Promise<string> {
  return exclusively(`example:${topicId}`, async () => {
    const { topic, lesson, className } = await lessonContext(topicId)
    const data = await callGenerate({
      action: 'generateNewExampleForLesson',
      className,
      topic: topicRow(topic),
      lessonText: lessonText(lesson),
      previous: lesson.examples.map((e) => e.title),
    })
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

// ---------- The function every folder Generate button calls ----------
// kind "flashcards": Generate flashcards / Add more flashcards.
// kind "lesson": Generate interactive lesson / Regenerate lesson.
// Returns a short message saying what happened.

export async function generateForFolder(folderId: number, kind: GenerateKind): Promise<string> {
  return exclusively(`${kind}:${folderId}`, async () => {
    if (kind === 'lesson') return fillLessons(folderId)
    const added = await fillQuestions(folderId)
    return added === 0 ? 'No new flashcards were made. Try again.' : `Added ${plural(added, 'flashcard')}.`
  })
}

// ---------- Several folders at once ----------
// Used by "Generate flashcards for N folders" and "Generate lessons for N
// folders". Runs generateForFolder() for each folder in turn.

export interface BulkResult {
  done: number
  failed: { folderName: string; message: string }[]
}

export async function generateForFolders(
  folderIds: number[],
  kind: GenerateKind,
  onProgress: (finished: number) => void,
): Promise<BulkResult> {
  const result: BulkResult = { done: 0, failed: [] }
  for (const [i, folderId] of folderIds.entries()) {
    try {
      await generateForFolder(folderId, kind)
      result.done++
    } catch (e) {
      const folder = await db.folders.get(folderId)
      result.failed.push({
        folderName: folder?.name ?? 'A folder',
        message: e instanceof Error ? e.message : 'Something went wrong.',
      })
      // Without internet or a valid code, the rest would fail the same way.
      if (e instanceof GenerateError && /internet|access code|reach the server/i.test(e.message)) break
    }
    onProgress(i + 1)
  }
  return result
}
