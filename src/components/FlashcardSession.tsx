import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { db, saveReviewResult, type Flashcard } from '../db.ts'
import LessonPlayer from './LessonPlayer.tsx'

interface Props {
  folderIds: number[]
  onDone: () => void
}

// A flashcard ready to show: its topic name and its four answers in a random order.
interface Card extends Flashcard {
  topicName: string
  choices: string[]
}

function shuffle<T>(items: T[]): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

const prepare = (cards: Card[]) => shuffle(cards).map((c) => ({ ...c, choices: shuffle(c.choices) }))

// How far a card must be dragged sideways to send it away.
const SWIPE_DISTANCE = 90
// How long the card takes to fly off the screen.
const FLY_MS = 260

// The one flashcard session. Both /classes/:classId/flashcards/session and
// /flashcards/session show this. Cards sit in a stack: answer the top card,
// then swipe it away (or tap Next card) and the next one comes up.
export default function FlashcardSession({ folderIds, onDone }: Props) {
  const [cards, setCards] = useState<Card[] | null>(null)
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState<string | null>(null)
  const [results, setResults] = useState<Map<number, boolean>>(new Map())
  const [finished, setFinished] = useState(false)
  const [lesson, setLesson] = useState<{ folderId: number; topicId: number } | null>(null)
  const [drag, setDrag] = useState(0) // sideways distance while dragging
  const [leaving, setLeaving] = useState<-1 | 1 | null>(null) // card flying off left or right
  const dragStart = useRef<{ x: number; y: number; id: number } | null>(null)
  const closeLesson = useCallback(() => setLesson(null), [])

  const folderKey = folderIds.join(',')

  useEffect(() => {
    let cancelled = false
    const ids = folderKey ? folderKey.split(',').map(Number) : []
    ;(async () => {
      const loaded = await db.flashcards.where('folderId').anyOf(ids).toArray()
      const topics = new Map((await db.topics.where('folderId').anyOf(ids).toArray()).map((t) => [t.id, t.name]))
      const ready = loaded.map((c) => ({
        ...c,
        topicName: topics.get(c.topicId) ?? '',
        choices: [c.correctAnswer, ...c.wrongAnswers],
      }))
      if (!cancelled) setCards(prepare(ready))
    })()
    return () => {
      cancelled = true
    }
  }, [folderKey])

  const card = cards?.[index]
  const answered = picked !== null

  // Sends the top card off the screen, then shows the next one.
  const sendAway = useCallback(
    (direction: -1 | 1) => {
      if (!cards || leaving !== null) return
      setLeaving(direction)
      setTimeout(() => {
        setLeaving(null)
        setDrag(0)
        setPicked(null)
        if (index + 1 >= cards.length) setFinished(true)
        else setIndex(index + 1)
      }, FLY_MS)
    },
    [cards, index, leaving],
  )

  // Arrow keys on a computer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (lesson || !answered) return
      if (e.key === 'ArrowRight') sendAway(1)
      if (e.key === 'ArrowLeft') sendAway(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [answered, lesson, sendAway])

  const start = (deck: Card[]) => {
    setCards(prepare(deck))
    setIndex(0)
    setPicked(null)
    setResults(new Map())
    setFinished(false)
  }

  if (cards === null) return null

  if (cards.length === 0) {
    return (
      <div className="empty-state">
        <p className="empty-title">No flashcards yet</p>
        <p className="row-detail">The decks you picked don’t have any flashcards.</p>
        <button className="secondary block spaced" onClick={onDone}>
          Done
        </button>
      </div>
    )
  }

  const lessonPlayer = lesson && <LessonPlayer folderId={lesson.folderId} topicId={lesson.topicId} onClose={closeLesson} />

  if (finished || !card) {
    const missed = cards.filter((c) => results.get(c.id) === false)
    const correct = cards.length - missed.length
    return (
      <div className="results">
        <div className="score-card">
          <p className="score">
            {correct}
            <span> / {cards.length}</span>
          </p>
          <p className="row-detail">cards correct</p>
        </div>

        {missed.length > 0 && (
          <>
            <h2 className="section-header">Missed cards</h2>
            <ul className="list">
              {missed.map((c) => (
                <li key={c.id} className="missed-row">
                  {c.topicName && <p className="missed-topic">Topic: {c.topicName}</p>}
                  <p className="missed-front">{c.question}</p>
                  <p className="missed-back">Answer: {c.correctAnswer}</p>
                  {c.topicName && (
                    <button
                      className="text-action left"
                      onClick={() => setLesson({ folderId: c.folderId, topicId: c.topicId })}
                    >
                      See Lesson For This Question
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <button className="primary block spaced" onClick={() => start(missed)}>
              Review missed cards
            </button>
          </>
        )}
        <button
          className={missed.length > 0 ? 'secondary block spaced' : 'primary block spaced'}
          onClick={onDone}
        >
          Done
        </button>
        {lessonPlayer}
      </div>
    )
  }

  const wasRight = picked === card.correctAnswer
  const behind = cards[index + 1]

  const choose = async (choice: string) => {
    if (answered) return
    setPicked(choice)
    const correct = choice === card.correctAnswer
    setResults(new Map(results).set(card.id, correct))
    await saveReviewResult(card.id, correct)
  }

  // Dragging the card sideways once it has been answered.
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!answered || leaving !== null) return
    dragStart.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const s = dragStart.current
    if (!s || s.id !== e.pointerId) return
    const dx = e.clientX - s.x
    if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.clientY - s.y)) {
      e.currentTarget.setPointerCapture(e.pointerId)
      setDrag(dx)
    }
  }
  const onPointerUp = () => {
    if (!dragStart.current) return
    dragStart.current = null
    if (Math.abs(drag) > SWIPE_DISTANCE) sendAway(drag > 0 ? 1 : -1)
    else setDrag(0)
  }

  const transform =
    leaving !== null
      ? `translateX(${leaving * 130}vw) rotate(${leaving * 18}deg)`
      : `translateX(${drag}px) rotate(${drag / 22}deg)`

  return (
    <div className="session">
      <div className="progress">
        <div className="progress-bar">
          <div style={{ width: `${(index / cards.length) * 100}%` }} />
        </div>
        <span className="row-detail">
          {index + 1} / {cards.length}
        </span>
      </div>

      <div className="card-stack">
        {behind && (
          <div className="flash-card behind" aria-hidden="true">
            {behind.topicName && <p className="mc-topic">Topic: {behind.topicName}</p>}
            <p className="mc-question">{behind.question}</p>
          </div>
        )}
        <div
          key={card.id}
          className={`flash-card top ${drag === 0 && leaving === null ? 'settle' : ''} ${leaving !== null ? 'leaving' : ''}`}
          style={{ transform }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {card.topicName && (
            <p className="mc-topic">
              <span>Topic:</span> {card.topicName}
            </p>
          )}
          <p className="mc-question">
            <span>Question:</span> {card.question}
          </p>
          <div className="mc-choices" role="group" aria-label="Answers">
            {card.choices.map((choice, i) => {
              const state = !answered
                ? ''
                : choice === card.correctAnswer
                  ? 'right'
                  : choice === picked
                    ? 'wrong'
                    : 'dim'
              return (
                <button key={i} className={`mc-choice ${state}`} disabled={answered} onClick={() => choose(choice)}>
                  <span className="mc-letter">{String.fromCharCode(65 + i)}</span>
                  <span>{choice}</span>
                </button>
              )
            })}
          </div>
          {answered && (
            <p className={`mc-result ${wasRight ? 'right' : 'wrong'}`} role="status">
              {wasRight ? 'Correct!' : `Not quite. The answer is: ${card.correctAnswer}`}
            </p>
          )}
          {answered && <p className="swipe-hint">Swipe the card to continue</p>}
        </div>
      </div>

      {answered && (
        <button className="primary block" onClick={() => sendAway(-1)}>
          {index + 1 >= cards.length ? 'See my score' : 'Next card'}
        </button>
      )}
      {card.topicName && (
        <button className="secondary block" onClick={() => setLesson({ folderId: card.folderId, topicId: card.topicId })}>
          See Lesson For This Question
        </button>
      )}

      {lessonPlayer}
    </div>
  )
}
