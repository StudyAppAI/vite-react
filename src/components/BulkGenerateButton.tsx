import { useRef, useState } from 'react'
import { generateForFolders } from '../ai/actions.ts'
import { plural } from '../hooks.ts'
import { useOnline } from '../useOnline.ts'

interface Props {
  // Folders that have content with something new to make.
  folderIds: number[]
  // Shown when there is nothing left to make.
  allDoneText: string
}

// "Generate content for 3 folders".
export default function BulkGenerateButton({ folderIds, allDoneText }: Props) {
  const online = useOnline()
  const [running, setRunning] = useState<{ finished: number; total: number } | null>(null)
  const [result, setResult] = useState<{ text: string; error: boolean } | null>(null)
  const controller = useRef<AbortController | null>(null)

  const count = folderIds.length

  const run = async () => {
    const ids = [...folderIds]
    setResult(null)
    setRunning({ finished: 0, total: ids.length })
    controller.current = new AbortController()
    const outcome = await generateForFolders(
      ids,
      (finished) => setRunning({ finished, total: ids.length }),
      controller.current.signal,
    )
    controller.current = null
    setRunning(null)
    if (outcome.cancelled) {
      setResult({
        text: outcome.done ? `Cancelled after ${plural(outcome.done, 'folder')}.` : 'Cancelled.',
        error: false,
      })
      return
    }
    const failures = outcome.failed.map((f) => `${f.folderName}: ${f.message}`).join(' ')
    setResult({
      text: outcome.failed.length
        ? `${outcome.done ? `Made content for ${plural(outcome.done, 'folder')}. ` : ''}${failures}`
        : `Made content for ${plural(outcome.done, 'folder')}.`,
      error: outcome.failed.length > 0,
    })
  }

  if (count === 0 && !running && !result) return <p className="notice-text">{allDoneText}</p>

  return (
    <div className="generate bulk">
      {(count > 0 || running) && (
        <button type="button" className="generate-button" disabled={running !== null || !online} onClick={run}>
          {running && <span className="spinner" aria-hidden="true" />}
          {running
            ? `Generating folder ${Math.min(running.finished + 1, running.total)} of ${running.total}…`
            : `Generate content for ${plural(count, 'folder')}`}
        </button>
      )}
      {!online && !running && count > 0 && <p className="generate-note">Needs internet</p>}
      {running && (
        <>
          <button type="button" className="cancel-button" onClick={() => controller.current?.abort()}>
            Cancel
          </button>
          <p className="generate-note">Each folder can take a few minutes.</p>
        </>
      )}
      {result && !running && (
        <p className={`generate-note ${result.error ? 'error-text' : 'success-text'}`} role="status">
          {result.text}
        </p>
      )}
    </div>
  )
}
