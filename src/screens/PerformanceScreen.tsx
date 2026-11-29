import Header from '../components/Header.tsx'

// Flashcards → Performance breakdown. What it shows is still to be decided.
export default function PerformanceScreen() {
  return (
    <>
      <Header back={{ to: '/flashcards', label: 'Flashcards' }} title="Performance breakdown" />
      <p className="empty">Your performance breakdown will show here.</p>
    </>
  )
}
