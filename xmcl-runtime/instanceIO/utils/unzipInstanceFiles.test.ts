import { open, openEntryReadStream, readAllEntries } from '@xmcl/unzip'
import { createHash } from 'crypto'
import { createWriteStream } from 'fs'
import { mkdtemp, ensureDir, pathExists, readFile, remove, writeFile } from 'fs-extra'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { PassThrough } from 'stream'
import { pipeline } from 'stream/promises'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ZipFile } from 'yazl'
import { ZipManager } from '~/infra/zip_manager'
import { unzipInstanceFiles } from './unzipInstanceFiles'

vi.mock('@xmcl/unzip', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@xmcl/unzip')>()
  return {
    ...actual,
    open: vi.fn(actual.open),
    openEntryReadStream: vi.fn(actual.openEntryReadStream),
    readAllEntries: vi.fn(actual.readAllEntries),
  }
})

describe('unzipInstanceFiles', () => {
  const roots: string[] = []
  afterEach(async () => {
    vi.resetAllMocks()
    await Promise.all(roots.splice(0).map(path => remove(path)))
  })

  async function fixture(count = 1) {
    const root = await mkdtemp(join(tmpdir(), 'xmcl-ready-zip-'))
    roots.push(root)
    const zipPath = join(root, 'pack.zip')
    const zip = new ZipFile()
    const queue = Array.from({ length: count }, (_, i) => {
      const entryName = `config/${i}.txt`
      zip.addBuffer(Buffer.from('abc'), entryName)
      return {
        file: { path: entryName, hashes: { crc32: '891568578' } },
        zipPath,
        entryName,
        destination: join(root, 'workspace', entryName),
      }
    })
    zip.end()
    await pipeline(zip.outputStream, createWriteStream(zipPath))
    return { root, zipPath, destination: queue[0].destination, queue }
  }

  it('replaces a same-size partial extraction instead of trusting its size', async () => {
    const { destination, queue } = await fixture()
    await ensureDir(dirname(destination))
    await writeFile(destination, 'bad')
    const finished = new Set<string>()
    await unzipInstanceFiles(queue, finished, new AbortController().signal)
    expect(await readFile(destination, 'utf8')).toBe('abc')
    expect([...finished]).toEqual([queue[0].file.path])
  })

  it('does not publish an entry with a bad checksum', async () => {
    const { queue } = await fixture()
    queue[0].file.hashes.crc32 = '123'
    const finished = new Set<string>()
    await expect(unzipInstanceFiles(queue, finished, new AbortController().signal))
      .rejects.toMatchObject({ name: 'ChecksumNotMatchError', expect: '123', actual: '891568578' })
    expect(finished.size).toBe(0)
    expect((await vi.mocked(open).mock.results[0].value).isOpen).toBe(false)
  })

  it('rejects a stronger manifest hash mismatch even when the archive CRC matches', async () => {
    const { queue } = await fixture()
    const finished = new Set<string>()
    Object.assign(queue[0].file.hashes, { sha512: createHash('sha512').update('bad').digest('hex') })
    await expect(unzipInstanceFiles(queue, finished, new AbortController().signal))
      .rejects.toMatchObject({ name: 'ChecksumNotMatchError', algorithm: 'sha512' })
    expect(finished.size).toBe(0)
  })

  it('reports a missing entry rather than treating extraction as complete', async () => {
    const { queue } = await fixture()
    queue[0].entryName = 'missing.txt'
    const finished = new Set<string>()
    await expect(unzipInstanceFiles(queue, finished, new AbortController().signal))
      .rejects.toThrow('Missing ZIP entry')
    expect(finished.size).toBe(0)
  })

  it('handles an empty queue and does not open archives for already cancelled work', async () => {
    const { root, queue } = await fixture()
    const controller = new AbortController()
    await unzipInstanceFiles([], new Set(), controller.signal)
    controller.abort()
    await expect(unzipInstanceFiles(queue, new Set(), controller.signal))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(open).not.toHaveBeenCalled()
    expect(await pathExists(join(root, 'workspace'))).toBe(false)
  })

  it('keeps later workers running when the modpack preview disposes its copy of the ZIP', async () => {
    const { zipPath, queue } = await fixture(20)
    const preview = await new ZipManager().open(zipPath)
    const readStream = vi.mocked(openEntryReadStream).getMockImplementation()!
    vi.mocked(openEntryReadStream).mockImplementationOnce((zip, entry) => {
      preview.dispose()
      expect(preview.file.isOpen).toBe(false)
      expect(zip).not.toBe(preview.file)
      return readStream(zip, entry)
    })

    const finished = new Set<string>()
    try {
      await unzipInstanceFiles(queue, finished, new AbortController().signal)
      expect(finished.size).toBe(queue.length)
      expect(await readFile(queue.at(-1)!.destination, 'utf8')).toBe('abc')
      expect(open).toHaveBeenCalledTimes(2) // The preview and one extraction handle, not one per job.
      expect((await vi.mocked(open).mock.results[1].value).isOpen).toBe(false)
    } finally {
      preview.dispose()
    }
  })

  it.each([false, true])('waits for in-flight extraction before closing (abort: %s)', async (abort) => {
    const { queue } = await fixture(2)
    queue[1].entryName = 'missing.txt'
    const waiting = Promise.withResolvers<void>()
    const stream = new PassThrough()
    vi.mocked(openEntryReadStream).mockImplementationOnce(async () => {
      waiting.resolve()
      return stream
    })
    const controller = new AbortController()
    const finished = new Set<string>()
    const extraction = unzipInstanceFiles(queue, finished, controller.signal)
    const rejected = abort
      ? expect(extraction).rejects.toMatchObject({ name: 'AbortError' })
      : expect(extraction).rejects.toThrow('Missing ZIP entry')
    await waiting.promise
    const archive = await vi.mocked(open).mock.results[0].value
    expect(archive.isOpen).toBe(true)

    if (abort) controller.abort()
    else stream.end('abc')
    await rejected
    expect(stream.destroyed).toBe(true)
    expect(archive.isOpen).toBe(false)
    expect([...finished]).toEqual(abort ? [] : [queue[0].file.path])
  })

  it('closes already-opened archives when a later open fails', async () => {
    const { root, queue } = await fixture(2)
    queue[1].zipPath = join(root, 'missing.zip')
    await expect(unzipInstanceFiles(queue, new Set(), new AbortController().signal))
      .rejects.toMatchObject({ name: 'UnzipFileNotFoundError', code: 'ENOENT' })
    expect(openEntryReadStream).not.toHaveBeenCalled()
    expect((await vi.mocked(open).mock.results[0].value).isOpen).toBe(false)
  })

  it('closes the archive when scanning its central directory fails', async () => {
    const { queue } = await fixture()
    const failure = new Error('Invalid ZIP central directory')
    vi.mocked(readAllEntries).mockRejectedValueOnce(failure)
    await expect(unzipInstanceFiles(queue, new Set(), new AbortController().signal)).rejects.toBe(failure)
    expect(openEntryReadStream).not.toHaveBeenCalled()
    expect((await vi.mocked(open).mock.results[0].value).isOpen).toBe(false)
  })
})
