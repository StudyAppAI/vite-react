import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { clearTopicTable, db, getTopicsForFolder } from '../db.ts'
import { generateForFolder, useIsRunning } from '../ai/actions.ts'
import { plural } from '../hooks.ts'
import { useOnline } from '../useOnline.ts'

const paragraphs = (text: string) => text.split(/\n\s*\n/).filter((p) => p.trim())

// A folder's topic table: every topic Claude found in the folder's files,
// with what the course content says and a new explanation. Flashcards and
// lessons are made from this table. It fills itself: Generate flashcards
// (or Generate interactive lesson) reads any files not read yet first.
export default function TopicTableSection({ folderId }: { folderId: number }) {
  const online = useOnline()
  const makingCards = useIsRunning(`flashcards:${folderId}`)
  const makingLessons = useIsRunning(`lesson:${folderId}`)
  const busy = makingCards || makingLessons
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

  // Starts the table over from every file, then makes the flashcards again.
  const rebuild = async () => {
    if (
      !window.confirm(
        'Rebuild the topic table from all files?\n\nThis can’t be undone. The current topics, and the flashcards and lessons made from them, will be deleted. Every file is then read again and new flashcards are made.',
      )
    ) {
      return
    }
    setMessage(null)
    await clearTopicTable(folderId)
    try {
      setMessage({ text: `Topic table rebuilt. ${await generateForFolder(folderId, 'flashcards')}`, error: false })
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : 'Something went wrong. Try again.', error: true })
    }
  }

  return (
    <>
      <h2 className="section-header">Topic table</h2>
      <div className="action-card">
        <p className="row-detail">
          {topics.length === 0
            ? 'No topics yet. The table fills in when you tap Generate flashcards.'
            : plural(topics.length, 'topic')}
          {unread > 0 &&
            topics.length > 0 &&
            ` · ${plural(unread, 'new file')} will be read when you tap Generate flashcards`}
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
        {topics.length > 0 && (
          <button className="text-action left" disabled={busy || !online} onClick={rebuild}>
            {makingCards ? 'Working…' : 'Rebuild topics from all files'}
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
