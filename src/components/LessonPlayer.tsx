import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode, type TouchEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, getTopicsForFolder, saveReviewResult, type Flashcard, type Topic, type TopicLesson } from '../db.ts'
import {
  CancelledError,
  addLessonExample,
  addPracticeQuestion,
  cancelRun,
  generateTopicLesson,
  useIsRunning,
} from '../ai/actions.ts'
import { useOnline } from '../useOnline.ts'
import VisualView from './VisualView.tsx'

interface Props {
  folderId: number
  topicId: number // the lesson to start on
  onClose: () => void
}

const paragraphs = (text: string) => text.split(/\n\s*\n/).filter((p) => p.trim())

function shuffle<T>(items: T[]): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// The full-screen lesson player. A folder's lessons (one per topic) play one
// after another; inside a lesson the user swipes or taps through slides:
// explanation → visual steps → examples → practice → quiz → score.
// "Next lesson" jumps to the next topic's lesson at any point.
export default function LessonPlayer({ folderId, topicId, onClose }: Props) {
  const topics = useLiveQuery(() => getTopicsForFolder(folderId), [folderId])
  const [currentId, setCurrentId] = useState(topicId)

  // Full screen: the page behind doesn't scroll; Escape closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  if (!topics) return null
  const index = Math.max(0, topics.findIndex((t) => t.id === currentId))
  const topic = topics[index]
  const next = topics[index + 1]

  return (
    <div className="player" role="dialog" aria-modal="true" aria-label="Lesson">
      <header className="player-top">
        <button className="nav-button" onClick={onClose}>
          ✕ Close
        </button>
        <span className="player-count">
          Lesson {index + 1} of {topics.length}
        </span>
        <button className="nav-button" disabled={!next} onClick={() => next && setCurrentId(next.id)}>
          Next lesson ›
        </button>
      </header>
      {topic ? (
        <TopicSlides
          key={topic.id}
          topic={topic}
          nextTopic={next}
          onNextLesson={() => next && setCurrentId(next.id)}
          onClose={onClose}
        />
      ) : (
        <p className="empty">This lesson no longer exists.</p>
      )}
    </div>
  )
}

// ---------- One topic's lesson, as slides ----------

interface SlidesProps {
  topic: Topic
  nextTopic: Topic | undefined
  onNextLesson: () => void
  onClose: () => void
}

function TopicSlides({ topic, nextTopic, onNextLesson, onClose }: SlidesProps) {
  const data = useLiveQuery(
    async () => ({
      lesson: (await db.topicLessons.where('topicId').equals(topic.id).first()) ?? null,
      questions: await db.flashcards.where('topicId').equals(topic.id).sortBy('createdAt'),
    }),
    [topic.id],
  )
  const [slide, setSlide] = useState(0)
  const [answers, setAnswers] = useState<Map<number, string>>(new Map())
  const swipe = useRef<{ x: number; y: number } | null>(null)

  // Each quiz question's answers in a random order, fixed while the lesson is open.
  const quizIds = data?.questions.map((q) => q.id).join(',') ?? ''
  const choices = useMemo(() => {
    const map = new Map<number, string[]>()
    for (const q of data?.questions ?? []) map.set(q.id, shuffle([q.correctAnswer, ...q.wrongAnswers]))
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reshuffle only when the questions change
  }, [quizIds])

  if (!data) return null
  const { lesson, questions } = data

  if (!lesson) {
    return <NoLessonYet topic={topic} />
  }

  // Build the slides.
  const slides: { label: string; body: ReactNode }[] = []
  slides.push({ label: 'Explanation', body: <IntroSlide topic={topic} lesson={lesson} /> })
  lesson.steps.forEach((step, i) =>
    slides.push({
      label: `Step ${i + 1} of ${lesson.steps.length}`,
      body: (
        <div className="slide-step">
          {step.visual && <VisualView visual={step.visual} />}
          <p className="step-explanation">{step.explanation}</p>
        </div>
      ),
    }),
  )
  lesson.examples.forEach((example) =>
    example.steps.forEach((step, i) =>
      slides.push({
        label: `Example: ${example.title} · step ${i + 1} of ${example.steps.length}`,
        body: (
          <div className="slide-step">
            {step.visual && <VisualView visual={step.visual} />}
            <p className="step-explanation">{step.explanation}</p>
          </div>
        ),
      }),
    ),
  )
  slides.push({ label: 'Practice', body: <PracticeSlide topicId={topic.id} lesson={lesson} /> })
  questions.forEach((q, i) =>
    slides.push({
      label: `Quiz question ${i + 1} of ${questions.length}`,
      body: (
        <QuizSlide
          question={q}
          choices={choices.get(q.id) ?? []}
          picked={answers.get(q.id) ?? null}
          onPick={(choice) => {
            if (answers.has(q.id)) return
            setAnswers(new Map(answers).set(q.id, choice))
            saveReviewResult(q.id, choice === q.correctAnswer)
          }}
        />
      ),
    }),
  )
  const right = questions.filter((q) => answers.get(q.id) === q.correctAnswer).length
  slides.push({
    label: 'Done',
    body: (
      <div className="slide-done">
        <p className="score">
          {right}
          <span> / {questions.length}</span>
        </p>
        <p className="row-detail">
          {questions.length === 0 ? 'This lesson has no quiz questions yet.' : 'quiz questions right'}
        </p>
        {nextTopic ? (
          <button className="primary block" onClick={onNextLesson}>
            Next lesson: {nextTopic.name} ›
          </button>
        ) : (
          <p className="notice-text center">That was the last lesson in this folder.</p>
        )}
        <button className="secondary block" onClick={() => setSlide(0)}>
          Start this lesson again
        </button>
        <button className="secondary block" onClick={onClose}>
          Close lesson
        </button>
      </div>
    ),
  })

  const at = Math.min(slide, slides.length - 1)
  const go = (to: number) => setSlide(Math.max(0, Math.min(slides.length - 1, to)))

  // Swipe left for the next slide, right for the one before. Fingers are
  // read with touch events, which still report where the finger lifted when
  // a sideways-scrolling diagram takes the gesture; a mouse uses pointer events.
  const startSwipe = (x: number, y: number) => {
    swipe.current = { x, y }
  }
  const endSwipe = (x: number, y: number) => {
    const s = swipe.current
    swipe.current = null
    if (!s) return
    const dx = x - s.x
    const dy = y - s.y
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(at + (dx < 0 ? 1 : -1))
  }
  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 1) startSwipe(e.touches[0].clientX, e.touches[0].clientY)
    else swipe.current = null
  }
  const onTouchEnd = (e: TouchEvent) => {
    const t = e.changedTouches[0]
    if (t) endSwipe(t.clientX, t.clientY)
  }
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') startSwipe(e.clientX, e.clientY)
  }
  const onPointerUp = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') endSwipe(e.clientX, e.clientY)
  }

  return (
    <>
      <div className="player-progress">
        <div style={{ width: `${((at + 1) / slides.length) * 100}%` }} />
      </div>
      <div className="player-title">
        <h2>{topic.name}</h2>
        <p className="row-detail">{slides[at].label}</p>
      </div>
      <main
        key={at}
        className="player-slide"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
      >
        {slides[at].body}
      </main>
      <footer className="player-bottom">
        <button className="secondary" disabled={at === 0} onClick={() => go(at - 1)}>
          ‹ Back
        </button>
        <button className="primary" disabled={at === slides.length - 1} onClick={() => go(at + 1)}>
          Next ›
        </button>
      </footer>
    </>
  )
}

// ---------- Slides ----------

function IntroSlide({ topic, lesson }: { topic: Topic; lesson: TopicLesson }) {
  const [more, setMore] = useState(false)
  return (
    <div className="slide-intro">
      <p className="lesson-paragraph big">{lesson.explanation}</p>
      <button className="text-action left" onClick={() => setMore(!more)}>
        {more ? 'Hide the full explanation' : 'Read the full explanation'}
      </button>
      {more && (
        <div className="topic-details">
          {paragraphs(topic.explanation).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
          <h4>What the course content says</h4>
          <p>{topic.courseContent}</p>
        </div>
      )}
      <p className="generate-note">Swipe or tap Next to step through the lesson.</p>
    </div>
  )
}

function useRun() {
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  const run = async (work: () => Promise<string>) => {
    setMessage(null)
    try {
      setMessage({ text: await work(), error: false })
    } catch (e) {
      if (e instanceof CancelledError) setMessage({ text: 'Cancelled.', error: false })
      else setMessage({ text: e instanceof Error ? e.message : 'Something went wrong. Try again.', error: true })
    }
  }
  const status = message && (
    <p className={`generate-note ${message.error ? 'error-text' : 'success-text'}`} role="status">
      {message.text}
    </p>
  )
  return { run, status }
}

function NoLessonYet({ topic }: { topic: Topic }) {
  const online = useOnline()
  const making = useIsRunning(`topicLesson:${topic.id}`)
  const { run, status } = useRun()
  return (
    <main className="player-slide">
      <div className="slide-intro">
        <h2 className="topic-lesson-title">{topic.name}</h2>
        {paragraphs(topic.explanation)
          .slice(0, 1)
          .map((p, i) => (
            <p key={i} className="lesson-paragraph big">
              {p}
            </p>
          ))}
        <p className="notice-text">This topic doesn’t have its visual lesson yet.</p>
        <button
          className="generate-button lesson"
          disabled={making || !online}
          onClick={() => run(() => generateTopicLesson(topic.id))}
        >
          {making && <span className="spinner" aria-hidden="true" />}
          {making ? 'Generating lesson…' : 'Generate this lesson'}
        </button>
        {making && (
          <button className="cancel-button" onClick={() => cancelRun(`topicLesson:${topic.id}`)}>
            Cancel
          </button>
        )}
        {!online && <p className="generate-note">Needs internet</p>}
        {status}
      </div>
    </main>
  )
}

function PracticeSlide({ topicId, lesson }: { topicId: number; lesson: TopicLesson }) {
  const online = useOnline()
  const asking = useIsRunning(`practice:${topicId}`)
  const making = useIsRunning(`example:${topicId}`)
  const [shown, setShown] = useState<Set<number>>(new Set())
  const { run, status } = useRun()

  return (
    <div className="slide-practice">
      <p className="row-detail">Walk through it yourself, then check the worked answer.</p>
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
        <button className="secondary" disabled={asking || !online} onClick={() => run(() => addPracticeQuestion(topicId))}>
          {asking ? 'Writing a question…' : 'Another practice question'}
        </button>
        <button className="secondary" disabled={making || !online} onClick={() => run(() => addLessonExample(topicId))}>
          {making ? 'Making an example…' : 'New example'}
        </button>
      </div>
      {(asking || making) && (
        <button
          className="cancel-button"
          onClick={() => {
            cancelRun(`practice:${topicId}`)
            cancelRun(`example:${topicId}`)
          }}
        >
          Cancel
        </button>
      )}
      {!online && <p className="generate-note">Needs internet</p>}
      {status}
      {making && <p className="generate-note">A new example is added to the steps before this slide.</p>}
    </div>
  )
}

interface QuizProps {
  question: Flashcard
  choices: string[]
  picked: string | null
  onPick: (choice: string) => void
}

function QuizSlide({ question, choices, picked, onPick }: QuizProps) {
  const answered = picked !== null
  const right = picked === question.correctAnswer
  return (
    <div className="mc-card quiz-card">
      <p className="mc-question">{question.question}</p>
      <div className="mc-choices" role="group" aria-label="Answers">
        {choices.map((choice, i) => {
          const state = !answered ? '' : choice === question.correctAnswer ? 'right' : choice === picked ? 'wrong' : 'dim'
          return (
            <button key={i} className={`mc-choice ${state}`} disabled={answered} onClick={() => onPick(choice)}>
              <span className="mc-letter">{String.fromCharCode(65 + i)}</span>
              <span>{choice}</span>
            </button>
          )
        })}
      </div>
      {answered && (
        <p className={`mc-result ${right ? 'right' : 'wrong'}`} role="status">
          {right ? 'Correct!' : `Not quite. The answer is: ${question.correctAnswer}`}
        </p>
      )}
    </div>
  )
}
