import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db.ts'
import {
  CancelledError,
  cancelRun,
  generateForFolder,
  getFolderState,
  needsContent,
  useIsGenerating,
  useStatus,
} from '../ai/actions.ts'
import { useOnline } from '../useOnline.ts'

interface Props {
  folderId: number
  small?: boolean
  // When the folder has no content, show a link to it instead of a disabled
  // button. Off inside the folder itself.
  linkWhenEmpty?: boolean
}

// The one AI button for a folder. "Generate content" makes its flashcards
// and lessons from any new uploads; once everything is made it reads
// "Generate more flashcards". Every copy calls generateForFolder().
export default function GenerateButton({ folderId, small = false, linkWhenEmpty = true }: Props) {
  const online = useOnline()
  const generating = useIsGenerating(folderId)
  const progress = useStatus(`content:${folderId}`)
  const [result, setResult] = useState<{ text: string; error: boolean } | null>(null)

  const data = useLiveQuery(
    async () => ({ folder: await db.folders.get(folderId), state: await getFolderState(folderId) }),
    [folderId],
  )
  if (!data) return null
  const { folder, state } = data

  // No content at all: send the user to the folder to add some.
  if (linkWhenEmpty && !state.hasText && !state.reading && folder && !generating) {
    return (
      <div className={`generate ${small ? 'small' : ''}`}>
        <Link className="generate-button add-content" to={`/classes/${folder.classId}/content/${folder.id}`}>
          Add content to {folder.name} <span aria-hidden="true">›</span>
        </Link>
        <p className="generate-note">Flashcards and lessons can be made once this folder has files, text or topics you want covered.</p>
      </div>
    )
  }

  const label = needsContent(state) ? 'Generate content' : 'Generate more flashcards'
  const blocked = !state.hasText
    ? state.reading
      ? 'Reading your files…'
      : 'Add content or topics you want covered first'
    : !online
      ? 'Needs internet'
      : null

  const run = async () => {
    setResult(null)
    try {
      setResult({ text: await generateForFolder(folderId), error: false })
    } catch (e) {
      if (e instanceof CancelledError) setResult({ text: 'Cancelled.', error: false })
      else setResult({ text: e instanceof Error ? e.message : 'Something went wrong. Try again.', error: true })
    }
  }

  return (
    <div className={`generate ${small ? 'small' : ''}`}>
      <button type="button" className="generate-button" disabled={generating || blocked !== null} onClick={run}>
        {generating && <span className="spinner" aria-hidden="true" />}
        {generating ? (progress ?? 'Generating…') : label}
      </button>
      {blocked && !generating && <p className="generate-note">{blocked}</p>}
      {generating && (
        <>
          <button type="button" className="cancel-button" onClick={() => cancelRun(`content:${folderId}`)}>
            Cancel
          </button>
          <p className="generate-note">This can take a few minutes. You can keep using the app.</p>
        </>
      )}
      {result && !generating && (
        <p className={`generate-note ${result.error ? 'error-text' : 'success-text'}`} role="status">
          {result.text}
        </p>
      )}
    </div>
  )
}
