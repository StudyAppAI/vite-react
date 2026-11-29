import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getClassesInOrder, type Folder, type StudyClass } from '../db.ts'
import { plural } from '../hooks.ts'
import FolderBadge from './FolderBadge.tsx'

interface Props {
  // Set on the class page's Flashcards tab: only this class, already open.
  // Left out on the bottom Flashcards tab: every class.
  classId?: number
  sessionPath: string
}

// The one deck picker. Each class opens to show its folders (decks); tick
// the decks to study, then Start flashcards.
export default function FlashcardPicker({ classId, sessionPath }: Props) {
  const navigate = useNavigate()
  const data = useLiveQuery(async () => {
    let classes: StudyClass[]
    if (classId === undefined) {
      classes = await getClassesInOrder()
    } else {
      const one = await db.classes.get(classId)
      classes = one ? [one] : []
    }
    const folders = (await db.folders.toArray()).sort((a, b) => a.order - b.order)
    const cardCounts = new Map<number, number>()
    await db.flashcards.each((c) => cardCounts.set(c.folderId, (cardCounts.get(c.folderId) ?? 0) + 1))
    return { classes, folders, cardCounts }
  }, [classId])
  const [open, setOpen] = useState<Set<number>>(new Set())
  const [picked, setPicked] = useState<Set<number>>(new Set())

  if (!data) return null
  const { classes, folders, cardCounts } = data

  if (classes.length === 0) {
    return <p className="empty">No classes yet. Add a class in Classes, then generate content for its folders.</p>
  }

  const decksOf = (id: number) => folders.filter((f) => f.classId === id)
  const withCards = (list: Folder[]) => list.filter((f) => (cardCounts.get(f.id) ?? 0) > 0)
  const isOpen = (id: number) => classId !== undefined || open.has(id)

  const toggleOpen = (id: number) => {
    const next = new Set(open)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setOpen(next)
  }
  const toggleDeck = (id: number) => {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
  }
  const setMany = (list: Folder[], on: boolean) => {
    const next = new Set(picked)
    list.forEach((f) => (on ? next.add(f.id) : next.delete(f.id)))
    setPicked(next)
  }

  const chosen = folders.filter((f) => picked.has(f.id))
  const total = chosen.reduce((sum, f) => sum + (cardCounts.get(f.id) ?? 0), 0)

  return (
    <>
      <div className="deck-list">
        {classes.map((c) => {
          const decks = decksOf(c.id)
          const ready = withCards(decks)
          const ticked = ready.filter((f) => picked.has(f.id)).length
          const allOn = ready.length > 0 && ticked === ready.length
          const cards = ready.reduce((sum, f) => sum + (cardCounts.get(f.id) ?? 0), 0)
          return (
            <section key={c.id} className="deck-class">
              {classId === undefined && (
                <button className="deck-class-head" onClick={() => toggleOpen(c.id)} aria-expanded={isOpen(c.id)}>
                  <span className="row-text">
                    <span className="row-title strong">{c.name}</span>
                    <span className="row-detail">
                      {plural(ready.length, 'deck')} · {plural(cards, 'card')}
                      {ticked > 0 && ` · ${ticked} picked`}
                    </span>
                  </span>
                  <span className={`deck-caret ${isOpen(c.id) ? 'open' : ''}`} aria-hidden="true">
                    ›
                  </span>
                </button>
              )}
              {isOpen(c.id) && (
                <ul className="list deck-folders">
                  {decks.length === 0 ? (
                    <li>
                      <p className="hint-text deck-empty">No folders in this class yet.</p>
                    </li>
                  ) : (
                    <>
                      <li>
                        <button className="row" disabled={ready.length === 0} onClick={() => setMany(ready, !allOn)} aria-pressed={allOn}>
                          <span className={`check ${allOn ? 'on' : ''}`} aria-hidden="true" />
                          <span className="row-title strong">{allOn ? 'Clear all' : 'Select all'}</span>
                        </button>
                      </li>
                      {decks.map((f) => {
                        const count = cardCounts.get(f.id) ?? 0
                        const on = picked.has(f.id)
                        return (
                          <li key={f.id}>
                            <button className="row" disabled={count === 0} onClick={() => toggleDeck(f.id)} aria-pressed={on}>
                              <span className={`check ${on ? 'on' : ''}`} aria-hidden="true" />
                              <FolderBadge folder={f} />
                              <span className="row-title">{f.name}</span>
                              <span className="row-detail">{count === 0 ? 'No flashcards yet' : plural(count, 'card')}</span>
                            </button>
                          </li>
                        )
                      })}
                    </>
                  )}
                </ul>
              )}
            </section>
          )
        })}
      </div>

      <div className="sticky-action">
        <button
          className="primary block"
          disabled={total === 0}
          onClick={() => navigate(`${sessionPath}?folders=${chosen.map((f) => f.id).join(',')}`)}
        >
          {total === 0 ? 'Pick decks to study' : `Start flashcards · ${plural(total, 'card')}`}
        </button>
      </div>
    </>
  )
}
