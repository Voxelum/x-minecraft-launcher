import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { LaunchOptions } from '@xmcl/runtime-api'
import { ZipFile } from 'yazl'
import { afterEach, expect, it, vi } from 'vitest'
import { repairForgeServer } from './repairForgeServer'

const roots: string[] = []
const jarName = 'forge-1.12.2-14.23.5.2860.jar'
const library = 'libraries/org/apache/logging/log4j/log4j-api/2.15.0/log4j-api-2.15.0.jar'
const server = 'minecraft_server.1.12.2.jar'

afterEach(async () => {
  await Promise.all(roots.splice(0).map(path => rm(path, { recursive: true, force: true })))
})

async function fixture(classPath = `libraries/existing.jar ${library} ${server}`) {
  const root = await mkdtemp(join(tmpdir(), 'xmcl-forge-repair-'))
  roots.push(root)
  const zip = new ZipFile()
  zip.addBuffer(Buffer.from(`Manifest-Version: 1.0\r\nClass-Path: ${classPath}\r\n\r\n`), 'META-INF/MANIFEST.MF')
  zip.end()
  const chunks: Buffer[] = []
  for await (const chunk of zip.outputStream) chunks.push(Buffer.from(chunk))
  await writeFile(join(root, jarName), Buffer.concat(chunks))
  const java = join(root, 'java')
  await writeFile(java, `#!/bin/sh
cp "$SOURCE_JAR" "${jarName}"
mkdir -p "$(dirname "${library}")" libraries
printf log4j > "${library}"
printf minecraft > "${server}"
printf replacement > libraries/existing.jar
`)
  await chmod(java, 0o755)
  return {
    root,
    options: { gameDirectory: root, java, env: { SOURCE_JAR: join(root, jarName) } } satisfies Pick<LaunchOptions, 'java' | 'gameDirectory' | 'env'>,
    cleanup: vi.fn().mockResolvedValue(undefined),
  }
}

it.skipIf(process.platform === 'win32')('repairs missing Forge dependencies without replacing pack files', async () => {
  const { root, options, cleanup } = await fixture()
  await mkdir(join(root, 'libraries'))
  await writeFile(join(root, 'libraries/existing.jar'), 'preserve')
  const acquire = vi.fn().mockResolvedValue({ path: '/installer.jar', cleanup })
  await repairForgeServer(options, acquire)
  expect(acquire).toHaveBeenCalledWith(jarName)
  expect(cleanup).toHaveBeenCalledOnce()
  expect(await readFile(join(root, library), 'utf8')).toBe('log4j')
  expect(await readFile(join(root, server), 'utf8')).toBe('minecraft')
  expect(await readFile(join(root, 'libraries/existing.jar'), 'utf8')).toBe('preserve')
  await repairForgeServer(options, acquire)
  expect(acquire).toHaveBeenCalledOnce()
})

it.skipIf(process.platform === 'win32')('refuses to repair with a mismatched installer', async () => {
  const { root, options, cleanup } = await fixture()
  await mkdir(join(root, 'libraries'))
  await writeFile(join(root, 'libraries/existing.jar'), 'preserve')
  const other = join(root, 'other.jar')
  await writeFile(other, 'different Forge launcher')
  options.env = { SOURCE_JAR: other }
  await expect(repairForgeServer(options, async () => ({ path: '/installer.jar', cleanup }))).rejects.toThrow('does not match')
  await expect(readFile(join(root, library))).rejects.toMatchObject({ code: 'ENOENT' })
  expect(cleanup).toHaveBeenCalledOnce()
})

it('rejects class path entries outside the server directory', async () => {
  const { options } = await fixture('../outside.jar')
  await expect(repairForgeServer(options, async () => { throw new Error('must not acquire') })).rejects.toThrow('leaves the server directory')
})

it.skipIf(process.platform === 'win32')('does not use a linked shared library directory', async () => {
  const { root, options } = await fixture()
  const shared = join(root, 'shared')
  await mkdir(shared)
  await symlink(shared, join(root, 'libraries'))
  await expect(repairForgeServer(options, async () => { throw new Error('must not acquire') })).rejects.toThrow('linked outside')
})

it.skipIf(process.platform === 'win32')('does not overwrite an invalid existing dependency', async () => {
  const { root, options } = await fixture()
  await mkdir(dirname(join(root, library)), { recursive: true })
  await writeFile(join(root, library), '')
  await expect(repairForgeServer(options, async () => { throw new Error('must not acquire') })).rejects.toThrow('not a usable file')
})
