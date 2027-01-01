import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { pluginSandbox } from './pluginSandbox'
import { parsePrepend } from './utils/sandboxPrepend'
import type { SandboxExecutor } from '~/launch/sandboxPolicy'

const h = vi.hoisted(() => ({ register: vi.fn(), load: vi.fn(), create: vi.fn(), spawn: vi.fn() }))
vi.mock('~/launch/sandboxPolicy', () => ({ registerSandboxProvider: h.register }))
vi.mock('./utils/sandbox', async importOriginal => ({ ...await importOriginal<typeof import('./utils/sandbox')>(), getSandboxModule: h.load }))
let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sandbox-prepend-'))
  vi.resetAllMocks()
  h.load.mockReturnValue({ JsSandboxEnv: { create: h.create } })
  h.create.mockResolvedValue({ spawn: h.spawn })
  h.spawn.mockResolvedValue({ pid: 42, wait: () => new Promise(() => {}) })
})
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })
function setup() {
  pluginSandbox({ platform: { os: process.platform }, getLogger: () => ({ warn: vi.fn() }) } as any, {} as any)
  return h.register.mock.calls[0]![1]
}
it('does not move inherited prepends inside, start an outer process, or ignore a shell requirement', async () => {
  const inspect = setup()
  for (const input of [{ prependCommand: 'nice', prependCommandSource: 'settings' }, { prependCommand: 'tool | other' }]) {
    await expect(inspect(input)).resolves.toBe('unsupported-launch')
  }
  expect(h.create).not.toHaveBeenCalled()
})
it('keeps the direct Java executor, classifies module/init failures and retries initialization', async () => {
  const inspect = setup()
  h.load.mockReturnValueOnce(undefined)
  await expect(inspect({})).resolves.toBe('module-missing')
  h.create.mockRejectedValueOnce(Error('unavailable'))
  await expect(inspect({})).resolves.toBe('init-failed')
  const plan: SandboxExecutor = await inspect({ prependCommand: '   ' })
  await plan.spawn({ gamePath: dir, javaPath: '/jdk/bin/java' } as any, '/jdk/bin/java', ['one'])
  expect(h.spawn.mock.calls[0][0]).toMatchObject({ executable: '/jdk/bin/java', args: ['one'], isJvm: true })
})
it('uses the same resolved executable and exact argv for admission and native spawn', async () => {
  const inspect = setup()
  const tools = join(dir, 'my tools')
  const name = process.platform === 'win32' ? 'preview.exe' : 'preview'
  const file = join(tools, name)
  await mkdir(tools); await writeFile(file, ''); await chmod(file, 0o755)
  for (const command of ['preview', `"./my tools/${name}"`, `"${file}"`]) {
    const input = { gameDirectory: dir, prependCommand: `${command} --label="two words" "" " "`, env: { PATH: 'my tools', PATHEXT: '.EXE' } }
    const plan: SandboxExecutor = await inspect(input)
    expect(plan.command).toBe(input.prependCommand)
    await plan.spawn({ gamePath: dir, javaPath: '/jdk/bin/java' } as any, '/jdk/bin/java', ['-Xmx1G'])
    const native = h.spawn.mock.lastCall![0]
    expect(process.platform === 'win32' ? native.executable.toLowerCase() : native.executable)
      .toBe(process.platform === 'win32' ? file.toLowerCase() : file)
    expect(native).toMatchObject({ isJvm: false, args: ['--label=two words', '', ' ', '/jdk/bin/java', `-Djava.io.tmpdir=${join(dir, '.sandbox-tmp')}`, '-Xmx1G'] })
  }
})
it('rejects a missing executable as a configuration error, not fallback', async () => {
  await expect(setup()({ gameDirectory: dir, prependCommand: 'missing', env: { PATH: dir } })).rejects.toMatchObject({ code: 'ENOENT', path: 'missing' })
  expect(h.spawn).not.toHaveBeenCalled()
})
it.skipIf(process.platform !== 'win32')('resolves the actual PATHEXT file before deciding: bare and explicit batch names both need consent', async () => {
  const inspect = setup()
  // A bare non-executable file must not shadow a PATHEXT candidate.
  await writeFile(join(dir, 'preview'), '')
  await writeFile(join(dir, 'preview.cmd'), '')
  for (const name of ['preview', 'preview.cmd']) {
    await expect(inspect({ gameDirectory: dir, prependCommand: name, env: { Path: `"${dir}"`, PathExt: '.CMD;.EXE' } })).resolves.toBe('unsupported-launch')
  }
  await writeFile(join(dir, 'preview.exe'), '')
  await expect(inspect({ gameDirectory: dir, prependCommand: 'preview', env: { Path: `"${dir}"`, PathExt: '.EXE;.CMD' } })).resolves.toHaveProperty('spawn')
  expect(h.create).toHaveBeenCalledOnce()
})
it('lexes the supported literal subset, or explicitly declines ambiguous input', () => {
  expect(parsePrepend(`tool '' ab"cd" --label='a b'`, false)).toEqual(['tool', '', 'abcd', '--label=a b'])
  expect(parsePrepend('"C:\\Program Files\\tool.exe" "" --label="a b"', true)).toEqual(['C:\\Program Files\\tool.exe', '', '--label=a b'])
  for (const command of ['exec nice', 'tool "unterminated', 'tool a | b', 'NAME=value tool', 'tool "$HOME"']) expect(parsePrepend(command, false)).toBeUndefined()
  expect(parsePrepend('call preview', true)).toBeUndefined()
  expect(parsePrepend('tool %TEMP%', true)).toBeUndefined()
})
