import Header from '../components/Header.tsx'
import ComingSoonButton from '../components/ComingSoonButton.tsx'
import { signOut, useAuth } from '../auth.ts'

export default function HomeScreen() {
  const { name, account } = useAuth()
  return (
    <>
      <Header
        right={
          <button className="nav-button" onClick={() => signOut()}>
            Sign out
          </button>
        }
        title={`Welcome, ${name}`}
        subtitle={account ? `${account.credits.toFixed(1)} credits` : 'Your classes, flashcards and lessons.'}
      />
      <div className="button-stack">
        <ComingSoonButton label="Continue where you left off" className="block" />
        <ComingSoonButton label="Cards due for review" className="block" />
      </div>
    </>
  )
}
