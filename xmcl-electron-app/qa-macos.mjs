// After building the dev main (main/index.ts) and starting its renderer:
// node xmcl-electron-app/qa-macos.mjs /absolute/path/to/existing-qa-root
// Reuse appdata/xmcl and game, never clone a user profile or redirect HOME.
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

if (process.platform !== 'darwin' || process.argv.length !== 3) throw new Error('Expected an existing macOS QA root')
const root = realpathSync(process.argv[2])
const appData = join(root, 'appdata')
const profile = join(appData, 'xmcl')
const game = join(root, 'game')
const home = userInfo().homedir
if (realpathSync(profile) !== profile || realpathSync(game) !== game || readFileSync(join(profile, 'root'), 'utf8').trim() !== game) {
  throw new Error('Expected a matching QA appdata/xmcl/root and game directory')
}
const env = {
  HOME: home, PATH: process.env.PATH, LANG: process.env.LANG || 'en_US.UTF-8',
  NODE_ENV: 'development', XMCL_API_ENV: 'staging', XMCL_QA_SECURE_STORAGE_PREFLIGHT: '1',
  XMCL_E2E_APP_DATA: appData, XMCL_E2E_GAME_DATA: game,
}
// A configured login keychain does not imply usable encryption. Electron must
// also pass the in-process async round trip before it can open the login UI.
if (spawnSync('/usr/bin/security', ['default-keychain', '-d', 'user'], { env, stdio: 'ignore', timeout: 5000 }).status !== 0) {
  throw new Error('No default user keychain. Check Keychain Access before signing in.')
}
const base = fileURLToPath(new URL('.', import.meta.url))
const main = join(base, 'dist', 'index.js')
if (!readFileSync(main, 'utf8').includes('XMCL_QA_STORAGE_CHECKING')) throw new Error('Rebuild the development main with the storage preflight')
const electron = join(base, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron')
const child = spawn(electron, [`--user-data-dir=${profile}`, main], {
  env, cwd: join(base, 'dist'), stdio: ['ignore', 'pipe', 'ignore'],
})
const output = createInterface({ input: child.stdout })
output.on('line', line => {
  if (/^XMCL_QA_STORAGE_(CHECKING|OK|FAILED)$/.test(line)) process.stdout.write(`${line}\n`)
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('exit', code => { process.exitCode = code ?? 1 })
