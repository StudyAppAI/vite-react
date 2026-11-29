import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import Sheet from './Sheet.tsx'
import NewContentFields from './NewContentFields.tsx'
import { draftHasContent, emptyDraft, saveDraft, type ContentDraft } from '../contentDraft.ts'
import { addClass, addFolder, setSyllabusText } from '../db.ts'

// "+ Add class": the class name, an optional rough syllabus or course
// description, and optional content to start with. Content added here goes
// into a "Course content" folder; it can be sorted into weeks later.
export default function AddClassSheet({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [syllabus, setSyllabus] = useState('')
  const [draft, setDraft] = useState<ContentDraft>(emptyDraft)
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim() || saving) return
    setSaving(true)
    const classId = await addClass(name.trim())
    if (syllabus.trim()) await setSyllabusText(classId, 'Course description', syllabus.trim())
    if (draftHasContent(draft)) {
      const folderId = await addFolder(classId, 'Course content')
      await saveDraft(classId, folderId, draft)
      navigate(`/classes/${classId}/content/${folderId}`)
    } else {
      navigate(`/classes/${classId}/content`)
    }
    onClose()
  }

  return (
    <Sheet title="New class" onClose={onClose}>
      <form onSubmit={submit} className="sheet-body sheet-scroll">
        <label className="field-label" htmlFor="name-field">
          Class name
        </label>
        <input
          id="name-field"
          className="text-input"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. CS 101 or Linear algebra"
          autoComplete="off"
          autoFocus
        />
        <label className="field-label" htmlFor="class-syllabus">
          Rough syllabus / Course description (optional)
        </label>
        <textarea
          id="class-syllabus"
          className="text-area short"
          value={syllabus}
          onChange={(e) => setSyllabus(e.target.value)}
          placeholder="Paste or type a course outline if you have one"
        />
        <NewContentFields draft={draft} onChange={setDraft} />
        <button type="submit" className="primary block" disabled={!name.trim() || saving}>
          Add class
        </button>
      </form>
    </Sheet>
  )
}
