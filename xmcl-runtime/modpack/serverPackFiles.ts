import type { InstanceFile, ModrinthModpackManifest } from '@xmcl/instance'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { open, openEntryReadStream, readEntry } from '@xmcl/unzip'
import { readBoundedBackupEntries, validateBackupEntries } from '../backup/archiveValidation'
import { parseManifestJson } from './utils/parseManifestJson'

type ZipEntry = Awaited<ReturnType<typeof readBoundedBackupEntries>>[number]

/** SHA-1 of a file on disk, streamed so large jars never buffer whole. */
export async function sha1OfFile(file: string): Promise<string> {
  const digest = createHash('sha1')
  for await (const chunk of createReadStream(file)) digest.update(chunk)
  return digest.digest('hex')
}

async function hashEntryStream(stream: AsyncIterable<Buffer>): Promise<string> {
  const digest = createHash('sha1')
  for await (const chunk of stream) digest.update(chunk)
  return digest.digest('hex')
}

/**
 * Map archive entry names to instance-relative paths: the wrapper folder of
 * a ServerPackCreator-style zip is stripped when every file lives under the
 * same root and that root ships a recognizable start script. Shared by the
 * extractor and the update preview so both agree on the same paths.
 */
export function createServerPackPathResolver(fileNames: string[]) {
  const files = fileNames.filter(name => !name.endsWith('/'))
  const first = files[0]?.split('/')[0] ?? ''
  const prefix = `${first}/`
  const hasWrapper = files.every(name => name.startsWith(prefix)) &&
    files.some(name => /^[^/]+\/(?:start|run|forge|neoforge|fabric|server|minecraft_server)[^/]*\.(?:jar|sh|bat)$/i.test(name))
  return (fileName: string) => (hasWrapper ? fileName.slice(prefix.length) : fileName)
}

/**
 * List the files a CurseForge server zip would extract, with the SHA-1 each
 * entry carries, for the update window's diff preview. Reserved instance
 * files are skipped: the extractor rejects them outright.
 */
export async function listCurseforgeServerPackFiles(archive: string): Promise<InstanceFile[]> {
  const zip = await open(archive)
  try {
    const entries = await readBoundedBackupEntries(zip)
    validateBackupEntries(entries)
    const resolvePath = createServerPackPathResolver(entries.map(entry => entry.fileName))
    const reserved = new Set(['instance.json', 'instance-lock.json', 'modpack-metadata.json'])
    const files: InstanceFile[] = []
    for (const entry of entries) {
      if (entry.fileName.endsWith('/')) continue
      const path = resolvePath(entry.fileName)
      if (reserved.has(path.toLowerCase())) continue
      files.push({ path, hashes: { sha1: await hashEntryStream(await openEntryReadStream(zip, entry)) } })
    }
    return files
  } finally {
    await zip.close()
  }
}

/**
 * List the files a Modrinth `.mrpack` would write for a server instance:
 * the merged overrides (hashed from the archive) plus the server-supported
 * manifest files (hashes taken from the manifest, verified at download).
 */
export async function listModrinthServerPackFiles(archive: string): Promise<InstanceFile[]> {
  const zip = await open(archive)
  try {
    const entries = await readBoundedBackupEntries(zip)
    validateBackupEntries(entries)
    const index = entries.find(entry => entry.fileName === 'modrinth.index.json')
    if (!index) throw new Error('The archive is not a Modrinth modpack')
    const manifest = parseManifestJson<ModrinthModpackManifest>(await readEntry(zip, index))
    const selected = new Map<string, ZipEntry>()
    for (const prefix of ['overrides/', 'server-overrides/']) {
      for (const entry of entries) {
        if (entry.fileName.endsWith('/') || !entry.fileName.startsWith(prefix)) continue
        selected.set(entry.fileName.slice(prefix.length), entry)
      }
    }
    const files: InstanceFile[] = []
    for (const [path, entry] of selected) {
      files.push({ path, hashes: { sha1: await hashEntryStream(await openEntryReadStream(zip, entry)) } })
    }
    for (const file of manifest.files.filter(file => file.env?.server !== 'unsupported')) {
      if (file.hashes?.sha1) files.push({ path: file.path, hashes: { sha1: file.hashes.sha1.toLowerCase() } })
    }
    return files
  } finally {
    await zip.close()
  }
}

/** Dispatch the listing by pack format for {@link ModpackService.previewServerPackUpdate}. */
export async function listServerPackFiles(archive: string, options?: { modrinth?: boolean }): Promise<InstanceFile[]> {
  return options?.modrinth ? listModrinthServerPackFiles(archive) : listCurseforgeServerPackFiles(archive)
}