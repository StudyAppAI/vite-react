import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db.ts'
import { folderTypeLabel, plural, useFolders } from '../hooks.ts'
import FolderBadge from './FolderBadge.tsx'
import GenerateButton from './GenerateButton.tsx'
import BulkGenerateButton from './BulkGenerateButton.tsx'
import { getFolderState, needsContent } from '../ai/actions.ts'
import LearnTopicButton from './LearnTopicButton.tsx'

interface Props {
  classId: number
  lessonPath: (folderId: number) => string
}

// The one Learn folder list, used by the class page's Learn tab and the
// bottom Learn tab: each folder with Open lesson and its lesson button.
export default function FolderLessonList({ classId, lessonPath }: Props) {
  const folders = useFolders(classId)
  const info = useLiveQuery(
    async () => {
      // Per folder: how many topics, and how many of them have a lesson.
      const topicCounts = new Map<number, number>()
      await db.topics.where('classId').equals(classId).each((t) => topicCounts.set(t.folderId, (topicCounts.get(t.folderId) ?? 0) + 1))
      const lessonCounts = new Map<number, number>()
      await db.topicLessons.where('classId').equals(classId).each((l) => lessonCounts.set(l.folderId, (lessonCounts.get(l.folderId) ?? 0) + 1))
      const withText = new Set<number>()
      await db.files.where('classId').equals(classId).each((f) => {
        if (f.folderId !== null && f.extractedText) withText.add(f.folderId)
      })
      const needing = new Set<number>()
      for (const id of withText) if (needsContent(await getFolderState(id))) needing.add(id)
      return { topicCounts, lessonCounts, withText, needing }
    },
    [classId],
  )

  if (folders === undefined || info === undefined) return null
  const { topicCounts, lessonCounts, withText, needing } = info
  const lessonsIn = (id: number) => lessonCounts.get(id) ?? 0
  if (folders.length === 0) {
    return (
      <div className="bulk-box">
        <p className="notice-text">This class has no folders yet. Add one in Course Content, or learn a new topic instead.</p>
        <LearnTopicButton />
      </div>
    )
  }

  const needLesson = folders.filter((f) => needing.has(f.id))

  return (
    <>
      <div className="bulk-box">
        {withText.size === 0 ? (
          <>
            <p className="notice-text">
              There’s no content in this class to generate lessons from. Add files or text in Course Content, or
              learn a new topic instead.
            </p>
            <LearnTopicButton />
          </>
        ) : (
          <BulkGenerateButton
            folderIds={needLesson.map((f) => f.id)}
            allDoneText="Every folder with content has its flashcards and lessons."
          />
        )}
      </div>
      <ul className="list">
        {folders.map((f) => {
          const has = lessonsIn(f.id) > 0
          const topics = topicCounts.get(f.id) ?? 0
          return (
            <li key={f.id} className="lesson-item">
              <div className="row">
                <FolderBadge folder={f} />
                <span className="row-text">
                  <span className="row-title">{f.name}</span>
                  <span className="row-detail">
                    {folderTypeLabel(f)} ·{' '}
                    {has
                      ? `Lessons for ${lessonsIn(f.id)} of ${plural(topics, 'topic')}`
                      : withText.has(f.id)
                        ? 'No lesson yet'
                        : 'No content yet'}
                  </span>
                </span>
              </div>
              <div className="row-action two">
                {has && (
                  <Link className="primary small-button" to={lessonPath(f.id)}>
                    Open lesson
                  </Link>
                )}
                <GenerateButton folderId={f.id} small />
              </div>
            </li>
          )
        })}
      </ul>
    </>
  )
}
