import { useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth.ts'
import Layout from './components/Layout.tsx'
import CreateAccountScreen from './screens/CreateAccountScreen.tsx'
import LandingScreen from './screens/LandingScreen.tsx'
import SignInScreen from './screens/SignInScreen.tsx'
import SetPasswordScreen from './screens/SetPasswordScreen.tsx'
import HomeScreen from './screens/HomeScreen.tsx'
import ClassesScreen from './screens/ClassesScreen.tsx'
import ClassLayout from './screens/ClassLayout.tsx'
import ContentTab from './screens/ContentTab.tsx'
import ClassFlashcardsTab from './screens/ClassFlashcardsTab.tsx'
import ClassLearnTab from './screens/ClassLearnTab.tsx'
import FolderScreen from './screens/FolderScreen.tsx'
import SessionScreen from './screens/SessionScreen.tsx'
import FlashcardsScreen from './screens/FlashcardsScreen.tsx'
import ManageDecksScreen from './screens/ManageDecksScreen.tsx'
import DeckEditorScreen from './screens/DeckEditorScreen.tsx'
import PerformanceScreen from './screens/PerformanceScreen.tsx'
import LearnScreen from './screens/LearnScreen.tsx'
import LearnClassScreen from './screens/LearnClassScreen.tsx'
import LessonScreen from './screens/LessonScreen.tsx'
import AccountScreen from './screens/AccountScreen.tsx'

// What a visitor who isn't signed in sees: the home page, Create account
// and Sign in.
function Visitor() {
  const { message } = useAuth()
  const [view, setView] = useState<'home' | 'signup' | 'signin'>(message ? 'signin' : 'home')
  const go = (next: 'home' | 'signup' | 'signin') => {
    window.scrollTo(0, 0)
    setView(next)
  }
  if (view === 'signup') return <CreateAccountScreen onBack={() => go('home')} onSignIn={() => go('signin')} />
  if (view === 'signin') return <SignInScreen onBack={() => go('home')} onCreateAccount={() => go('signup')} />
  return <LandingScreen onCreateAccount={() => go('signup')} onSignIn={() => go('signin')} />
}

export default function App() {
  const { status } = useAuth()

  // Signed-in sessions are saved on the device, so the app still opens offline.
  if (status === 'loading') return null
  if (status === 'settingPassword') return <SetPasswordScreen />
  if (status !== 'signedIn') return <Visitor />

  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<HomeScreen />} />

          <Route path="classes" element={<ClassesScreen />} />
          <Route path="classes/:classId" element={<ClassLayout />}>
            <Route index element={<Navigate to="content" replace />} />
            <Route path="content" element={<ContentTab />} />
            <Route path="flashcards" element={<ClassFlashcardsTab />} />
            <Route path="learn" element={<ClassLearnTab />} />
          </Route>
          <Route path="classes/:classId/content/:folderId" element={<FolderScreen />} />
          <Route path="classes/:classId/flashcards/session" element={<SessionScreen />} />
          <Route path="classes/:classId/learn/:folderId" element={<LessonScreen />} />

          <Route path="flashcards" element={<FlashcardsScreen />} />
          <Route path="flashcards/session" element={<SessionScreen />} />
          <Route path="flashcards/manage" element={<ManageDecksScreen />} />
          <Route path="flashcards/manage/:folderId" element={<DeckEditorScreen />} />
          <Route path="flashcards/performance" element={<PerformanceScreen />} />

          <Route path="learn" element={<LearnScreen />} />
          <Route path="learn/:classId" element={<LearnClassScreen />} />
          <Route path="learn/:classId/:folderId" element={<LessonScreen />} />

          <Route path="account" element={<AccountScreen />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
