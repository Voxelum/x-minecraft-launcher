import { createWriteStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { ZipFile } from 'yazl'
import { extractServerPack } from './extractServerPack'

const sha1 = (content: string) => createHash('sha1').update(content).digest('hex')

describe('extractServerPack', () => {
  const roots: string[] = []
  afterEach(async () => {
    await Promise.all(roots.splice(0).map(path => rm(path, { recursive: true, force: true })))
  })

  async function archive(files: Record<string, string>) {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-server-pack-'))
    roots.push(root)
    const source = join(root, 'server.zip')
    const destination = join(root, 'server')
    await mkdir(destination)
    const zip = new ZipFile()
    for (const [path, content] of Object.entries(files)) zip.addBuffer(Buffer.from(content), path)
    const writing = pipeline(zip.outputStream, createWriteStream(source))
    zip.end()
    await writing
    return { source, destination }
  }

  it('extracts server files and strips a top-level pack directory', async () => {
    const { source, destination } = await archive({ 'pack/start.sh': 'start', 'pack/mods/mod.jar': 'mod' })
    await extractServerPack(source, destination)
    expect(await readFile(join(destination, 'start.sh'), 'utf8')).toBe('start')
    expect(await readFile(join(destination, 'mods', 'mod.jar'), 'utf8')).toBe('mod')
  })

  it('keeps a top-level mods directory when it is not a wrapper', async () => {
    const { source, destination } = await archive({ 'mods/mod.jar': 'mod' })
    await extractServerPack(source, destination)
    expect(await readFile(join(destination, 'mods', 'mod.jar'), 'utf8')).toBe('mod')
  })

  it('strips a wrapper containing a server.jar', async () => {
    const { source, destination } = await archive({ 'pack/server.jar': 'server', 'pack/mods/mod.jar': 'mod' })
    await extractServerPack(source, destination)
    expect(await readFile(join(destination, 'server.jar'), 'utf8')).toBe('server')
  })

  it('rejects files that would overwrite launcher metadata', async () => {
    const { source, destination } = await archive({ 'instance.json': '{}' })
    await expect(extractServerPack(source, destination)).rejects.toThrow('reserved file')
  })

  it('returns the emitted files with their sha1 and leaves no staging files', async () => {
    const { source, destination } = await archive({ 'pack/start.sh': 'start', 'pack/mods/mod.jar': 'mod' })
    const { files } = await extractServerPack(source, destination)
    expect(files).toEqual([
      { path: 'start.sh', sha1: sha1('start') },
      { path: 'mods/mod.jar', sha1: sha1('mod') },
    ])
    // Every file is staged as `.pending` and renamed; nothing may linger.
    const leftovers = (await readdir(destination, { recursive: true }) as string[]).filter(name => name.endsWith('.pending'))
    expect(leftovers).toEqual([])
  })

  it('skips excluded paths for in-place updates', async () => {
    const { source, destination } = await archive({ 'pack/start.sh': 'start', 'pack/mods/mod.jar': 'mod' })
    const { files } = await extractServerPack(source, destination, { overwrite: true, excludePaths: ['mods/mod.jar'] })
    expect(files.map(file => file.path)).toEqual(['start.sh'])
    await expect(readFile(join(destination, 'mods', 'mod.jar'))).rejects.toThrow()
  })

  it('refuses to create over an existing file', async () => {
    const { source, destination } = await archive({ 'pack/start.sh': 'start' })
    await mkdir(join(destination, 'mods'), { recursive: true })
    await writeFile(join(destination, 'start.sh'), 'stale')
    await expect(extractServerPack(source, destination)).rejects.toThrow('already exists')
  })
})
