import { useEffect } from 'react'
import TopicLessonView from './TopicLessonView.tsx'

// The visual lesson for a flashcard's topic, over the flashcard session.
export default function LessonPopup({ topicId, onClose }: { topicId: number; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  return (
    <div className="popup-backdrop" onClick={onClose}>
      <div className="popup" role="dialog" aria-modal="true" aria-label="Lesson" onClick={(e) => e.stopPropagation()}>
        <div className="popup-header">
          <span className="popup-title">Lesson</span>
          <button className="nav-button" onClick={onClose}>
            Close lesson
          </button>
        </div>
        <div className="popup-body">
          <TopicLessonView topicId={topicId} />
        </div>
      </div>
    </div>
  )
}
