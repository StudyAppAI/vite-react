import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Header from '../components/Header.tsx'
import Sheet from '../components/Sheet.tsx'
import GenerateButton from '../components/GenerateButton.tsx'
import { TrashIcon } from '../components/icons.tsx'
import { addCustomFlashcard, db, deleteFlashcard, getTopicsForFolder, type Flashcard, type Topic } from '../db.ts'
import { plural, useIdParam } from '../hooks.ts'

// Flashcards → Manage decks → one deck: generate more flashcards, add your
// own, and delete the ones you don't want.
export default function DeckEditorScreen() {
  const folderId = useIdParam('folderId')
  const data = useLiveQuery(async () => {
    const folder = await db.folders.get(folderId)
    if (!folder) return { folder: undefined }
    return {
      folder,
      studyClass: await db.classes.get(folder.classId),
      topics: await getTopicsForFolder(folderId),
      cards: (await db.flashcards.where('folderId').equals(folderId).toArray()).sort((a, b) => b.createdAt - a.createdAt),
    }
  }, [folderId])
  const [adding, setAdding] = useState(false)

  if (!data) return null
  const { folder } = data
  if (!folder) {
    return (
      <>
        <Header back={{ to: '/flashcards/manage', label: 'Manage decks' }} title="Not found" />
        <p className="empty">This deck no longer exists.</p>
      </>
    )
  }
  const { studyClass, topics, cards } = data
  const topicName = new Map(topics!.map((t) => [t.id, t.name]))

  const remove = async (card: Flashcard) => {
    if (window.confirm(`Delete this flashcard?\n\n“${card.question}”`)) await deleteFlashcard(card.id)
  }

  return (
    <>
      <Header
        back={{ to: `/flashcards/manage?class=${folder.classId}`, label: 'Manage decks' }}
        title={folder.name}
        subtitle={`${studyClass?.name ?? ''} · ${plural(cards!.length, 'flashcard')}`}
      />

      <div className="action-card">
        <GenerateButton folderId={folderId} />
      </div>
      <button className="primary block spaced" onClick={() => setAdding(true)}>
        + Add a flashcard
      </button>

      <h2 className="section-header">Flashcards</h2>
      {cards!.length === 0 ? (
        <p className="hint-text">No flashcards in this deck yet.</p>
      ) : (
        <ul className="list">
          {cards!.map((c) => (
            <li key={c.id} className="missed-row card-row">
              <div className="card-row-text">
                {topicName.get(c.topicId) && <p className="missed-topic">Topic: {topicName.get(c.topicId)}</p>}
                <p className="missed-front">{c.question}</p>
                <p className="missed-back">Answer: {c.correctAnswer}</p>
              </div>
              <button
                className="icon-button trash"
                aria-label={`Delete flashcard: ${c.question}`}
                title="Delete flashcard"
                onClick={() => remove(c)}
              >
                <TrashIcon />
              </button>
            </li>
          ))}
        </ul>
      )}

      {adding && <AddFlashcardSheet folderId={folderId} topics={topics!} onClose={() => setAdding(false)} />}
    </>
  )
}

// Write your own multiple-choice flashcard.
function AddFlashcardSheet({ folderId, topics, onClose }: { folderId: number; topics: Topic[]; onClose: () => void }) {
  const [topicId, setTopicId] = useState(0)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [wrong, setWrong] = useState(['', '', ''])
  const wrongAnswers = wrong.map((w) => w.trim()).filter(Boolean)
  const ready = question.trim() && answer.trim() && wrongAnswers.length > 0

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!ready) return
    await addCustomFlashcard(folderId, topicId, question.trim(), answer.trim(), wrongAnswers)
    onClose()
  }

  return (
    <Sheet title="New flashcard" onClose={onClose}>
      <form onSubmit={submit} className="sheet-body sheet-scroll">
        {topics.length > 0 && (
          <>
            <label className="field-label" htmlFor="card-topic">
              Topic
            </label>
            <select
              id="card-topic"
              className="text-input"
              value={topicId}
              onChange={(e) => setTopicId(Number(e.target.value))}
            >
              <option value={0}>No topic</option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </>
        )}
        <label className="field-label" htmlFor="card-question">
          Question
        </label>
        <textarea
          id="card-question"
          className="text-area short"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          autoFocus
        />
        <label className="field-label" htmlFor="card-answer">
          Correct answer
        </label>
        <input
          id="card-answer"
          className="text-input"
          type="text"
          value={answer}
          onChange={(e) => setAnswer(e.target.value)}
          autoComplete="off"
        />
        {wrong.map((w, i) => (
          <div key={i} className="field-group">
            <label className="field-label" htmlFor={`card-wrong-${i}`}>
              Wrong answer {i + 1}
              {i > 0 ? ' (optional)' : ''}
            </label>
            <input
              id={`card-wrong-${i}`}
              className="text-input"
              type="text"
              value={w}
              onChange={(e) => setWrong(wrong.map((x, j) => (j === i ? e.target.value : x)))}
              autoComplete="off"
            />
          </div>
        ))}
        <button type="submit" className="primary block" disabled={!ready}>
          Add flashcard
        </button>
      </form>
    </Sheet>
  )
}
