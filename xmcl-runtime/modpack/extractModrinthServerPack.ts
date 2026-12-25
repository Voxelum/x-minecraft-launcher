import type { ModrinthModpackManifest } from '@xmcl/instance'
import type { DownloadBaseOptions } from '@xmcl/file-transfer'
import { open, openEntryReadStream, readEntry } from '@xmcl/unzip'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { backupByteLimiter, readBoundedBackupEntries, validateBackupEntries } from '../backup/archiveValidation'
import { downloadStaged } from '../market/downloadStaged'
import type { ExtractedServerPackFile } from './extractServerPack'
import { sha1OfFile } from './serverPackFiles'
import { parseManifestJson } from './utils/parseManifestJson'

const RESERVED = new Set(['instance.json', 'instance-lock.json', 'modpack-metadata.json'])
const CONCURRENCY = 8

function resolveSafe(destination: string, path: string) {
  const root = resolve(destination)
  const target = resolve(root, ...path.split('/'))
  if (!target.startsWith(root + sep) || RESERVED.has(path.toLowerCase())) {
    throw new Error(`Unsafe modpack file path: ${path}`)
  }
  return target
}

/**
 * Install a Modrinth `.mrpack` as a standalone server: server-supported files
 * are downloaded and `overrides` plus `server-overrides` are extracted
 * (the latter taking precedence). Client-only files are skipped.
 *
 * @param excludePaths instance-relative paths to skip (update window:
 *   unchecked adds), applied to overrides and manifest files alike.
 * @returns the parsed manifest and the emitted files with their SHA-1, so
 *   callers can record the server pack manifest for update diffs.
 */
export async function extractModrinthServerPack(
  archive: string,
  destination: string,
  options: DownloadBaseOptions = {},
  excludePaths?: string[],
): Promise<{ manifest: ModrinthModpackManifest; files: ExtractedServerPackFile[] }> {
  const zip = await open(archive)
  try {
    const entries = await readBoundedBackupEntries(zip)
    validateBackupEntries(entries)
    const index = entries.find(entry => entry.fileName === 'modrinth.index.json')
    if (!index) throw new Error('The archive is not a Modrinth modpack')
    const manifest = parseManifestJson<ModrinthModpackManifest>(await readEntry(zip, index))

    const exclude = new Set((excludePaths ?? []).map(path => path.replaceAll('\\', '/')))
    const selected = new Map<string, (typeof entries)[number]>()
    for (const prefix of ['overrides/', 'server-overrides/']) {
      for (const entry of entries) {
        if (entry.fileName.endsWith('/') || !entry.fileName.startsWith(prefix)) continue
        selected.set(entry.fileName.slice(prefix.length), entry)
      }
    }

    const budget = { bytes: 0 }
    const emitted: ExtractedServerPackFile[] = []
    for (const [path, entry] of selected) {
      if (exclude.has(path)) continue
      const output = resolveSafe(destination, path)
      await mkdir(dirname(output), { recursive: true })
      // Stage beside the destination and rename so the resource watcher
      // never parses a half-written file.
      const pending = `${output}.pending`
      try {
        await pipeline(await openEntryReadStream(zip, entry), backupByteLimiter(entry, budget), createWriteStream(pending, { flags: 'w' }))
        const sha1 = await sha1OfFile(pending)
        await rename(pending, output)
        emitted.push({ path, sha1 })
      } catch (error) {
        await rm(pending, { force: true })
        throw error
      }
    }

    const files = manifest.files.filter(file => file.env?.server !== 'unsupported' && !exclude.has(file.path))
    let next = 0
    const worker = async () => {
      while (next < files.length) {
        const file = files[next++]
        const output = resolveSafe(destination, file.path)
        if (!file.downloads?.length || !file.hashes?.sha1) {
          throw new Error(`Modrinth file ${file.path} has no download URL or SHA-1 hash`)
        }
        await mkdir(dirname(output), { recursive: true })
        await downloadStaged({ ...options, url: file.downloads, destination: output })
        if ((await sha1OfFile(output)) !== file.hashes.sha1.toLowerCase()) {
          await rm(output, { force: true })
          throw new Error(`Checksum mismatch for ${file.path}`)
        }
        emitted.push({ path: file.path, sha1: file.hashes.sha1.toLowerCase() })
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker))
    return { manifest, files: emitted }
  } finally {
    await zip.close()
  }
}
