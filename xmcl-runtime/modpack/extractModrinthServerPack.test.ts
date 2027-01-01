import { createHash } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { afterEach, beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import * as transfer from '@xmcl/file-transfer'
import { ZipFile } from 'yazl'
import { extractModrinthServerPack } from './extractModrinthServerPack'

const sha1 = (value: string) => createHash('sha1').update(value).digest('hex')

describe('extractModrinthServerPack', () => {
  const roots: string[] = []
  let server: Server
  let base: string
  beforeAll(async () => {
    server = createServer((req, res) => res.end(req.url === '/server.jar' ? 'server mod' : 'client mod'))
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  })
  afterAll(() => new Promise(resolve => server.close(resolve)))
  afterEach(async () => {
    await Promise.all(roots.splice(0).map(path => rm(path, { recursive: true, force: true })))
  })

  async function pack(files: unknown[], extra: Record<string, string> = {}) {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-mrpack-'))
    roots.push(root)
    const source = join(root, 'pack.mrpack')
    const destination = join(root, 'server')
    await mkdir(destination)
    const zip = new ZipFile()
    zip.addBuffer(Buffer.from(JSON.stringify({
      formatVersion: 1, game: 'minecraft', versionId: '1', name: 'Pack',
      dependencies: { minecraft: '1.20.1', 'fabric-loader': '0.15.0' }, files,
    })), 'modrinth.index.json')
    for (const [path, content] of Object.entries(extra)) zip.addBuffer(Buffer.from(content), path)
    const writing = pipeline(zip.outputStream, createWriteStream(source))
    zip.end()
    await writing
    return { source, destination }
  }

  it('installs server files, applies server overrides and skips client-only files', async () => {
    const { source, destination } = await pack([
      { path: 'mods/server.jar', hashes: { sha1: sha1('server mod') }, downloads: [`${base}/server.jar`], env: { client: 'required', server: 'required' } },
      { path: 'mods/client.jar', hashes: { sha1: sha1('client mod') }, downloads: [`${base}/client.jar`], env: { client: 'required', server: 'unsupported' } },
    ], {
      'overrides/config/a.toml': 'base',
      'overrides/config/b.toml': 'base',
      'server-overrides/config/b.toml': 'server',
    })
    const { manifest } = await extractModrinthServerPack(source, destination)
    expect(manifest.dependencies['fabric-loader']).toBe('0.15.0')
    expect(await readFile(join(destination, 'mods', 'server.jar'), 'utf8')).toBe('server mod')
    await expect(readFile(join(destination, 'mods', 'client.jar'))).rejects.toThrow()
    expect(await readFile(join(destination, 'config', 'a.toml'), 'utf8')).toBe('base')
    expect(await readFile(join(destination, 'config', 'b.toml'), 'utf8')).toBe('server')
  })

  it('rejects unsafe paths and checksum mismatches', async () => {
    const unsafe = await pack([
      { path: '../evil.jar', hashes: { sha1: sha1('server mod') }, downloads: [`${base}/server.jar`] },
    ])
    await expect(extractModrinthServerPack(unsafe.source, unsafe.destination)).rejects.toThrow('Unsafe')
    const mismatch = await pack([
      { path: 'mods/server.jar', hashes: { sha1: sha1('other') }, downloads: [`${base}/server.jar`] },
    ])
    const mods = join(mismatch.destination, 'mods')
    await mkdir(mods)
    await writeFile(join(mods, 'server.jar'), 'previous version')
    await expect(extractModrinthServerPack(mismatch.source, mismatch.destination)).rejects.toThrow('Checksum mismatch for mods/server.jar')
    expect(await readFile(join(mods, 'server.jar'), 'utf8')).toBe('previous version')
    expect(await readdir(mods)).toEqual(['server.jar'])
  })

  it.each(['failure', 'cancellation'])('stops dispatch and drains slow writers on %s without losing the first reason', async mode => {
    const files = Array.from({ length: 9 }, (_, i) => ({
      path: `mods/${i}.jar`, hashes: { sha1: sha1('new') }, downloads: [`${base}/${i}.jar`],
    }))
    const { source, destination } = await pack(files)
    const controller = new AbortController()
    const first = new Error(mode)
    const started = Promise.withResolvers<void>()
    const aborted = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    let active = 0
    let stoppedBeforeCleanup = false
    const download = vi.spyOn(transfer, 'download').mockImplementation(async ({ destination: pending, signal }) => {
      if (++active === 8) started.resolve()
      signal?.addEventListener('abort', () => {
        if (pending.endsWith('7.jar')) stoppedBeforeCleanup = existsSync(pending)
        aborted.resolve()
      }, { once: true })
      try {
        await started.promise
        if (mode === 'failure' && pending.endsWith('7.jar')) {
          await writeFile(pending, 'partial')
          throw first
        }
        // Ignore cancellation until released, like an already issued disk write.
        await release.promise
        if (pending.endsWith('0.jar')) throw new Error('later failure')
        await writeFile(pending, 'new')
      } finally {
        active--
      }
    })
    let settled = false
    const result = extractModrinthServerPack(source, destination, { signal: controller.signal })
      .catch(error => error).finally(() => { settled = true })
    try {
      await started.promise
      if (mode === 'cancellation') controller.abort(first)
      await aborted.promise
      if (mode === 'failure') expect(stoppedBeforeCleanup).toBe(true)
      expect(active).toBeGreaterThan(0)
      expect(settled).toBe(false)
      release.resolve()
      expect(await result).toBe(first)
      expect(active).toBe(0)
      expect(download).toHaveBeenCalledTimes(8)
      expect(await readdir(join(destination, 'mods'))).toEqual([])
    } finally {
      release.resolve()
      await result
      download.mockRestore()
    }
  })
})
