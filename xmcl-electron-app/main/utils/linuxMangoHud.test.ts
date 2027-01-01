import { link, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { prepareLinuxMangoHud } from './linuxMangoHud'

let home: string
let directory: string
let config: string
beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'hud-')))
  directory = join(home, '.config', 'MangoHud')
  config = join(directory, 'MangoHud.conf')
  await mkdir(directory, { recursive: true })
})
afterEach(async () => { await rm(home, { recursive: true, force: true }) })

it('forwards a concrete default home, even if the optional file does not exist', async () => {
  const child = {} as Record<string, string>
  expect(await prepareLinuxMangoHud({ HOME: home }, child)).toBeUndefined()
  expect(child.HOME).toBe(home)
  await writeFile(config, 'fps=1\n')
  expect(await prepareLinuxMangoHud({ HOME: home }, child)).toBe(config)
})

it.each([undefined, ''])('falls back to the OS account when host HOME is %j', async value => {
  await writeFile(config, '')
  const child = {} as Record<string, string>
  expect(await prepareLinuxMangoHud({ HOME: value }, child, () => home)).toBe(config)
  expect(child.HOME).toBe(home)
})

it('skips unusable or unknown host locations without aborting the launch', async () => {
  for (const value of ['relative', parse(home).root, `${home}/../other`]) {
    const child = {}
    expect(await prepareLinuxMangoHud({ HOME: value }, child)).toBeUndefined()
    expect(child).toEqual({})
  }
  const lookup = vi.fn(() => { throw Error('no passwd entry') })
  expect(await prepareLinuxMangoHud({}, {}, lookup)).toBeUndefined()
})

it('does not replace an explicit HOME or follow XDG / MangoHUD redirects to another host file', async () => {
  await writeFile(config, '')
  const other = join(home, 'other')
  for (const HOME of [other, '', 'relative']) {
    const child = { HOME }
    expect(await prepareLinuxMangoHud({ HOME: home }, child)).toBeUndefined()
    expect(child.HOME).toBe(HOME)
  }
  for (const key of ['XDG_CONFIG_HOME', 'MANGOHUD_CONFIGFILE']) {
    expect(await prepareLinuxMangoHud({ HOME: home, [key]: other }, {})).toBeUndefined()
    expect(await prepareLinuxMangoHud({ HOME: home }, { [key]: other })).toBeUndefined()
  }
  expect(await prepareLinuxMangoHud({ HOME: home, XDG_CONFIG_HOME: join(home, '.config') }, { MANGOHUD_CONFIGFILE: config })).toBe(config)
})

it('never passes a directory as a read-only file grant', async () => {
  await mkdir(config)
  expect(await prepareLinuxMangoHud({ HOME: home }, {})).toBeUndefined()
})

it.skipIf(process.platform === 'win32')('skips linked files and linked parent directories', async () => {
  const other = join(home, 'elsewhere')
  await mkdir(other)
  const file = join(other, 'MangoHud.conf')
  await writeFile(file, 'fps=1\n')
  await symlink(file, config)
  expect(await prepareLinuxMangoHud({ HOME: home }, {})).toBeUndefined()
  await rm(config)
  await link(file, config)
  expect(await prepareLinuxMangoHud({ HOME: home }, {})).toBeUndefined()
  await rm(directory, { recursive: true })
  await symlink(other, directory)
  expect(await prepareLinuxMangoHud({ HOME: home }, {})).toBeUndefined()
})

it.skipIf(process.platform === 'win32')('ignores special files at the expected path', async () => {
  const socket = createServer()
  try {
    await new Promise<void>((ok, fail) => { socket.once('error', fail).listen(config, ok) })
    expect(await prepareLinuxMangoHud({ HOME: home }, {})).toBeUndefined()
  } finally { socket.close() }
})
