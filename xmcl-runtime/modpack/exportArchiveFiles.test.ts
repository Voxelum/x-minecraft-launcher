import { open, readAllEntries } from '@xmcl/unzip'
import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { ZipFile } from 'yazl'
import { addExportFileAsOverride, getModrinthProfileFiles } from './exportArchiveFiles'

function finishZip(zip: ZipFile): Promise<Buffer> {
  zip.end()
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    zip.outputStream.on('data', (chunk: Buffer) => chunks.push(chunk))
    zip.outputStream.on('end', () => resolve(Buffer.concat(chunks)))
    zip.outputStream.on('error', reject)
  })
}

async function getEntryNames(zip: ZipFile) {
  const archive = await open(await finishZip(zip))
  return (await readAllEntries(archive)).map(entry => entry.fileName).sort()
}

describe('modpack export archive files', () => {
  const directories: string[] = []

  afterEach(async () => {
    await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true })))
  })

  it('routes server-only overrides and server-compatible shared files to CurseForge server pack and Modrinth', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'xmcl-modpack-export-'))
    directories.push(directory)
    const sharedFile = join(directory, 'shared.txt')
    const clientOnlyFile = join(directory, 'client-only.txt')
    const serverFile = join(directory, 'server.txt')
    await Promise.all([
      writeFile(sharedFile, 'shared'),
      writeFile(clientOnlyFile, 'client-only'),
      writeFile(serverFile, 'server'),
    ])

    const curseforge = new ZipFile()
    const curseforgeServer = new ZipFile()
    const modrinth = new ZipFile()
    const archives = { curseforge, curseforgeServer, modrinth }
    const serverOnlyPaths = new Set(['config/server.txt'])

    addExportFileAsOverride(archives, sharedFile, { path: 'config/shared.txt' }, serverOnlyPaths)
    addExportFileAsOverride(
      archives,
      clientOnlyFile,
      { path: 'config/client-only.txt', env: { client: 'required', server: 'unsupported' } },
      serverOnlyPaths,
    )
    addExportFileAsOverride(
      archives,
      serverFile,
      {
        path: 'config/server.txt',
        source: 'server/config/server.txt',
        override: true,
        env: { client: 'unsupported', server: 'required' },
      },
      serverOnlyPaths,
    )

    await expect(getEntryNames(curseforge)).resolves.toEqual([
      'overrides/config/client-only.txt',
      'overrides/config/shared.txt',
    ])
    await expect(getEntryNames(curseforgeServer)).resolves.toEqual([
      'config/server.txt',
      'config/shared.txt',
    ])
    await expect(getEntryNames(modrinth)).resolves.toEqual([
      'client-overrides/config/client-only.txt',
      'overrides/config/shared.txt',
      'server-overrides/config/server.txt',
    ])
  })

  it('keeps same-path client and server files in universal, and includes shared server-compatible mods in server profile', () => {
    const sharedConfigClient = { path: 'config/shared.toml', source: 'config/shared.toml' }
    const sharedConfigServer = {
      path: 'config/shared.toml',
      source: 'server/config/shared.toml',
      override: true,
      env: { client: 'unsupported' as const, server: 'required' as const },
    }
    const sharedMod = {
      path: 'mods/both.jar',
      env: { client: 'required' as const, server: 'required' as const },
    }
    const clientOnlyMod = {
      path: 'mods/iris.jar',
      env: { client: 'required' as const, server: 'unsupported' as const },
    }
    const files = [sharedConfigClient, sharedMod, clientOnlyMod, sharedConfigServer]

    expect(getModrinthProfileFiles(files, 'universal')).toEqual([
      sharedConfigClient,
      sharedMod,
      clientOnlyMod,
      sharedConfigServer,
    ])
    expect(getModrinthProfileFiles(files, 'client')).toEqual([
      { ...sharedConfigClient, env: undefined },
      { ...sharedMod, env: undefined },
      { ...clientOnlyMod, env: undefined },
    ])
    expect(getModrinthProfileFiles(files, 'server')).toEqual([
      { ...sharedMod, env: undefined },
      { ...sharedConfigServer, env: undefined },
    ])
  })
})
