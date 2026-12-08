// The apps' version, from src/app/version.ts (APP_VERSION, APP_BUILD), into the native projects: Xcode's
// MARKETING_VERSION / CURRENT_PROJECT_VERSION and Android's versionName / versionCode. Run by npm run build:app.
import { readFileSync, writeFileSync } from 'node:fs'

const src = readFileSync(new URL('../src/app/version.ts', import.meta.url), 'utf8')
const build = /export const APP_BUILD = (\d+)/.exec(src)?.[1]
const version = /export const APP_VERSION = '([\d.]+)'/.exec(src)?.[1]
if (!build || !version) throw new Error('src/app/version.ts: APP_BUILD and APP_VERSION not found')

const edit = (path, f) => {
  const url = new URL(`../${path}`, import.meta.url)
  const before = readFileSync(url, 'utf8'), after = f(before)
  if (after !== before) writeFileSync(url, after)
}
edit('ios/App/App.xcodeproj/project.pbxproj', (s) => s
  .replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`)
  .replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${build};`))
edit('android/app/build.gradle', (s) => s
  .replace(/versionCode \d+/, `versionCode ${build}`)
  .replace(/versionName "[^"]*"/, `versionName "${version}"`))
console.log(`app version ${version} (${build})`)
