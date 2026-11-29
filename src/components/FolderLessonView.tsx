import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getTopicsForFolder } from '../db.ts'
import { plural } from '../hooks.ts'
import TopicLessonView from './TopicLessonView.tsx'

// A folder's lessons: one visual lesson per topic in its topic table. Used by
// both Learn screens.
export default function FolderLessonView({ folderId }: { folderId: number }) {
  const data = useLiveQuery(
    async () => ({
      topics: await getTopicsForFolder(folderId),
      withLesson: new Set((await db.topicLessons.where('folderId').equals(folderId).toArray()).map((l) => l.topicId)),
    }),
    [folderId],
  )
  const [open, setOpen] = useState<number | null>(null)

  if (!data) return null
  const { topics, withLesson } = data

  if (topics.length === 0) {
    return (
      <div className="empty-state">
        <p className="empty-title">No lesson yet</p>
        <p className="row-detail">Use “Generate interactive lesson” on the Learn list to make one.</p>
      </div>
    )
  }

  return (
    <>
      <p className="hint-text tight">
        {plural(topics.length, 'topic')} · {withLesson.size} with a lesson. Tap a topic to open its lesson.
      </p>
      <ul className="list topic-list">
        {topics.map((t, i) => (
          <li key={t.id}>
            <button className="row" onClick={() => setOpen(open === t.id ? null : t.id)} aria-expanded={open === t.id}>
              <span className="topic-number">{i + 1}</span>
              <span className="row-text">
                <span className="row-title wrap">{t.name}</span>
                <span className="row-detail">{withLesson.has(t.id) ? 'Lesson ready' : 'No lesson yet'}</span>
              </span>
              <span className="chevron" aria-hidden="true">
                {open === t.id ? '⌄' : '›'}
              </span>
            </button>
            {open === t.id && (
              <div className="topic-open">
                <TopicLessonView topicId={t.id} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
