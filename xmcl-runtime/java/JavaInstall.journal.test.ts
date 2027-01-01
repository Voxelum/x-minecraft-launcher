import { mkdir, mkdtemp, readFile, readdir, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import { readJavaReplacementJournal } from './javaReplacementJournal'

const inspectJava = vi.hoisted(() => vi.fn())
vi.mock('@xmcl/installer', () => ({
  createJavaArchiveInstallWorkflow: (options: { destination: string }) => options,
  createJavaRuntimeManifestInstallWorkflow: vi.fn(),
  runInstallWorkflow: (workflow: unknown, install: (plan: unknown) => Promise<void>) => install(workflow),
  onDownloadMultiple: vi.fn(),
  resolveJavaWithDiagnostic: inspectJava,
}))
vi.mock('~/util/taskHelper', () => ({ getTracker: vi.fn() }))

import { installJavaRuntime } from './JavaInstall'

beforeEach(() => {
  inspectJava.mockReset().mockImplementation(async (path: string) => ({
    java: { path, version: '17.0.2', majorVersion: 17 }, stdout: '', stderr: '',
  }))
})

it.each([
  { layout: 'rooted', collision: false, fresh: false, os: 'linux', expected: 'bin/java' },
  { layout: 'wrapped', collision: false, fresh: false, os: 'linux', expected: 'bin/java' },
  { layout: 'wrapped', collision: false, fresh: true, os: 'linux', expected: 'bin/java' },
  { layout: 'wrapped', collision: true, fresh: true, os: 'linux', expected: 'bin/java' },
  { layout: 'wrapped', collision: true, fresh: false, os: 'linux', expected: 'bin/java' },
  { layout: 'multiple', collision: false, fresh: false, os: 'linux', expected: 'jdk/bin/java' },
  { layout: 'mac', collision: false, fresh: false, os: 'osx', expected: 'Contents/Home/bin/java' },
  { layout: 'wrapped', collision: false, fresh: false, os: 'windows', expected: 'bin/java.exe' },
])('installs $layout layout with collision=$collision and fresh=$fresh', async ({ layout, collision, fresh, os, expected }) => {
  const root = await mkdtemp(join(tmpdir(), 'xmcl-java-activation-'))
  const jre = join(root, 'jre')
  const old = join(jre, collision ? 'temurin17.0.2+1' : 'old')
  const metadata = {
    runtimes: [{
      name: 'temurin17.0.2+1', vendor: 'eclipse', runtimeOS: `${os === 'osx' ? 'mac-os' : os}-x64`,
      downloadType: 'archive', url: 'https://example.test/java.tar.gz',
      checksum: { type: 'sha256', hash: '1234' },
    }],
  }
  const app = {
    platform: { os, arch: 'x64' },
    fetch: async (_url: string, _options: RequestInit) => new Response(JSON.stringify(metadata)),
    mutex: { of: () => ({ runExclusive: (action: () => Promise<unknown>) => action() }) },
  }
  const installer = {
    async install(plan: { destination: string }) {
      const javaHome = layout === 'rooted' ? plan.destination
        : join(plan.destination, 'jdk', ...(layout === 'mac' ? ['Contents', 'Home'] : []))
      await mkdir(join(javaHome, 'bin'), { recursive: true })
      await mkdir(join(javaHome, 'lib'))
      await writeFile(join(javaHome, 'bin', os === 'windows' ? 'java.exe' : 'java'), 'fake')
      await writeFile(join(javaHome, 'lib', 'runtime'), 'library')
      if (process.platform !== 'win32') {
        await symlink('../lib/runtime', join(javaHome, 'bin', 'runtime-link'))
      }
      if (layout === 'multiple') await writeFile(join(plan.destination, 'NOTICE'), 'keep')
    },
  }
  try {
    const external = join(root, 'external-jdk')
    if (collision && fresh) {
      await mkdir(jre, { recursive: true })
      await mkdir(join(external, 'bin'), { recursive: true })
      await writeFile(join(external, 'bin', 'java'), 'user-java')
      await symlink(external, old, 'junction')
    } else {
      await mkdir(old, { recursive: true })
    }
    await writeFile(join(old, 'preserved'), 'old')
    if (os === 'windows') inspectJava.mockResolvedValueOnce({ stdout: '', stderr: '', timedOut: true })
    if (fresh && !collision) {
      let release!: () => void
      let started!: () => void
      const blocked = new Promise<void>(resolve => { release = resolve })
      const fetching = new Promise<void>(resolve => { started = resolve })
      const fetch = vi.spyOn(app, 'fetch').mockImplementationOnce(async () => {
        started()
        await blocked
        return new Response(JSON.stringify(metadata))
      })
      const controller = new AbortController()
      const install = (controller: AbortController) => installJavaRuntime(
        app as never, ((...parts: string[]) => join(root, ...parts)) as never,
        installer as never, { controller } as never,
        'net.adoptium.java', 'java17', 17, vi.fn(), '0'.repeat(64),
      )
      const cancelled = install(controller)
      await fetching
      const other = install(new AbortController())
      controller.abort()
      // Neither the shared fetch nor its other consumer has settled yet.
      await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' })
      expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(false)
      release()
      await expect(other).rejects.toThrow('metadata checksum')
      expect(fetch).toHaveBeenCalledTimes(1)
      fetch.mockRestore()
    }
    if (fresh) {
      // Simulate a downloader which resolves even after cancellation. The next
      // attempt below must still be able to use the canonical destination.
      const controller = new AbortController()
      await expect(installJavaRuntime(
        app as never, ((...parts: string[]) => join(root, ...parts)) as never,
        { install: async (plan: { destination: string }) => {
          await installer.install(plan)
          controller.abort()
        } } as never, { controller } as never,
        'net.adoptium.java', 'java17', 17, vi.fn(),
      )).rejects.toMatchObject({ name: 'AbortError' })
      expect(await readdir(jre)).toEqual([collision ? 'temurin17.0.2+1' : 'old'])
      expect(await readFile(join(old, 'preserved'), 'utf8')).toBe('old')
    }
    const result = await installJavaRuntime(
      app as never, ((...parts: string[]) => join(root, ...parts)) as never,
      installer as never, { controller: new AbortController() } as never,
      'net.adoptium.java', 'java17', 17,
      async (path) => {
        const directory = join(jre, relative(jre, path).split(sep)[0])
        if (fresh) {
          expect(await readJavaReplacementJournal(directory, jre, false)).toBeUndefined()
        } else {
          expect(await readJavaReplacementJournal(directory, jre, false)).toMatchObject({
            path, replacesJava: join(old, 'bin', 'java'), replacementRuntime: old,
            isInternal: true, installVendor: 'net.adoptium.java',
            replacementIdentity: expect.any(String),
          })
        }

        return { path, version: '17.0.2', majorVersion: 17 }
      },
      undefined, undefined, fresh ? undefined : { javaPath: join(old, 'bin', 'java'), runtimePath: old },
    )
    if (collision) {
      expect(result.path).toMatch(/temurin17\.0\.2\+1-xmcl-[0-9a-f]{32}[/\\]bin[/\\]java$/)
    } else {
      expect(result.path).toBe(join(jre, 'temurin17.0.2+1', ...expected.split('/')))
    }
    if (os === 'windows') {
      const stagedExecutable = inspectJava.mock.calls[0][0]
      expect(stagedExecutable).not.toBe(result.path)
      expect(inspectJava).toHaveBeenCalledTimes(2)
      expect(inspectJava).toHaveBeenNthCalledWith(1, stagedExecutable, { timeout: 5000 })
      expect(inspectJava).toHaveBeenNthCalledWith(2, stagedExecutable, { timeout: 15000 })
    }
    if (layout === 'multiple') expect(await readFile(join(jre, 'temurin17.0.2+1', 'NOTICE'), 'utf8')).toBe('keep')
    if (process.platform !== 'win32') {
      expect(await readFile(join(result.path, '..', 'runtime-link'), 'utf8')).toBe('library')
    }
    expect(await readFile(join(old, 'preserved'), 'utf8')).toBe('old')
    if (collision && fresh) {
      expect(await readlink(old)).toBe(external)
      expect(await readFile(join(external, 'bin', 'java'), 'utf8')).toBe('user-java')
      expect((await readdir(external)).sort()).toEqual(['bin', 'preserved'])
    }
    if (!fresh) expect(result.replacementIdentity).toEqual(expect.any(String))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it.each([
  { failure: 'staged major mismatch', os: 'linux', message: 'Expected Java 17' },
  { failure: 'activation major mismatch', os: 'linux', message: 'Expected Java 17' },
  { failure: 'staging timeout', os: 'windows', message: 'timed out after 20000 ms during staging' },
  { failure: 'staging process error', os: 'windows', message: 'its executable could not be validated' },
])('handles $failure without replacing the old runtime', async ({ failure, os, message }) => {
  const root = await mkdtemp(join(tmpdir(), 'xmcl-java-invalid-'))
  const jre = join(root, 'jre')
  const old = join(jre, 'old')
  const app = {
    platform: { os, arch: 'x64' },
    fetch: async () => new Response(JSON.stringify({ runtimes: [{
      name: 'temurin17.0.2+1', vendor: 'eclipse', runtimeOS: `${os}-x64`,
      downloadType: 'archive', url: 'https://example.test/java.tar.gz',
      checksum: { type: 'sha256', hash: '1234' },
    }] })),
    mutex: { of: () => ({ runExclusive: (action: () => Promise<unknown>) => action() }) },
  }
  const installer = {
    async install(plan: { destination: string }) {
      await mkdir(join(plan.destination, 'bin'), { recursive: true })
      await writeFile(join(plan.destination, 'bin', os === 'windows' ? 'java.exe' : 'java'), 'new')
    },
  }
  const activate = vi.fn(async (path: string) => ({ path, version: '21', majorVersion: 21 }))
  try {
    await mkdir(old, { recursive: true })
    await writeFile(join(old, 'preserved'), 'old')
    if (failure === 'staged major mismatch') {
      inspectJava.mockResolvedValueOnce({ java: { path: '/staged/java', version: '21', majorVersion: 21 }, stdout: '', stderr: '' })
    } else if (failure === 'staging timeout') {
      inspectJava.mockResolvedValue({ stdout: '', stderr: '', timedOut: true })
    } else if (failure === 'staging process error') {
      inspectJava.mockResolvedValueOnce({ stdout: '', stderr: 'JVM failed to start', exitCode: 1 })
    }
    await expect(installJavaRuntime(
      app as never, ((...parts: string[]) => join(root, ...parts)) as never,
      installer as never, { controller: new AbortController() } as never,
      'net.adoptium.java', 'java17', 17, activate,
      undefined, undefined, { javaPath: join(old, 'bin', 'java'), runtimePath: old },
    )).rejects.toMatchObject({ name: 'InstallJavaError', message: expect.stringContaining(message) })
    expect(await readFile(join(old, 'preserved'), 'utf8')).toBe('old')
    expect(await readdir(jre)).toEqual(['old'])
    if (failure !== 'activation major mismatch') expect(activate).not.toHaveBeenCalled()
    expect(inspectJava).toHaveBeenCalledTimes(failure === 'staging timeout' ? 2 : 1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
