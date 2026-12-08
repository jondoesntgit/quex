/** The fingerprint of the game rules this code was built with (see scripts/rules.mjs). The server stamps it on every
 *  state it saves (GameState.rules); a client with different rules reloads the server's state rather than working
 *  out changes itself. 'dev' in tests and anything built without it. */
/** set by vite.config.ts, and by esbuild for the game server (npm run build:functions) */
declare const __RULES__: string | undefined

export const RULES: string = typeof __RULES__ === 'string' ? __RULES__ : 'dev'
