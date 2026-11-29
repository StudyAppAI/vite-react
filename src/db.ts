import Dexie, { type EntityTable } from 'dexie'

export type FolderType = 'week' | 'topic'

export interface StudyClass {
  id: number
  name: string
  order: number // position within its section
  sectionId: number // the section it is listed under on the Classes page
  createdAt: number
}

// A section that groups classes on the Classes page, e.g. "Current Courses".
export interface ClassSection {
  id: number
  name: string
  order: number
  createdAt: number
}

// A flashcard set the user makes from any folders, e.g. "Midterm" or "Week 2".
export interface StudySet {
  id: number
  name: string
  folderIds: number[]
  order: number
  createdAt: number
}

export interface Folder {
  id: number
  classId: number
  type: FolderType
  name: string
  order: number
  createdAt: number
  topicsWanted?: string // "Topics you want covered", typed by the user
  topicsWantedRead?: string // the topicsWanted text last read into the topic table
}

// What a content item is: an uploaded PDF, PowerPoint or Word file, pasted
// text, or some other uploaded file whose text can't be read.
export type ContentKind = 'pdf' | 'pptx' | 'docx' | 'text' | 'other'

// A content item in a folder, or a class's syllabus (folderId null).
export interface StoredFile {
  id: number
  classId: number
  folderId: number | null
  isSyllabus: boolean
  kind: ContentKind
  name: string
  mimeType: string
  blob: Blob | null // null for pasted text
  extractedText: string | null // null while the text is still being read
  extractionError: string | null
  partCount: number | null // pages in a PDF, slides in a PowerPoint, paragraphs in Word
  inTopicTable: boolean // true once its text has been read into the folder's topic table
  createdAt: number
}

// One row of a folder's topic table, made by Claude from the folder's files.
export interface Topic {
  id: number
  classId: number
  folderId: number
  name: string
  sourceFiles: string // file names (and pages or slides) the topic comes from
  courseContent: string // what the course material says about the topic
  explanation: string // a new, clear explanation for a learner; paragraphs split by blank lines
  order: number
  createdAt: number
}

// A multiple-choice flashcard: one question row under a topic.
export interface Flashcard {
  id: number
  classId: number
  folderId: number
  topicId: number
  question: string
  correctAnswer: string
  wrongAnswers: string[] // three
  createdAt: number
}

export interface ReviewResult {
  id: number
  flashcardId: number
  correct: boolean
  answeredAt: number
}

// A picture in a lesson step. The app draws one of three kinds.
export type Visual =
  | {
      kind: 'diagram' // labelled boxes, top to bottom, joined by arrows
      caption: string
      boxes: { id: string; label: string; highlight: boolean }[]
      arrows: { from: string; to: string; label: string }[]
    }
  | {
      kind: 'table' // rows and columns, some cells highlighted
      caption: string
      columns: string[]
      rows: string[][]
      highlightCells: { row: number; column: number }[]
    }
  | {
      kind: 'lines' // lines of math, code or text, one highlighted
      caption: string
      lines: string[]
      highlightLine: number
    }

export interface LessonStep {
  visual: Visual | null
  explanation: string
}

export interface PracticeQuestion {
  question: string
  answer: string // worked answer, step by step
}

export interface LessonExample {
  title: string
  steps: LessonStep[]
}

// The visual lesson for one topic.
export interface TopicLesson {
  id: number
  classId: number
  folderId: number
  topicId: number
  explanation: string // short paragraph
  steps: LessonStep[]
  practiceQuestions: PracticeQuestion[]
  examples: LessonExample[] // added with "New example"
  createdAt: number
}

// What a content item is, from its file name and type.
export function kindOf(name: string, mimeType: string): ContentKind {
  const lower = name.toLowerCase()
  if (mimeType === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf'
  if (lower.endsWith('.pptx')) return 'pptx'
  if (lower.endsWith('.docx')) return 'docx'
  if (lower.endsWith('.txt') || lower.endsWith('.md') || mimeType.startsWith('text/')) return 'text'
  return 'other'
}

type StudyDB = Dexie & {
  classes: EntityTable<StudyClass, 'id'>
  folders: EntityTable<Folder, 'id'>
  files: EntityTable<StoredFile, 'id'>
  flashcards: EntityTable<Flashcard, 'id'>
  reviewResults: EntityTable<ReviewResult, 'id'>
  topics: EntityTable<Topic, 'id'>
  topicLessons: EntityTable<TopicLesson, 'id'>
  sections: EntityTable<ClassSection, 'id'>
  studySets: EntityTable<StudySet, 'id'>
}

// Opens one study database on this device, with every version step.
function openStudyDb(name: string): StudyDB {
  const db = new Dexie(name) as StudyDB

  // Version 1 was the first release: classes, numbered weeks, and empty
  // lessons/flashcards tables.
  db.version(1).stores({
    classes: '++id, name, createdAt',
    weeks: '++id, classId, [classId+number]',
    lessons: '++id, weekId, createdAt',
    flashcards: '++id, lessonId, createdAt',
  })

  // Version 2: weeks become folders (Week or Topic). Each folder has one deck
  // (its flashcards) and one lesson (unique folderId).
  db.version(2)
    .stores({
      classes: '++id, name, createdAt',
      weeks: null,
      folders: '++id, classId, [classId+order]',
      files: '++id, classId, folderId',
      flashcards: '++id, classId, folderId',
      reviewResults: '++id, flashcardId, answeredAt',
      lessons: '++id, classId, &folderId',
    })
    .upgrade(async (tx) => {
      const weeks = await tx.table('weeks').toArray()
      await tx.table('folders').bulkAdd(
        weeks.map((w) => ({
          classId: w.classId,
          type: 'week',
          name: `Week ${w.number}`,
          order: w.number,
          createdAt: w.createdAt,
        })),
      )
      // Version 1 never had a way to create lessons or flashcards.
      await tx.table('lessons').clear()
      await tx.table('flashcards').clear()
    })

  // Version 3: the flashcards, answers and lessons saved so far were all made
  // by stand-in sample data, not by the user, so they are removed.
  db.version(3)
    .stores({})
    .upgrade(async (tx) => {
      await tx.table('flashcards').clear()
      await tx.table('reviewResults').clear()
      await tx.table('lessons').clear()
    })

  // Version 4: content items get a kind (see kindOf), an extraction error and a part count.

  db.version(4)
    .stores({})
    .upgrade(async (tx) => {
      await tx
        .table('files')
        .toCollection()
        .modify((f) => {
          f.kind = kindOf(f.name, f.mimeType)
          f.extractionError = null
          f.partCount = null
        })
    })

  // Version 5: classes get an order and a label; label table (and a mind map
  // table, removed again in version 6).
  db.version(5)
    .stores({
      labels: '++id, order',
      mindMapNodes: '++id, kind, folderId, parentId',
    })
    .upgrade(async (tx) => {
      const classes = await tx.table('classes').toArray()
      classes.sort((a, b) => a.createdAt - b.createdAt)
      for (const [i, c] of classes.entries()) {
        await tx.table('classes').update(c.id, { order: i + 1, labelId: null })
      }
    })

  // Version 6: the mind map was removed, along with its saved circles.
  db.version(6).stores({ mindMapNodes: null })

  // Version 7: labels become sections, every class belongs to a section
  // (unlabelled classes go into a section called "No label"), and flashcard
  // sets are added.
  db.version(7)
    .stores({
      labels: null,
      sections: '++id, order',
      studySets: '++id, order',
    })
    .upgrade(async (tx) => {
      const labels = await tx.table('labels').toArray()
      for (const l of labels) {
        await tx.table('sections').add({ id: l.id, name: l.name, order: l.order, createdAt: l.createdAt })
      }
      const known = new Set(labels.map((l) => l.id))
      const classes = await tx.table('classes').toArray()
      let noLabelId: number | null = null
      for (const c of classes) {
        let sectionId = known.has(c.labelId) ? c.labelId : null
        if (sectionId === null) {
          if (noLabelId === null) {
            const last = Math.max(0, ...labels.map((l) => l.order))
            noLabelId = (await tx.table('sections').add({ name: 'No label', order: last + 1, createdAt: Date.now() })) as number
          }
          sectionId = noLabelId
        }
        await tx.table('classes').update(c.id, { sectionId, labelId: undefined })
      }
    })

  // Version 8: topic tables, multiple-choice flashcards linked to topics, and
  // one visual lesson per topic. The old front/back flashcards and the old
  // folder lessons can't be shown in the new format, so they are removed.
  db.version(8)
    .stores({
      lessons: null,
      flashcards: '++id, classId, folderId, topicId',
      topics: '++id, classId, folderId',
      topicLessons: '++id, classId, folderId, &topicId',
    })
    .upgrade(async (tx) => {
      await tx.table('flashcards').clear()
      await tx.table('reviewResults').clear()
      await tx.table('files').toCollection().modify((f) => {
        f.inTopicTable = false
      })
    })

  return db
}

// The database the app reads and writes. Each account gets its own; see
// openDatabaseFor(). Before anyone signs in, it is the original database.
export let db: StudyDB = openStudyDb('StudyAppDB')

// The first account that signs in on this device keeps the original
// database (and whatever was already in it). Every other account gets a
// database of its own, so accounts never see each other's data.
const FIRST_ACCOUNT_KEY = 'studyapp.firstAccount'

export function openDatabaseFor(userId: string): void {
  let first: string | null = null
  try {
    first = localStorage.getItem(FIRST_ACCOUNT_KEY)
    if (!first) {
      localStorage.setItem(FIRST_ACCOUNT_KEY, userId)
      first = userId
    }
  } catch {
    first = userId
  }
  const name = first === userId ? 'StudyAppDB' : `StudyAppDB-${userId}`
  if (db.name === name) return
  db.close()
  db = openStudyDb(name)
}

// ---------- Ordering ----------

// Swaps a row's order with its neighbour in the given list (already sorted
// by order). direction -1 moves it up, +1 moves it down.
async function swapOrder(
  tableName: 'folders',
  list: { id: number; order: number }[],
  id: number,
  direction: -1 | 1,
) {
  const i = list.findIndex((item) => item.id === id)
  const j = i + direction
  if (i < 0 || j < 0 || j >= list.length) return
  const a = list[i]
  const b = list[j]
  // Equal orders (possible in old data) would not swap, so space them out.
  const aOrder = a.order === b.order ? b.order + direction : b.order
  const table = db.table(tableName)
  await db.transaction('rw', table, async () => {
    await table.update(a.id, { order: aOrder })
    await table.update(b.id, { order: a.order })
  })
}

// ---------- Classes ----------

export async function getClassesInOrder(): Promise<StudyClass[]> {
  return (await db.classes.toArray()).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
}

// A new class goes at the end of the top section. With no sections yet, a
// section called "My classes" is made for it.
export async function addClass(name: string): Promise<number> {
  return db.transaction('rw', db.classes, db.sections, async () => {
    let section = (await getSectionsInOrder())[0]
    if (!section) {
      const id = await db.sections.add({ name: 'My classes', order: 1, createdAt: Date.now() })
      section = (await db.sections.get(id))!
    }
    const inSection = (await db.classes.toArray()).filter((c) => c.sectionId === section.id)
    const order = Math.max(0, ...inSection.map((c) => c.order)) + 1
    return db.classes.add({ name, order, sectionId: section.id, createdAt: Date.now() })
  })
}

// Saves the Classes list after the user drags a class: the moved class goes
// into the section it was dropped in, and every class gets its new position.
// orderedIds is the whole list, top to bottom.
export async function placeClass(classId: number, sectionId: number, orderedIds: number[]) {
  await db.transaction('rw', db.classes, async () => {
    await db.classes.update(classId, { sectionId })
    for (const [i, id] of orderedIds.entries()) await db.classes.update(id, { order: i + 1 })
  })
}

// ---------- Sections ----------

export async function getSectionsInOrder(): Promise<ClassSection[]> {
  return (await db.sections.toArray()).sort((a, b) => a.order - b.order)
}

export async function addSection(name: string): Promise<number> {
  const sections = await getSectionsInOrder()
  const order = sections.length ? sections[sections.length - 1].order + 1 : 1
  return db.sections.add({ name, order, createdAt: Date.now() })
}

export async function renameSection(sectionId: number, name: string): Promise<void> {
  await db.sections.update(sectionId, { name })
}

// Saves the order of the sections after the user drags one.
export async function setSectionOrder(orderedIds: number[]): Promise<void> {
  await db.transaction('rw', db.sections, async () => {
    for (const [i, id] of orderedIds.entries()) await db.sections.update(id, { order: i + 1 })
  })
}

// Deletes a section. Its classes either move to the end of another section
// (moveTo) or are deleted with everything in them (moveTo null).
export async function deleteSection(sectionId: number, moveTo: number | null): Promise<void> {
  const classes = (await db.classes.toArray()).filter((c) => c.sectionId === sectionId)
  if (moveTo === null) {
    for (const c of classes) await deleteClass(c.id)
  } else {
    const target = (await db.classes.toArray()).filter((c) => c.sectionId === moveTo)
    let order = Math.max(0, ...target.map((c) => c.order))
    for (const c of classes) await db.classes.update(c.id, { sectionId: moveTo, order: ++order })
  }
  await db.sections.delete(sectionId)
}

export async function renameClass(classId: number, name: string): Promise<void> {
  await db.classes.update(classId, { name })
}

export async function deleteClass(classId: number): Promise<void> {
  await db.transaction(
    'rw',
    [db.classes, db.folders, db.files, db.flashcards, db.reviewResults, db.topics, db.topicLessons, db.studySets],
    async () => {
      const folderIds = (await db.folders.where('classId').equals(classId).primaryKeys()) as number[]
      await removeFoldersFromSets(folderIds)
      const cardIds = (await db.flashcards
        .where('classId')
        .equals(classId)
        .primaryKeys()) as number[]
      await db.reviewResults.where('flashcardId').anyOf(cardIds).delete()
      await db.flashcards.where('classId').equals(classId).delete()
      await db.topicLessons.where('classId').equals(classId).delete()
      await db.topics.where('classId').equals(classId).delete()
      await db.files.where('classId').equals(classId).delete()
      await db.folders.where('classId').equals(classId).delete()
      await db.classes.delete(classId)
    },
  )
}

// ---------- Folders ----------

export async function getFoldersForClass(classId: number): Promise<Folder[]> {
  return db.folders
    .where('[classId+order]')
    .between([classId, Dexie.minKey], [classId, Dexie.maxKey])
    .toArray()
}

export async function nextWeekNumber(classId: number): Promise<number> {
  const folders = await db.folders.where('classId').equals(classId).toArray()
  const numbers = folders.map((f) => Number(f.name.match(/^week\s*(\d+)/i)?.[1] ?? 0))
  return Math.max(0, ...numbers) + 1
}

// A folder named "Week 3" is a week; anything else is a topic.
export function folderTypeFromName(name: string): FolderType {
  return /^week\b/i.test(name.trim()) ? 'week' : 'topic'
}

export async function moveFolder(folderId: number, direction: -1 | 1): Promise<void> {
  const folder = await db.folders.get(folderId)
  if (!folder) return
  await swapOrder('folders', await getFoldersForClass(folder.classId), folderId, direction)
}

export async function addFolder(classId: number, name: string): Promise<number> {
  const type = folderTypeFromName(name)
  return db.transaction('rw', db.folders, async () => {
    const last = await db.folders
      .where('[classId+order]')
      .between([classId, Dexie.minKey], [classId, Dexie.maxKey])
      .last()
    return db.folders.add({
      classId,
      type,
      name,
      order: last ? last.order + 1 : 1,
      createdAt: Date.now(),
    })
  })
}

export async function renameFolder(folderId: number, name: string): Promise<void> {
  await db.folders.update(folderId, { name, type: folderTypeFromName(name) })
}

export async function deleteFolder(folderId: number): Promise<void> {
  await db.transaction(
    'rw',
    [db.folders, db.files, db.flashcards, db.reviewResults, db.topics, db.topicLessons, db.studySets],
    async () => {
      await removeFoldersFromSets([folderId])
      const cardIds = (await db.flashcards
        .where('folderId')
        .equals(folderId)
        .primaryKeys()) as number[]
      await db.reviewResults.where('flashcardId').anyOf(cardIds).delete()
      await db.flashcards.where('folderId').equals(folderId).delete()
      await db.topicLessons.where('folderId').equals(folderId).delete()
      await db.topics.where('folderId').equals(folderId).delete()
      await db.files.where('folderId').equals(folderId).delete()
      await db.folders.delete(folderId)
    },
  )
}

// ---------- Content items ----------

function uploadedItem(classId: number, folderId: number | null, file: File) {
  const mimeType = file.type || 'application/octet-stream'
  return {
    classId,
    folderId,
    isSyllabus: folderId === null,
    kind: kindOf(file.name, mimeType),
    name: file.name,
    mimeType,
    blob: file,
    extractedText: null,
    extractionError: null,
    partCount: null,
    inTopicTable: false,
    createdAt: Date.now(),
  }
}

function pastedItem(classId: number, folderId: number | null, name: string, text: string) {
  return {
    classId,
    folderId,
    isSyllabus: folderId === null,
    kind: 'text' as const,
    name,
    mimeType: 'text/plain',
    blob: null,
    extractedText: text,
    extractionError: null,
    partCount: null,
    inTopicTable: false,
    createdAt: Date.now(),
  }
}

export async function setTopicsWanted(folderId: number, text: string) {
  await db.folders.update(folderId, { topicsWanted: text.trim() })
}

// A flashcard the user writes themselves. topicId 0 means no topic.
export async function addCustomFlashcard(
  folderId: number,
  topicId: number,
  question: string,
  correctAnswer: string,
  wrongAnswers: string[],
) {
  const folder = await db.folders.get(folderId)
  if (!folder) return
  await db.flashcards.add({
    classId: folder.classId,
    folderId,
    topicId,
    question,
    correctAnswer,
    wrongAnswers,
    createdAt: Date.now(),
  } as Flashcard)
}

export async function deleteFlashcard(id: number) {
  await db.transaction('rw', db.flashcards, db.reviewResults, async () => {
    await db.reviewResults.where('flashcardId').equals(id).delete()
    await db.flashcards.delete(id)
  })
}

export async function addFilesToFolder(classId: number, folderId: number, files: File[]) {
  await db.files.bulkAdd(files.map((f) => uploadedItem(classId, folderId, f)))
}

export async function addTextToFolder(classId: number, folderId: number, name: string, text: string) {
  await db.files.add(pastedItem(classId, folderId, name, text))
}

export async function getSyllabus(classId: number): Promise<StoredFile | undefined> {
  return db.files
    .where('classId')
    .equals(classId)
    .filter((f) => f.isSyllabus)
    .first()
}

// A class has one syllabus, so a new one replaces the old one.
async function replaceSyllabus(item: Omit<StoredFile, 'id'>) {
  await db.transaction('rw', db.files, async () => {
    await db.files
      .where('classId')
      .equals(item.classId)
      .filter((f) => f.isSyllabus)
      .delete()
    await db.files.add(item)
  })
}

export async function setSyllabusFile(classId: number, file: File): Promise<void> {
  await replaceSyllabus(uploadedItem(classId, null, file))
}

export async function setSyllabusText(classId: number, name: string, text: string) {
  await replaceSyllabus(pastedItem(classId, null, name, text))
}

export async function deleteFile(fileId: number): Promise<void> {
  await db.files.delete(fileId)
}

// ---------- Flashcards ----------

export async function saveReviewResult(flashcardId: number, correct: boolean): Promise<void> {
  await db.reviewResults.add({ flashcardId, correct, answeredAt: Date.now() })
}

// ---------- Flashcard sets ----------

export async function getStudySets(): Promise<StudySet[]> {
  return (await db.studySets.toArray()).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
}

export async function addStudySet(name: string, folderIds: number[]): Promise<number> {
  const sets = await getStudySets()
  const order = sets.length ? sets[sets.length - 1].order + 1 : 1
  return db.studySets.add({ name, folderIds, order, createdAt: Date.now() })
}

export async function updateStudySet(setId: number, changes: Partial<Pick<StudySet, 'name' | 'folderIds'>>) {
  await db.studySets.update(setId, changes)
}

export async function deleteStudySet(setId: number): Promise<void> {
  await db.studySets.delete(setId)
}

// Deleted folders are taken out of every set.
async function removeFoldersFromSets(folderIds: number[]) {
  if (folderIds.length === 0) return
  const gone = new Set(folderIds)
  await db.studySets.toCollection().modify((set) => {
    set.folderIds = set.folderIds.filter((id) => !gone.has(id))
  })
}

// ---------- Topic tables ----------

export async function getTopicsForFolder(folderId: number): Promise<Topic[]> {
  return (await db.topics.where('folderId').equals(folderId).toArray()).sort((a, b) => a.order - b.order)
}
