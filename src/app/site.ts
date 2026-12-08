/** The rest of the site (/news/, /almanac/, /privacy/), and links meant for other people.
 *
 *  On the web, links stay on the domain the game was opened on. In the iOS and Android apps the game runs from
 *  files inside the app (no web server of its own: capacitor://localhost on iOS, https://localhost on Android), so
 *  site pages and links shared with others or sent in emails point at the live site instead. */
export const SITE = ((import.meta.env.VITE_SITE_URL as string | undefined) ?? '').replace(/\/+$/, '')

/** Running inside the iOS or Android app (Capacitor's bridge puts `Capacitor` on window). */
export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false
  const c = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
  return !!c?.isNativePlatform?.() || location.protocol === 'capacitor:'
}

export const siteLink = (path: string) =>
  typeof location !== 'undefined' && location.protocol.startsWith('http') && !isNativeApp() ? path : `${SITE}${path}`

/** The game's address for a link someone else opens (or an email sends back): this page on the web, the live
 *  site's /game/ in the app. */
export const shareBase = () => (isNativeApp() ? `${SITE}/game/` : location.origin + location.pathname)
