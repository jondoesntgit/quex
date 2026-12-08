import { useEffect, useState, type ReactNode } from 'react'
import { STORE_URL, appTooOld, platform } from '../app/version'

const storeName = () => (platform() === 'android' ? 'Google Play' : 'the App Store')
/** The app's store page (in the app, an https link opens the store or the browser). */
const openStore = () => { const p = platform(); if (p !== 'web') window.open(STORE_URL[p], '_blank') }

/** In the iOS and Android apps: if the server no longer takes this build (see src/app/version.ts), ask the player
 *  to update instead of opening the game. Offline, or on the web, the game opens as usual. */
export function UpdateGate({ children }: { children: ReactNode }) {
  const [old, setOld] = useState(false)
  useEffect(() => { void appTooOld().then((x) => setOld(!!x)) }, [])
  if (!old) return <>{children}</>
  return (
    <div className="modal">
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Time to update Quex</h2>
        <p>The world has moved on since this version of the app: update it from {storeName()} to keep playing. Your village is safe on the server.</p>
        <button className="btn" style={{ width: '100%' }} onClick={openStore}>Open {storeName()}</button>
      </div>
    </div>
  )
}

/** A chip for the top bar when the server runs newer rules than this copy of the game (Game.stale). */
export function StaleChip() {
  const app = platform() !== 'web'
  return (
    <button className="chip" onClick={() => (app ? openStore() : location.reload())}
      title={app ? `A new version of Quex is out: update it from ${storeName()}` : 'Quex has been updated: reload for the new version'}>
      ⬆ {app ? 'Update the app' : 'Reload for the update'}
    </button>
  )
}
