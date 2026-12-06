import { InstanceFile, getInstanceFileChecksum } from '@xmcl/instance'
import { Tracker, onProgress } from '@xmcl/installer'
import { open, openEntryReadStream, readAllEntries } from '@xmcl/unzip'
import { WorkerQueue, isSystemError } from '@xmcl/utils'
import { createWriteStream } from 'fs'
import { ensureDir } from 'fs-extra'
import { dirname } from 'path'
import { pipeline } from 'stream/promises'
import { Entry, ZipFile } from '@xmcl/yauzl'
import { InstallInstanceTrackerEvents } from '@xmcl/runtime-api'
import { Crc32 } from '@aws-crypto/crc32'
import { createHash } from 'crypto'
import { assertInstanceFileChecksum } from './verifyInstanceFile'

async function processEntry(
  zip: ZipFile,
  entry: Entry,
  file: InstanceFile,
  destination: string,
  signal: AbortSignal,
  progress: { progress: number; total: number },
) {
  signal.throwIfAborted()
  await ensureDir(dirname(destination))
  signal.throwIfAborted()
  const stream = await openEntryReadStream(zip, entry)
  const checksum = new Crc32()
  const expected = getInstanceFileChecksum(file)
  const hash = expected && expected.algorithm !== 'crc32' ? createHash(expected.algorithm) : undefined
  stream.on('data', (chunk) => {
    checksum.update(chunk)
    hash?.update(chunk)
    progress.progress += chunk.length
  })
  await pipeline(stream, createWriteStream(destination), { signal })
  const actual = checksum.digest()
  if (actual !== entry.crc32) {
    throw Object.assign(new Error(`Checksum mismatch for ZIP entry: ${entry.fileName}`), {
      name: 'ChecksumNotMatchError',
      file: destination,
      expect: String(entry.crc32),
      actual: String(actual),
    })
  }
  if (expected) assertInstanceFileChecksum(expected, destination, hash ? hash.digest('hex') : String(actual))
}

type UnzipJob = { file: InstanceFile; zipPath: string; entryName: string; destination: string }

/**
 * Unzip instance files from zip archives with progress tracking.
 */
export async function unzipInstanceFiles(
  queue: UnzipJob[],
  finished: Set<string>,
  signal: AbortSignal,
  tracker?: Tracker<InstallInstanceTrackerEvents>,
): Promise<void> {
  signal.throwIfAborted()
  if (queue.length === 0) return

  const progress = onProgress(tracker, 'install-instance.unzip', { count: queue.length })
  const archives = new Map<string, { zip: ZipFile; entries: Map<string, Entry> }>()
  try {
    // Own the handles for this batch. A modpack preview shares ZipManager's
    // cache and can dispose its archive while installation is still using it.
    for (const { zipPath, entryName } of queue) {
      signal.throwIfAborted()
      let archive = archives.get(zipPath)
      if (!archive) {
        const zip = await open(zipPath).catch((e) => {
          if (isSystemError(e) && e.code === 'ENOENT') e.name = 'UnzipFileNotFoundError'
          throw e
        })
        archive = { zip, entries: new Map() }
        // Track before scanning so a central-directory failure closes it too.
        archives.set(zipPath, archive)
        for (const entry of await readAllEntries(zip)) archive.entries.set(entry.fileName, entry)
      }
      const entry = archive.entries.get(entryName)
      if (entry) progress.total += entry.uncompressedSize
    }

    const allErrors: Error[] = []
    const workerQueue = new WorkerQueue<UnzipJob>(async ({ file, zipPath, entryName, destination }) => {
      signal.throwIfAborted()
      const { zip, entries } = archives.get(zipPath)!
      const entry = entries.get(entryName)
      if (!entry) throw Object.assign(new Error(`Missing ZIP entry: ${entryName}`), { zipPath, entryName })
      try {
        await processEntry(zip, entry, file, destination, signal, progress)
        finished.add(file.path)
      } catch (e) {
        throw Object.assign(e as Error, { zipEntry: entry, zipPath })
      }
    }, 16, { shouldRetry: () => false })
    workerQueue.onerror = (_job, e) => allErrors.push(e)

    await new Promise<void>((resolve) => {
      workerQueue.onIdle = resolve
      for (const job of queue) workerQueue.push(job)
    })

    // Active pipelines have settled and queued jobs have observed cancellation.
    signal.throwIfAborted()
    if (allErrors.length === 1) throw allErrors[0]
    if (allErrors.length > 1) {
      throw new AggregateError(allErrors.flatMap((e) => (e instanceof AggregateError ? e.errors : e)))
    }
  } finally {
    for (const { zip } of archives.values()) zip.close()
  }
}
