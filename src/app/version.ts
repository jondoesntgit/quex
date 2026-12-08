/** The iOS and Android apps ship their own copy of the game, so a player can be a release behind the server.
 *
 *  APP_BUILD counts the app's releases: **bump it with every App Store / Play release** (it's also the build
 *  number in Xcode and Android's versionCode, see scripts/app-version.mjs). The live site's /app.json says the
 *  oldest build that still works with the server (`minBuild`); an older app asks the player to update before
 *  playing. Raise minBuild only when a change would break older apps (new kinds of buildings, goods or actions
 *  they can't show), and only once the new release is out in both stores. */
import { SITE, isNativeApp } from './site'

export const APP_BUILD = 1
export const APP_VERSION = '1.0.0'

export const STORE_URL = {
  ios: 'https://apps.apple.com/app/quex/id0000000000',
  android: 'https://play.google.com/store/apps/details?id=com.playquex.app',
}

export function platform(): 'ios' | 'android' | 'web' {
  if (!isNativeApp()) return 'web'
  const c = (window as { Capacitor?: { getPlatform?: () => string } }).Capacitor
  return c?.getPlatform?.() === 'android' ? 'android' : 'ios'
}

/** In the app: does the server still take this build? null = couldn't check (offline): carry on. */
export async function appTooOld(): Promise<boolean | null> {
  const where = platform()
  if (where === 'web') return false
  try {
    const r = await fetch(`${SITE}/app.json`, { cache: 'no-store' })
    if (!r.ok) return null
    const j = (await r.json()) as { minBuild?: Partial<Record<'ios' | 'android', number>> }
    return APP_BUILD < (j.minBuild?.[where] ?? 0)
  } catch {
    return null
  }
}
