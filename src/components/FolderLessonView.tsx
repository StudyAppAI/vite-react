import { useCallback, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getTopicsForFolder } from '../db.ts'
import { plural } from '../hooks.ts'
import LessonPlayer from './LessonPlayer.tsx'

// A folder's lessons: one visual lesson per topic. Tapping a topic opens it
// full screen in the lesson player. Used by both Learn screens.
export default function FolderLessonView({ folderId }: { folderId: number }) {
  const data = useLiveQuery(
    async () => ({
      topics: await getTopicsForFolder(folderId),
      withLesson: new Set((await db.topicLessons.where('folderId').equals(folderId).toArray()).map((l) => l.topicId)),
      questionCounts: (await db.flashcards.where('folderId').equals(folderId).toArray()).reduce(
        (m, c) => m.set(c.topicId, (m.get(c.topicId) ?? 0) + 1),
        new Map<number, number>(),
      ),
    }),
    [folderId],
  )
  const [playing, setPlaying] = useState<number | null>(null)
  const close = useCallback(() => setPlaying(null), [])

  if (!data) return null
  const { topics, withLesson, questionCounts } = data

  if (topics.length === 0) {
    return (
      <div className="empty-state">
        <p className="empty-title">No lesson yet</p>
        <p className="row-detail">Tap “Generate content” for this folder to make its lessons.</p>
      </div>
    )
  }

  return (
    <>
      <button className="primary block" onClick={() => setPlaying(topics[0].id)}>
        Start lessons
      </button>
      <p className="hint-text tight spaced-text">
        {plural(topics.length, 'lesson')}. Tap one to start there.
      </p>
      <ul className="list topic-list spaced">
        {topics.map((t, i) => (
          <li key={t.id}>
            <button className="row" onClick={() => setPlaying(t.id)}>
              <span className="topic-number">{i + 1}</span>
              <span className="row-text">
                <span className="row-title wrap">{t.name}</span>
                <span className="row-detail">
                  {withLesson.has(t.id) ? 'Visual lesson' : 'No visual lesson yet'} ·{' '}
                  {plural(questionCounts.get(t.id) ?? 0, 'quiz question')}
                </span>
              </span>
              <span className="chevron" aria-hidden="true">
                ›
              </span>
            </button>
          </li>
        ))}
      </ul>
      {playing !== null && <LessonPlayer folderId={folderId} topicId={playing} onClose={close} />}
    </>
  )
}
