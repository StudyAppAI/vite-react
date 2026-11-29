import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import Header from '../components/Header.tsx'
import FolderBadge from '../components/FolderBadge.tsx'
import { db, getClassesInOrder } from '../db.ts'
import { plural } from '../hooks.ts'

// Flashcards → Manage decks: open a class, then tap a deck to add, delete or
// generate flashcards in it.
export default function ManageDecksScreen() {
  const [params] = useSearchParams()
  const startClass = Number(params.get('class'))
  const [open, setOpen] = useState<Set<number>>(new Set(startClass ? [startClass] : []))
  const data = useLiveQuery(async () => {
    const folders = (await db.folders.toArray()).sort((a, b) => a.order - b.order)
    const cardCounts = new Map<number, number>()
    await db.flashcards.each((c) => cardCounts.set(c.folderId, (cardCounts.get(c.folderId) ?? 0) + 1))
    return { classes: await getClassesInOrder(), folders, cardCounts }
  })

  const toggle = (id: number) => {
    const next = new Set(open)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setOpen(next)
  }

  return (
    <>
      <Header back={{ to: '/flashcards', label: 'Flashcards' }} title="Manage decks" subtitle="Pick a deck to change its flashcards." />
      {data && data.classes.length === 0 && <p className="empty">No classes yet. Add a class in Classes.</p>}
      {data && (
        <div className="deck-list">
          {data.classes.map((c) => {
            const decks = data.folders.filter((f) => f.classId === c.id)
            const isOpen = open.has(c.id)
            return (
              <section key={c.id} className="deck-class">
                <button className="deck-class-head" onClick={() => toggle(c.id)} aria-expanded={isOpen}>
                  <span className="row-text">
                    <span className="row-title strong">{c.name}</span>
                    <span className="row-detail">{plural(decks.length, 'deck')}</span>
                  </span>
                  <span className={`deck-caret ${isOpen ? 'open' : ''}`} aria-hidden="true">
                    ›
                  </span>
                </button>
                {isOpen && (
                  <ul className="list deck-folders">
                    {decks.length === 0 ? (
                      <li>
                        <p className="hint-text deck-empty">No folders in this class yet.</p>
                      </li>
                    ) : (
                      decks.map((f) => (
                        <li key={f.id}>
                          <Link className="row" to={`/flashcards/manage/${f.id}`}>
                            <FolderBadge folder={f} />
                            <span className="row-title">{f.name}</span>
                            <span className="row-detail">{plural(data.cardCounts.get(f.id) ?? 0, 'card')}</span>
                            <span className="chevron" aria-hidden="true">
                              ›
                            </span>
                          </Link>
                        </li>
                      ))
                    )}
                  </ul>
                )}
              </section>
            )
          })}
        </div>
      )}
    </>
  )
}
