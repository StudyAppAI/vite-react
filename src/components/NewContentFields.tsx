import { useState } from 'react'
import FilePicker from './FilePicker.tsx'
import type { ContentDraft } from '../contentDraft.ts'

interface Props {
  draft: ContentDraft
  onChange: (d: ContentDraft) => void
}

// Optional content for a new class or folder: uploads, pasted text and the
// topics the user wants covered. All of it can also be added later.
export default function NewContentFields({ draft, onChange }: Props) {
  const [pasting, setPasting] = useState(false)
  const [pasteName, setPasteName] = useState('')
  const [pasteText, setPasteText] = useState('')

  const addPaste = () => {
    if (!pasteName.trim() || !pasteText.trim()) return
    onChange({ ...draft, texts: [...draft.texts, { name: pasteName.trim(), text: pasteText.trim() }] })
    setPasting(false)
    setPasteName('')
    setPasteText('')
  }

  const items = [
    ...draft.files.map((f, i) => ({ key: `f${i}`, name: f.name, remove: () => onChange({ ...draft, files: draft.files.filter((_, j) => j !== i) }) })),
    ...draft.texts.map((t, i) => ({ key: `t${i}`, name: t.name, remove: () => onChange({ ...draft, texts: draft.texts.filter((_, j) => j !== i) }) })),
  ]

  return (
    <>
      <p className="field-label">Content (optional, you can add it later)</p>
      {items.length > 0 && (
        <ul className="list draft-list">
          {items.map((it) => (
            <li key={it.key} className="draft-item">
              <span className="row-title">{it.name}</span>
              <button type="button" className="text-action danger" onClick={it.remove}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {pasting ? (
        <div className="draft-paste">
          <input
            className="text-input"
            type="text"
            value={pasteName}
            onChange={(e) => setPasteName(e.target.value)}
            placeholder="Name, e.g. Lecture 3 notes"
            aria-label="Name of the pasted text"
            autoComplete="off"
          />
          <textarea
            className="text-area short"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="Paste your notes or reading here"
            aria-label="Pasted text"
          />
          <div className="button-row">
            <button type="button" className="secondary" onClick={() => setPasting(false)}>
              Cancel
            </button>
            <button type="button" className="primary" disabled={!pasteName.trim() || !pasteText.trim()} onClick={addPaste}>
              Add text
            </button>
          </div>
        </div>
      ) : (
        <div className="button-row">
          <FilePicker multiple className="secondary" onFiles={(files) => onChange({ ...draft, files: [...draft.files, ...files] })}>
            Upload files
          </FilePicker>
          <button type="button" className="secondary" onClick={() => setPasting(true)}>
            Paste text
          </button>
        </div>
      )}

      <label className="field-label" htmlFor="topics-wanted">
        Topics you want covered (optional)
      </label>
      <textarea
        id="topics-wanted"
        className="text-area short"
        value={draft.topics}
        onChange={(e) => onChange({ ...draft, topics: e.target.value })}
        placeholder="e.g. vectors, matrices, determinants, eigenvalues"
      />
    </>
  )
}
