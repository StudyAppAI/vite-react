import { addFilesToFolder, addTextToFolder, setTopicsWanted } from './db.ts'
import { readPendingFiles } from './extract.ts'

// What the user picked in the "add content now" part of the New class and
// New folder forms. Nothing is saved until the form is submitted.
export interface ContentDraft {
  files: File[]
  texts: { name: string; text: string }[]
  topics: string
}

export const emptyDraft: ContentDraft = { files: [], texts: [], topics: '' }

export const draftHasContent = (d: ContentDraft) =>
  d.files.length > 0 || d.texts.length > 0 || d.topics.trim() !== ''

// Saves the draft into a folder.
export async function saveDraft(classId: number, folderId: number, d: ContentDraft) {
  if (d.files.length) await addFilesToFolder(classId, folderId, d.files)
  for (const t of d.texts) await addTextToFolder(classId, folderId, t.name, t.text)
  if (d.topics.trim()) await setTopicsWanted(folderId, d.topics)
  if (d.files.length) readPendingFiles()
}
