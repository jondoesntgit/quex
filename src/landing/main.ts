/** The landing page (/): the latest changes, and "Continue your village" for people already signed in. */
import './landing.css'
import { NEWS } from '../app/news'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })

const latest = document.getElementById('latest')
if (latest) {
  latest.innerHTML = NEWS.slice(0, 3).map((e) => `<article class="update">
  <h3><a href="/news/changelog/#${e.date}">${esc(e.title)}</a> <span class="date">${day(e.date)}</span></h3>
  <p>${esc(e.items[0])}${e.items.length > 1 ? ` <span class="more">and ${e.items.length - 1} more</span>` : ''}</p>
</article>`).join('')
}

// signed in on this device already (the game keeps its Supabase session here): straight back to the village
try {
  if (Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k))) {
    const play = document.getElementById('play')
    if (play) play.textContent = 'Continue your village'
  }
} catch { /* private window: keep "Play now" */ }
