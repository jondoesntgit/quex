/** Links from the game to the rest of the site (/news/, /almanac/). On the web they stay on the domain the game was
 *  opened on; in the iOS app (no web server of its own) they go to the live site. */
const SITE = ((import.meta.env.VITE_SITE_URL as string | undefined) ?? '').replace(/\/+$/, '')

export const siteLink = (path: string) =>
  typeof location !== 'undefined' && location.protocol.startsWith('http') ? path : `${SITE}${path}`
