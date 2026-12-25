import { open, openEntryReadStream } from '@xmcl/unzip'
import { createWriteStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { backupByteLimiter, readBoundedBackupEntries, validateBackupEntries } from '../backup/archiveValidation'

export async function extractServerPack(
  archive: string,
  destination: string,
  options?: {
    /**
     * Allow replacing existing files at the destination. Creation flows keep
     * the exclusive write flag so a stale directory is never silently mixed
     * in; in-place server updates pass this to overwrite the previous pack.
     */
    overwrite?: boolean
  },
): Promise<void> {
  const zip = await open(archive)
  try {
    const entries = await readBoundedBackupEntries(zip)
    validateBackupEntries(entries)
    const files = entries.filter(entry => !entry.fileName.endsWith('/'))
    if (!files.length) throw new Error('The server pack contains no files')

    const first = files[0].fileName.split('/')[0]
    const prefix = `${first}/`
    const hasWrapper = files.every(entry => entry.fileName.startsWith(prefix)) &&
      files.some(entry => /^[^/]+\/(?:start|run|forge|neoforge|fabric|server|minecraft_server)[^/]*\.(?:jar|sh|bat)$/i.test(entry.fileName))
    const reserved = new Set(['instance.json', 'instance-lock.json', 'modpack-metadata.json'])
    const budget = { bytes: 0 }
    for (const entry of files) {
      const path = hasWrapper ? entry.fileName.slice(prefix.length) : entry.fileName
      if (reserved.has(path.toLowerCase())) throw new Error(`Server pack contains reserved file: ${path}`)
      const output = join(destination, ...path.split('/'))
      await mkdir(dirname(output), { recursive: true })
      await pipeline(await openEntryReadStream(zip, entry), backupByteLimiter(entry, budget), createWriteStream(output, { flags: options?.overwrite ? 'w' : 'wx' }))
    }
  } finally {
    zip.close()
  }
}
