import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { isNativeApp } from './app/site'
import { UpdateGate } from './ui/Update'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UpdateGate><App /></UpdateGate>
  </StrictMode>,
)

// Offline support (production only): cache the app and its art so the map
// still loads with no connection, e.g. after the phone reloads a tab.
// Not in the iOS and Android apps: their files are already on the device.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !isNativeApp()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((e) => console.warn('offline cache unavailable', e))
  })
}
