import Header from '../components/Header.tsx'
import FlashcardPicker from '../components/FlashcardPicker.tsx'
import FlashcardTools from '../components/FlashcardTools.tsx'

// Bottom Flashcards tab: open a class, pick its decks, study.
export default function FlashcardsScreen() {
  return (
    <>
      <Header title="Flashcards" subtitle="Pick the decks to study." />
      <FlashcardTools />
      <FlashcardPicker sessionPath="/flashcards/session" />
    </>
  )
}
