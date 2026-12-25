import { open, openEntryReadStream } from '@xmcl/unzip'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { backupByteLimiter, readBoundedBackupEntries, validateBackupEntries } from '../backup/archiveValidation'
import { createServerPackPathResolver, sha1OfFile } from './serverPackFiles'

/** A pack file extracted in place: instance-relative path and its SHA-1. */
export interface ExtractedServerPackFile {
  path: string
  sha1: string
}

export async function extractServerPack(
  archive: string,
  destination: string,
  options?: {
    /**
     * Allow replacing existing files at the destination. Creation flows keep
     * the exclusive-create safeguard so a stale directory is never silently
     * mixed in; in-place server updates pass this to overwrite the previous
     * pack.
     */
    overwrite?: boolean
    /** Instance-relative pack paths to skip (update window: unchecked adds). */
    excludePaths?: string[]
  },
): Promise<{ files: ExtractedServerPackFile[] }> {
  const zip = await open(archive)
  try {
    const entries = await readBoundedBackupEntries(zip)
    validateBackupEntries(entries)
    const files = entries.filter(entry => !entry.fileName.endsWith('/'))
    if (!files.length) throw new Error('The server pack contains no files')

    const resolvePath = createServerPackPathResolver(files.map(entry => entry.fileName))
    const reserved = new Set(['instance.json', 'instance-lock.json', 'modpack-metadata.json'])
    const exclude = new Set((options?.excludePaths ?? []).map(path => path.replaceAll('\\', '/')))
    const budget = { bytes: 0 }
    const extracted: ExtractedServerPackFile[] = []
    for (const entry of files) {
      const path = resolvePath(entry.fileName)
      if (reserved.has(path.toLowerCase())) throw new Error(`Server pack contains reserved file: ${path}`)
      if (exclude.has(path)) continue
      const output = join(destination, ...path.split('/'))
      await mkdir(dirname(output), { recursive: true })
      if (!options?.overwrite && (await stat(output).catch(() => undefined))) {
        throw new Error(`Server pack file already exists: ${path}`)
      }
      // Stage beside the destination and rename over it: the resource
      // watcher must never parse a half-written jar (InvalidZipFileError
      // toasts), and rename keeps each file's appearance atomic.
      const pending = `${output}.pending`
      try {
        await pipeline(await openEntryReadStream(zip, entry), backupByteLimiter(entry, budget), createWriteStream(pending, { flags: 'w' }))
        const sha1 = await sha1OfFile(pending)
        await rename(pending, output)
        extracted.push({ path, sha1 })
      } catch (error) {
        await rm(pending, { force: true })
        throw error
      }
    }
    return { files: extracted }
  } finally {
    await zip.close()
  }
}
