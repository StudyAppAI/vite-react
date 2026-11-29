import { useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import Sheet from './Sheet.tsx'
import NewContentFields from './NewContentFields.tsx'
import { draftHasContent, emptyDraft, saveDraft, type ContentDraft } from '../contentDraft.ts'
import { addFolder } from '../db.ts'

interface Props {
  classId: number
  suggestions: string[] // tap-to-fill names, e.g. "Week 3"
  onClose: () => void
}

// "+ Add folder" in a class: a week or topic folder, with optional content
// and the topics the user wants covered in it.
export default function AddFolderSheet({ classId, suggestions, onClose }: Props) {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [draft, setDraft] = useState<ContentDraft>(emptyDraft)
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const fill = (value: string) => {
    setName(value)
    input.current?.focus()
    requestAnimationFrame(() => {
      const end = input.current?.value.length ?? value.length
      input.current?.setSelectionRange(end, end)
    })
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || saving) return
    setSaving(true)
    const folderId = await addFolder(classId, name.trim())
    if (draftHasContent(draft)) {
      await saveDraft(classId, folderId, draft)
      navigate(`/classes/${classId}/content/${folderId}`)
    }
    onClose()
  }

  return (
    <Sheet title="New folder" onClose={onClose}>
      <form onSubmit={submit} className="sheet-body sheet-scroll">
        <label className="field-label" htmlFor="name-field">
          Folder name
        </label>
        <input
          ref={input}
          id="name-field"
          className="text-input"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Type a name, e.g. Week 3 or Recursion"
          autoComplete="off"
          autoFocus
        />
        <div className="suggestions" aria-label="Suggestions">
          <span className="suggestions-label">Suggestions:</span>
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              className="chip"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => fill(s)}
            >
              {s.trim()}
            </button>
          ))}
        </div>
        <NewContentFields draft={draft} onChange={setDraft} />
        <button type="submit" className="primary block" disabled={!name.trim() || saving}>
          Add folder
        </button>
      </form>
    </Sheet>
  )
}
