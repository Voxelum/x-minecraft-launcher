import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { afterEach, beforeAll, afterAll, describe, expect, it } from 'vitest'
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
    await expect(extractModrinthServerPack(mismatch.source, mismatch.destination)).rejects.toThrow('Checksum mismatch')
  })
})
