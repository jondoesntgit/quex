import type { CapacitorConfig } from '@capacitor/cli'

/** The iOS and Android apps: the game, built into dist-app/ by `npm run build:app` (only /game/, no landing page),
 *  shipped inside the app. The server stamps its rules on every state, so an app a release behind knows it
 *  (src/app/version.ts, Game.stale). Links to the site and links shared with others go to playquex.com
 *  (src/app/site.ts). */
const config: CapacitorConfig = {
  appId: 'com.playquex.app',
  appName: 'Quex',
  webDir: 'dist-app',
  backgroundColor: '#141424',
  ios: { contentInset: 'never', backgroundColor: '#141424' },
  android: { backgroundColor: '#141424' },
}

export default config
