import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { clearTopicTable, db, getTopicsForFolder } from '../db.ts'
import { buildTopicTable, useIsRunning } from '../ai/actions.ts'
import { plural } from '../hooks.ts'
import { useOnline } from '../useOnline.ts'

const paragraphs = (text: string) => text.split(/\n\s*\n/).filter((p) => p.trim())

// A folder's topic table: every topic Claude found in the folder's files,
// with what the course content says and a new explanation. Flashcards and
// lessons are made from this table.
export default function TopicTableSection({ folderId }: { folderId: number }) {
  const online = useOnline()
  const building = useIsRunning(`topics:${folderId}`)
  const makingCards = useIsRunning(`flashcards:${folderId}`)
  const makingLessons = useIsRunning(`lesson:${folderId}`)
  const busyElsewhere = makingCards || makingLessons
  const data = useLiveQuery(async () => {
    const files = await db.files.where('folderId').equals(folderId).toArray()
    const questionCounts = new Map<number, number>()
    await db.flashcards.where('folderId').equals(folderId).each((c) => questionCounts.set(c.topicId, (questionCounts.get(c.topicId) ?? 0) + 1))
    return {
      topics: await getTopicsForFolder(folderId),
      unread: files.filter((f) => f.extractedText && !f.inTopicTable).length,
      questionCounts,
    }
  }, [folderId])
  const [open, setOpen] = useState<number | null>(null)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)

  if (!data) return null
  const { topics, unread, questionCounts } = data

  const build = async () => {
    setMessage(null)
    try {
      setMessage({ text: await buildTopicTable(folderId), error: false })
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : 'Something went wrong. Try again.', error: true })
    }
  }

  const rebuild = async () => {
    if (
      !window.confirm(
        'Rebuild the topic table from all files?\n\nThis can’t be undone. The current topics, and the flashcards and lessons made from them, will be deleted. Tap a Generate button afterwards to make them again.',
      )
    ) {
      return
    }
    await clearTopicTable(folderId)
    await build()
  }

  return (
    <>
      <h2 className="section-header">Topic table</h2>
      <div className="action-card">
        <p className="row-detail">
          {topics.length === 0 ? 'No topics yet.' : plural(topics.length, 'topic')}
          {unread > 0 && ` · ${plural(unread, 'new file')} not read yet`}
        </p>
        {topics.length > 0 && (
          <ul className="list inset topic-list">
            {topics.map((t) => (
              <li key={t.id}>
                <button className="row" onClick={() => setOpen(open === t.id ? null : t.id)} aria-expanded={open === t.id}>
                  <span className="row-text">
                    <span className="row-title wrap">{t.name}</span>
                    <span className="row-detail">{plural(questionCounts.get(t.id) ?? 0, 'question')}</span>
                  </span>
                  <span className="chevron" aria-hidden="true">
                    {open === t.id ? '⌄' : '›'}
                  </span>
                </button>
                {open === t.id && (
                  <div className="topic-details open">
                    {t.sourceFiles && <p className="row-detail">From: {t.sourceFiles}</p>}
                    <h4>What the course content says</h4>
                    <p>{t.courseContent}</p>
                    <h4>Explanation</h4>
                    {paragraphs(t.explanation).map((p, i) => (
                      <p key={i}>{p}</p>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {unread > 0 && (
          <button className="generate-button" disabled={building || busyElsewhere || !online} onClick={build}>
            {building && <span className="spinner" aria-hidden="true" />}
            {building ? 'Reading files…' : `Build topic table (${plural(unread, 'new file')})`}
          </button>
        )}
        {unread > 0 && !online && <p className="generate-note">Needs internet</p>}
        {topics.length > 0 && (
          <button className="text-action left" disabled={building || busyElsewhere || !online} onClick={rebuild}>
            Rebuild topics from all files
          </button>
        )}
        {message && (
          <p className={`generate-note ${message.error ? 'error-text' : 'success-text'}`} role="status">
            {message.text}
          </p>
        )}
      </div>
    </>
  )
}
