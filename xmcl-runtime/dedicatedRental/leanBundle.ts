import type { InstanceFile, RuntimeVersions } from '@xmcl/instance'
import type {
  DedicatedRentalLoaderKind,
  DedicatedRentalRemoteModRef,
} from '@xmcl/runtime-api'
import { createHash } from 'crypto'
import { readFile } from 'fs/promises'
import { join } from 'path'
import { deflateRawSync } from 'zlib'

const ALLOWED_SERVER_DIRS = [
  'mods/',
  'config/',
  'defaultconfigs/',
  'kubejs/',
  'scripts/',
  'datapacks/',
  'global_packs/',
  'openloader/',
  'paxi/',
] as const

const ALLOWED_ROOT_FILES = new Set([
  'server.properties',
  'server-icon.png',
])

export interface LeanBundlePlan {
  loaderKind: DedicatedRentalLoaderKind
  loaderVersion?: string
  minecraftVersion: string
  remoteMods: DedicatedRentalRemoteModRef[]
  bundledMods: InstanceFile[]
  bundledConfigs: InstanceFile[]
}

export function resolveInstanceLoaderSpec(runtime: Partial<RuntimeVersions>): {
  minecraftVersion: string
  loaderKind: DedicatedRentalLoaderKind
  loaderVersion?: string
} {
  const minecraftVersion = runtime.minecraft?.trim()
  if (!minecraftVersion) {
    throw new Error('instance_missing_minecraft_version')
  }
  if (runtime.neoForged) {
    return {
      minecraftVersion,
      loaderKind: 'neoforge',
      loaderVersion: runtime.neoForged.trim(),
    }
  }
  if (runtime.fabricLoader) {
    return {
      minecraftVersion,
      loaderKind: 'fabric',
      loaderVersion: runtime.fabricLoader.trim(),
    }
  }
  if (runtime.forge) {
    return {
      minecraftVersion,
      loaderKind: 'forge',
      loaderVersion: runtime.forge.trim(),
    }
  }
  return {
    minecraftVersion,
    loaderKind: 'vanilla',
  }
}

function isAllowedServerPath(relPath: string): boolean {
  const normalized = relPath.replaceAll('\\', '/').replace(/^\.\//, '')
  if (
    !normalized ||
    normalized.startsWith('/') ||
    normalized.split('/').some((p) => !p || p === '.' || p === '..')
  ) {
    return false
  }
  if (ALLOWED_ROOT_FILES.has(normalized)) return true
  return ALLOWED_SERVER_DIRS.some((prefix) => normalized.startsWith(prefix))
}

function hasDirectOfficialDownload(file: InstanceFile): boolean {
  if (!file.downloads || file.downloads.length === 0) return false
  return file.downloads.some((u) => {
    try {
      const parsed = new URL(u)
      return (
        parsed.protocol === 'https:' &&
        (parsed.hostname === 'cdn.modrinth.com' ||
          parsed.hostname.endsWith('.cdn.modrinth.com') ||
          parsed.hostname === 'edge.forgecdn.net' ||
          parsed.hostname === 'mediafilez.forgecdn.net' ||
          parsed.hostname.endsWith('.forgecdn.net'))
      )
    } catch {
      return false
    }
  })
}

/**
 * Classifies an instance's files into:
 * - `remoteMods`: official Modrinth / CurseForge mods with verified direct CDN URLs
 *   (omitted from the uploaded ZIP; the cloud VM downloads them concurrently at boot)
 * - `bundledMods`: local/custom mods or CurseForge distribution-disabled mods that must
 *   be included in the lean ZIP
 * - `bundledConfigs`: server-relevant configs/scripts/datapacks packed into the lean ZIP
 */
export function planLeanServerBundle(
  runtime: Partial<RuntimeVersions>,
  files: readonly InstanceFile[],
): LeanBundlePlan {
  const loader = resolveInstanceLoaderSpec(runtime)
  const remoteMods: DedicatedRentalRemoteModRef[] = []
  const bundledMods: InstanceFile[] = []
  const bundledConfigs: InstanceFile[] = []

  for (const file of files) {
    const rel = file.path.replaceAll('\\', '/').replace(/^\.\//, '')
    if (!isAllowedServerPath(rel)) continue

    if (rel.startsWith('mods/') && rel.toLowerCase().endsWith('.jar')) {
      const canDownloadRemotely = hasDirectOfficialDownload(file)
      if (canDownloadRemotely && file.modrinth?.projectId && file.modrinth?.versionId) {
        remoteMods.push({
          provider: 'modrinth',
          projectId: file.modrinth.projectId,
          fileId: file.modrinth.versionId,
          path: rel,
          ...(file.hashes.sha256 ? { sha256: file.hashes.sha256 } : {}),
        })
        continue
      }
      if (canDownloadRemotely && file.curseforge?.projectId && file.curseforge?.fileId) {
        remoteMods.push({
          provider: 'curseforge',
          projectId: String(file.curseforge.projectId),
          fileId: String(file.curseforge.fileId),
          path: rel,
          ...(file.hashes.sha256 ? { sha256: file.hashes.sha256 } : {}),
        })
        continue
      }
      bundledMods.push(file)
      continue
    }

    bundledConfigs.push(file)
  }

  return {
    ...loader,
    remoteMods,
    bundledMods,
    bundledConfigs,
  }
}

export interface BuiltLeanBundle {
  zipBytes: Buffer
  sha256: string
  sizeBytes: number
  entryCount: number
}

/**
 * Builds a deterministic ZIP archive containing `instance/<relPath>` entries
 * for all bundled fallback mods and server config/script files.
 */
export async function buildLeanServerBundleZip(
  instancePath: string,
  plan: LeanBundlePlan,
): Promise<BuiltLeanBundle> {
  const filesToPack = [...plan.bundledConfigs, ...plan.bundledMods].sort((a, b) =>
    a.path.localeCompare(b.path),
  )

  const entries: Array<{ name: string; data: Buffer }> = []
  for (const file of filesToPack) {
    const rel = file.path.replaceAll('\\', '/').replace(/^\.\//, '')
    const raw = await readFile(join(instancePath, rel))
    entries.push({ name: `instance/${rel}`, data: raw })
  }

  const zipBytes = createSimpleZip(entries)
  const sha256 = createHash('sha256').update(zipBytes).digest('hex')
  return {
    zipBytes,
    sha256,
    sizeBytes: zipBytes.byteLength,
    entryCount: entries.length,
  }
}

// Standard CRC-32 table (IEEE 802.3)
const crcTable = new Uint32Array(256)
for (let i = 0; i < 256; i += 1) {
  let c = i
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  crcTable[i] = c >>> 0
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function createSimpleZip(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8')
    const raw = entry.data
    const compressed = deflateRawSync(raw)
    const useDeflate = compressed.length < raw.length
    const method = useDeflate ? 8 : 0
    const payload = useDeflate ? compressed : raw
    const crc = crc32(raw)

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4) // version needed
    localHeader.writeUInt16LE(0x0800, 6) // UTF-8
    localHeader.writeUInt16LE(method, 8)
    localHeader.writeUInt16LE(0, 10)
    localHeader.writeUInt16LE(0, 12)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(payload.length, 18)
    localHeader.writeUInt32LE(raw.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)

    localParts.push(localHeader, nameBuf, payload)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0x0800, 8)
    centralHeader.writeUInt16LE(method, 10)
    centralHeader.writeUInt16LE(0, 12)
    centralHeader.writeUInt16LE(0, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(payload.length, 20)
    centralHeader.writeUInt32LE(raw.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt16LE(0, 34)
    centralHeader.writeUInt16LE(0, 36)
    centralHeader.writeUInt32LE(0, 38)
    centralHeader.writeUInt32LE(offset, 42)

    centralParts.push(centralHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + payload.length
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralSize, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, ...centralParts, eocd])
}
