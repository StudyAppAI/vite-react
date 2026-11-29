import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db.ts'
import { addLessonExample, addPracticeQuestion, generateTopicLesson, useIsRunning } from '../ai/actions.ts'
import { useOnline } from '../useOnline.ts'
import StepThrough from './StepThrough.tsx'

const paragraphs = (text: string) => text.split(/\n\s*\n/).filter((p) => p.trim())

// The visual lesson for one topic. Used on the Learn screens and in the
// "See Lesson For This Question" popup in a flashcard session.
export default function TopicLessonView({ topicId }: { topicId: number }) {
  const online = useOnline()
  const data = useLiveQuery(
    async () => ({
      topic: await db.topics.get(topicId),
      lesson: await db.topicLessons.where('topicId').equals(topicId).first(),
    }),
    [topicId],
  )
  const making = useIsRunning(`topicLesson:${topicId}`)
  const askingQuestion = useIsRunning(`practice:${topicId}`)
  const makingExample = useIsRunning(`example:${topicId}`)
  const [shown, setShown] = useState<Set<number>>(new Set())
  const [showTopic, setShowTopic] = useState(false)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)

  if (!data) return null
  const { topic, lesson } = data
  if (!topic) return <p className="empty">This topic no longer exists.</p>

  const run = async (work: () => Promise<string>) => {
    setMessage(null)
    try {
      setMessage({ text: await work(), error: false })
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : 'Something went wrong. Try again.', error: true })
    }
  }

  const status = message && (
    <p className={`generate-note ${message.error ? 'error-text' : 'success-text'}`} role="status">
      {message.text}
    </p>
  )

  const topicDetails = (
    <div className="topic-details">
      <button className="text-action left" onClick={() => setShowTopic(!showTopic)}>
        {showTopic ? 'Hide the full explanation' : 'Read the full explanation'}
      </button>
      {showTopic && (
        <>
          <h4>Explanation</h4>
          {paragraphs(topic.explanation).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          <h4>What the course content says</h4>
          <p>{topic.courseContent}</p>
          {topic.sourceFiles && <p className="row-detail">From: {topic.sourceFiles}</p>}
        </>
      )}
    </div>
  )

  if (!lesson) {
    return (
      <div className="topic-lesson">
        <h3 className="topic-lesson-title">{topic.name}</h3>
        {paragraphs(topic.explanation).slice(0, 1).map((p, i) => (
          <p key={i} className="lesson-paragraph">
            {p}
          </p>
        ))}
        <button
          className="generate-button lesson"
          disabled={making || !online}
          onClick={() => run(() => generateTopicLesson(topicId))}
        >
          {making && <span className="spinner" aria-hidden="true" />}
          {making ? 'Generating lesson…' : 'Generate lesson for this topic'}
        </button>
        {!online && <p className="generate-note">Needs internet</p>}
        {status}
        {topicDetails}
      </div>
    )
  }

  return (
    <div className="topic-lesson">
      <h3 className="topic-lesson-title">{topic.name}</h3>
      <p className="lesson-paragraph">{lesson.explanation}</p>

      <StepThrough key={`main-${lesson.id}`} steps={lesson.steps} />

      {lesson.examples.map((example, i) => (
        <div key={i} className="lesson-example">
          <h4>Example: {example.title}</h4>
          <StepThrough steps={example.steps} />
        </div>
      ))}

      {lesson.practiceQuestions.length > 0 && <h4 className="practice-header">Practice</h4>}
      {lesson.practiceQuestions.map((q, i) => (
        <div key={i} className="practice">
          <p className="practice-question">{q.question}</p>
          {shown.has(i) ? (
            <p className="practice-answer">{q.answer}</p>
          ) : (
            <button className="secondary small-button" onClick={() => setShown(new Set(shown).add(i))}>
              Show worked answer
            </button>
          )}
        </div>
      ))}

      <div className="lesson-more">
        <button
          className="secondary"
          disabled={askingQuestion || !online}
          onClick={() => run(() => addPracticeQuestion(topicId))}
        >
          {askingQuestion ? 'Writing a question…' : 'Another practice question'}
        </button>
        <button className="secondary" disabled={makingExample || !online} onClick={() => run(() => addLessonExample(topicId))}>
          {makingExample ? 'Making an example…' : 'New example'}
        </button>
      </div>
      {!online && <p className="generate-note">Needs internet</p>}
      {status}
      {topicDetails}
    </div>
  )
}
