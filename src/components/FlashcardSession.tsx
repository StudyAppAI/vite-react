import { useCallback, useEffect, useState } from 'react'
import { db, saveReviewResult, type Flashcard } from '../db.ts'
import ComingSoonButton from './ComingSoonButton.tsx'
import LessonPopup from './LessonPopup.tsx'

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

// The one flashcard session. Both /classes/:classId/flashcards/session and
// /flashcards/session show this, reading cards straight from the flashcards
// table. Each card is one question row from a topic: Topic, Question and
// four multiple-choice answers.
export default function FlashcardSession({ folderIds, onDone }: Props) {
  const [cards, setCards] = useState<Card[] | null>(null)
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState<string | null>(null)
  const [results, setResults] = useState<Map<number, boolean>>(new Map())
  const [finished, setFinished] = useState(false)
  const [lessonTopic, setLessonTopic] = useState<number | null>(null)
  const closeLesson = useCallback(() => setLessonTopic(null), [])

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
        <p className="row-detail">The folders you picked don’t have any flashcards.</p>
        <button className="secondary block spaced" onClick={onDone}>
          Done
        </button>
      </div>
    )
  }

  if (finished) {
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
                  <button className="text-action left" onClick={() => setLessonTopic(c.topicId)}>
                    See Lesson For This Question
                  </button>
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
        {lessonTopic !== null && <LessonPopup topicId={lessonTopic} onClose={closeLesson} />}
      </div>
    )
  }

  const card = cards[index]
  const answered = picked !== null
  const wasRight = picked === card.correctAnswer

  const choose = async (choice: string) => {
    if (answered) return
    setPicked(choice)
    const correct = choice === card.correctAnswer
    setResults(new Map(results).set(card.id, correct))
    await saveReviewResult(card.id, correct)
  }

  const next = () => {
    if (index + 1 >= cards.length) {
      setFinished(true)
    } else {
      setIndex(index + 1)
      setPicked(null)
    }
  }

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

      <div className="mc-card">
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
      </div>

      <button className="secondary block" onClick={() => setLessonTopic(card.topicId)}>
        See Lesson For This Question
      </button>

      {answered && !wasRight && <ComingSoonButton label="Explain this answer" className="block" />}
      {answered && (
        <button className="primary block" onClick={next}>
          {index + 1 >= cards.length ? 'See my score' : 'Next card'}
        </button>
      )}

      {lessonTopic !== null && <LessonPopup topicId={lessonTopic} onClose={closeLesson} />}
    </div>
  )
}
