import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'

// Ask the browser not to clear on-device data when storage runs low.
if (navigator.storage?.persist) {
  navigator.storage.persist().catch(() => {})
}

// Signing in opens the account's study data and finishes reading any uploads
// that weren't read yet (see auth.ts).

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
