import { Link } from 'react-router-dom'

// The two buttons at the top of the Flashcards page and a class's
// Flashcards tab: Manage decks and Performance breakdown.
export default function FlashcardTools({ classId }: { classId?: number }) {
  return (
    <div className="button-row tools-row">
      <Link className="secondary" to={classId === undefined ? '/flashcards/manage' : `/flashcards/manage?class=${classId}`}>
        Manage decks
      </Link>
      <Link className="secondary" to="/flashcards/performance">
        Performance breakdown
      </Link>
    </div>
  )
}
