import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import Header from '../components/Header.tsx'
import FilePicker from '../components/FilePicker.tsx'
import PasteTextSheet from '../components/PasteTextSheet.tsx'
import ContentItemRow from '../components/ContentItemRow.tsx'
import GenerateButton from '../components/GenerateButton.tsx'
import EditableName from '../components/EditableName.tsx'
import { TrashIcon } from '../components/icons.tsx'
import {
  addFilesToFolder,
  addTextToFolder,
  db,
  deleteFile,
  deleteFolder,
  renameFolder,
  setTopicsWanted,
  type StoredFile,
} from '../db.ts'
import { readPendingFiles } from '../extract.ts'
import { folderTypeLabel, plural, useIdParam } from '../hooks.ts'

// A folder inside Course Content: its content items, ways to add content,
// and the two generate buttons.
export default function FolderScreen() {
  const classId = useIdParam('classId')
  const folderId = useIdParam('folderId')
  const folder = useLiveQuery(() => db.folders.get(folderId), [folderId], null)
  const items = useLiveQuery(() => db.files.where('folderId').equals(folderId).sortBy('createdAt'), [folderId])
  const cardCount = useLiveQuery(() => db.flashcards.where('folderId').equals(folderId).count(), [folderId], 0)
  const lessons = useLiveQuery(
    async () => ({ lessons: await db.topicLessons.where('folderId').equals(folderId).count() }),
    [folderId],
    { lessons: 0 },
  )
  const [pasting, setPasting] = useState(false)
  const navigate = useNavigate()

  const back = { to: `/classes/${classId}/content`, label: 'Course Content' }

  if (folder === null) return null
  if (folder === undefined || folder.classId !== classId) {
    return (
      <>
        <Header back={back} title="Not found" />
        <p className="empty">This folder no longer exists.</p>
      </>
    )
  }

  const upload = async (files: File[]) => {
    await addFilesToFolder(classId, folderId, files)
    readPendingFiles()
  }

  const removeFolder = async () => {
    if (
      window.confirm(
        `Delete “${folder.name}”?\n\nThis can’t be undone and the folder can’t be recovered. Its uploaded files and slides, pasted text, flashcards and lesson will be permanently deleted.`,
      )
    ) {
      await deleteFolder(folderId)
      navigate(back.to, { replace: true })
    }
  }

  const remove = async (item: StoredFile) => {
    if (window.confirm(`Delete “${item.name}”?`)) await deleteFile(item.id)
  }

  return (
    <>
      <Header
        back={back}
        titleNode={
          <EditableName
            value={folder.name}
            what="folder"
            className="title-name"
            onSave={(name) => renameFolder(folderId, name)}
          />
        }
        subtitle={`${folderTypeLabel(folder)} folder · tap the name to rename it`}
        right={
          <button
            className="icon-button trash"
            aria-label={`Delete ${folder.name}`}
            title="Delete folder"
            onClick={removeFolder}
          >
            <TrashIcon />
          </button>
        }
      />

      <h2 className="section-header">Content</h2>
      {items && items.length > 0 ? (
        <ul className="list">
          {items.map((item) => (
            <li key={item.id}>
              <ContentItemRow item={item} onDelete={() => remove(item)} />
            </li>
          ))}
        </ul>
      ) : (
        items && <p className="hint-text">Add slides, notes or readings for this folder.</p>
      )}
      <div className="button-row spaced">
        <FilePicker multiple className="primary" onFiles={upload}>
          Upload files (PDF, Word, slides)
        </FilePicker>
        <button className="secondary" onClick={() => setPasting(true)}>
          Paste text
        </button>
      </div>

      <TopicsWantedBox key={folderId} folderId={folderId} saved={folder.topicsWanted ?? ''} />

      <h2 className="section-header">Study material</h2>
      <div className="action-card">
        <p className="row-detail">
          {cardCount === 0 && lessons.lessons === 0
            ? 'Add content or topics you want covered, then tap Generate content to make flashcards and lessons.'
            : `${plural(cardCount, 'flashcard')} · ${plural(lessons.lessons, 'lesson')}`}
        </p>
        <GenerateButton folderId={folderId} linkWhenEmpty={false} />
      </div>

      {pasting && (
        <PasteTextSheet
          title="Paste text"
          onSave={(name, text) => addTextToFolder(classId, folderId, name, text)}
          onClose={() => setPasting(false)}
        />
      )}
    </>
  )
}

// "Topics you want covered": topics to include in this folder, typed by the
// user. Used the next time Generate content runs, with or without files.
function TopicsWantedBox({ folderId, saved }: { folderId: number; saved: string }) {
  const [text, setText] = useState(saved)
  const changed = text.trim() !== saved.trim()
  return (
    <>
      <h2 className="section-header">Topics you want covered (optional)</h2>
      <div className="action-card">
        <textarea
          className="text-area short"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="e.g. vectors, matrices, determinants, eigenvalues"
          aria-label="Topics you want covered"
        />
        {changed && (
          <button className="primary block" onClick={() => setTopicsWanted(folderId, text)}>
            Save topics
          </button>
        )}
      </div>
    </>
  )
}
