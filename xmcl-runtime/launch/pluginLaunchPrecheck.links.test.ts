import { lstat, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('~/app', () => ({ kGameDataPath: Symbol('gameDataPath') }))
vi.mock('~/instance', () => ({ InstanceService: class {} }))
vi.mock('~/install/InstallService', () => ({ VersionInstallService: class {} }))
vi.mock('~/java', () => ({ JavaService: class {} }))
vi.mock('~/launch', () => ({ LaunchService: class {} }))
vi.mock('~/peer', () => ({ PeerService: class {} }))
vi.mock('~/settings', () => ({ kSettings: Symbol('settings') }))
vi.mock('~/util/fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/util/fs')>()
  return { ...actual, linkOrCopyDirectory: vi.fn(actual.linkOrCopyDirectory) }
})

import { kGameDataPath } from '~/app'
import { isLinkTo } from '~/instance/utils/readLinkSafe'
import { LaunchService } from '~/launch'
import { linkOrCopyDirectory } from '~/util/fs'
import { pluginLaunchPrecheck } from './pluginLaunchPrecheck'

const roots: string[] = []
afterEach(async () => {
  vi.resetAllMocks()
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'xmcl-launch-link-'))
  roots.push(root)
  const shared = join(root, 'shared')
  const instance = join(root, 'instance')
  const sourceRoot = join(shared, 'versions')
  const destinationRoot = join(instance, 'server', 'versions')
  await mkdir(join(instance, 'server'), { recursive: true })
  const jar = join('1.20.1', '1.20.1.jar')
  const source = join(sourceRoot, jar)
  const destination = join(destinationRoot, jar)
  await mkdir(dirname(source), { recursive: true })
  const logger = { error: vi.fn(), warn: vi.fn() }
  const middleware = new Map<string, { onBeforeLaunch: (input: unknown, payload: unknown) => Promise<void> }>()
  const launch = { registerMiddleware: (value: { name: string; onBeforeLaunch: (input: unknown, payload: unknown) => Promise<void> }) => middleware.set(value.name, value) }
  const app = {
    registry: {
      get: async (key: unknown) => key === LaunchService ? launch : key === kGameDataPath ? (path: string) => join(shared, path) : { state: { subscribe: vi.fn() } },
    },
    getLogger: () => logger,
  }
  await pluginLaunchPrecheck(app as never, {} as never)
  const run = () => middleware.get('link-assets')!.onBeforeLaunch(
    { gameDirectory: instance }, { side: 'server', version: { libraries: [] } },
  )
  const fallback = vi.mocked(linkOrCopyDirectory)
  const normalLink = fallback.getMockImplementation()!
  const mockVersionsFallback = (implementation: () => Promise<boolean>) => {
    fallback.mockImplementation((from, to, log) => from === sourceRoot
      ? implementation()
      : normalLink(from, to, log))
  }
  return { root, source, sourceRoot, destination, destinationRoot, logger, run, fallback, mockVersionsFallback }
}

function linkError(code: string, path: string, dest: string) {
  return Object.assign(new Error(`${code}: ${path} -> ${dest}`), { code, errno: -1, syscall: 'link', path, dest })
}

const dirLinkType = process.platform === 'win32' ? 'junction' : 'dir'

it('backs up the exact conflicting directory, then retries the jar link', async () => {
  const { source, destination, logger, run, mockVersionsFallback } = await fixture()
  await writeFile(source, 'jar bytes')
  mockVersionsFallback(async () => {
    // Model the Windows hardlink fallback hitting a directory created after
    // the parent was checked. Keep unrelated sibling data in place.
    await mkdir(destination, { recursive: true })
    await writeFile(join(destination, 'keep.txt'), 'user data')
    await writeFile(join(dirname(destination), 'sibling.txt'), 'unrelated')
    throw linkError('EISDIR', source, destination)
  })

  await run()

  expect((await stat(destination)).ino).toBe((await stat(source)).ino)
  expect(await readFile(destination, 'utf8')).toBe('jar bytes')
  const parent = dirname(destination)
  const backups = (await readdir(parent)).filter(path => path.startsWith('.launch-link-backup-'))
  expect(backups).toHaveLength(1)
  expect(await readFile(join(parent, backups[0], '1.20.1.jar', 'keep.txt'), 'utf8')).toBe('user data')
  expect(await readFile(join(parent, 'sibling.txt'), 'utf8')).toBe('unrelated')
  expect(logger.error).not.toHaveBeenCalled()
})

it('keeps both directories untouched when the shared source is not a file', async () => {
  const { source, destination, logger, run, mockVersionsFallback } = await fixture()
  await mkdir(source)
  await writeFile(join(source, 'source.txt'), 'shared data')
  mockVersionsFallback(async () => {
    await mkdir(destination, { recursive: true })
    await writeFile(join(destination, 'keep.txt'), 'user data')
    throw linkError('EISDIR', source, destination)
  })

  await run()

  expect(await readFile(join(source, 'source.txt'), 'utf8')).toBe('shared data')
  expect(await readFile(join(destination, 'keep.txt'), 'utf8')).toBe('user data')
  expect(await readdir(dirname(destination))).toEqual(['1.20.1.jar'])
  expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ name: 'LaunchLinkError', code: 'EISDIR' }))
})

it.each(['outside', 'parent-link', 'leaf-link'])('does not modify unrelated data through %s', async (scenario) => {
  const { root, source, destination, destinationRoot, logger, run, mockVersionsFallback } = await fixture()
  await writeFile(source, 'jar bytes')
  const unrelated = join(root, 'unrelated')
  const existing = scenario === 'parent-link' ? join(unrelated, '1.20.1.jar') : unrelated
  await mkdir(existing, { recursive: true })
  await writeFile(join(existing, 'keep.txt'), 'user data')
  mockVersionsFallback(async () => {
    if (scenario === 'parent-link') {
      await mkdir(destinationRoot)
      await symlink(unrelated, dirname(destination), dirLinkType)
    } else if (scenario === 'leaf-link') {
      await mkdir(dirname(destination), { recursive: true })
      await symlink(unrelated, destination, dirLinkType)
    }
    throw linkError('EISDIR', source, scenario === 'outside' ? unrelated : destination)
  })

  await run()

  expect(await readdir(existing)).toEqual(['keep.txt'])
  expect(await readFile(join(existing, 'keep.txt'), 'utf8')).toBe('user data')
  if (scenario === 'parent-link') expect((await lstat(dirname(destination))).isSymbolicLink()).toBe(true)
  if (scenario === 'leaf-link') expect((await lstat(destination)).isSymbolicLink()).toBe(true)
  expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ name: 'LaunchLinkError', code: 'EISDIR' }))
})

it('leaves an existing correct link in place and replaces a broken one', async () => {
  const { root, sourceRoot, destinationRoot, run, fallback } = await fixture()
  await symlink(sourceRoot, destinationRoot, dirLinkType)
  await run()
  expect(fallback.mock.calls.some(([from]) => from === sourceRoot)).toBe(false)

  await rm(destinationRoot, { recursive: true })
  await symlink(join(root, 'missing'), destinationRoot, dirLinkType)
  await run()
  expect(await isLinkTo(destinationRoot, sourceRoot)).toBe(true)
})

it('keeps EEXIST idempotent when another writer created the correct root link', async () => {
  const { sourceRoot, destinationRoot, logger, run, mockVersionsFallback } = await fixture()
  mockVersionsFallback(async () => {
    await symlink(sourceRoot, destinationRoot, dirLinkType)
    throw linkError('EEXIST', sourceRoot, destinationRoot)
  })
  await run()
  expect(await isLinkTo(destinationRoot, sourceRoot)).toBe(true)
  expect(logger.error).not.toHaveBeenCalled()
})

it('coalesces concurrent setup of the same folder', async () => {
  const { sourceRoot, destinationRoot, logger, run, fallback, mockVersionsFallback } = await fixture()
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  mockVersionsFallback(async () => {
    entered.resolve()
    await release.promise
    await symlink(sourceRoot, destinationRoot, dirLinkType)
    return true
  })
  const result = Promise.all([run(), run()])
  await entered.promise
  release.resolve()
  await result
  expect(fallback.mock.calls.filter(([from]) => from === sourceRoot)).toHaveLength(1)
  expect(logger.error).not.toHaveBeenCalled()
})
