import type { ModrinthModpackManifest } from '@xmcl/instance'
import type { DownloadBaseOptions } from '@xmcl/file-transfer'
import { open, openEntryReadStream, readEntry } from '@xmcl/unzip'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { backupByteLimiter, readBoundedBackupEntries, validateBackupEntries } from '../backup/archiveValidation'
import { downloadStaged } from '../market/downloadStaged'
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

async function sha1Of(file: string) {
  const digest = createHash('sha1')
  for await (const chunk of createReadStream(file)) digest.update(chunk)
  return digest.digest('hex')
}

/**
 * Install a Modrinth `.mrpack` as a standalone server: server-supported files
 * are downloaded and `overrides` plus `server-overrides` are extracted
 * (the latter taking precedence). Client-only files are skipped.
 */
export async function extractModrinthServerPack(
  archive: string,
  destination: string,
  options: DownloadBaseOptions = {},
): Promise<ModrinthModpackManifest> {
  const zip = await open(archive)
  try {
    const entries = await readBoundedBackupEntries(zip)
    validateBackupEntries(entries)
    const index = entries.find(entry => entry.fileName === 'modrinth.index.json')
    if (!index) throw new Error('The archive is not a Modrinth modpack')
    const manifest = parseManifestJson<ModrinthModpackManifest>(await readEntry(zip, index))

    const selected = new Map<string, (typeof entries)[number]>()
    for (const prefix of ['overrides/', 'server-overrides/']) {
      for (const entry of entries) {
        if (entry.fileName.endsWith('/') || !entry.fileName.startsWith(prefix)) continue
        selected.set(entry.fileName.slice(prefix.length), entry)
      }
    }

    const budget = { bytes: 0 }
    for (const [path, entry] of selected) {
      const output = resolveSafe(destination, path)
      await mkdir(dirname(output), { recursive: true })
      await pipeline(await openEntryReadStream(zip, entry), backupByteLimiter(entry, budget), createWriteStream(output))
    }

    const files = manifest.files.filter(file => file.env?.server !== 'unsupported')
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
        if ((await sha1Of(output)) !== file.hashes.sha1.toLowerCase()) {
          await rm(output, { force: true })
          throw new Error(`Checksum mismatch for ${file.path}`)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker))
    return manifest
  } finally {
    zip.close()
  }
}
