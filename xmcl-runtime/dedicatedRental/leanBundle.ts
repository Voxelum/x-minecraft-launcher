import type { InstanceFile, RuntimeVersions } from '@xmcl/instance'
import type {
  DedicatedRentalLoaderKind,
  DedicatedRentalRemoteModRef,
} from '@xmcl/runtime-api'
import { createHash } from 'crypto'
import { readFile } from 'fs/promises'
import { basename, join } from 'path'
import { deflateRawSync, inflateRawSync } from 'zlib'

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

/**
 * Strictly client-only render/UI/HUD mods that must never be deployed to a
 * headless dedicated server (would crash or waste memory/startup time).
 * Intentionally conservative: mods with optional server sync (e.g. appleskin,
 * jei, rei, emi) are NOT listed here.
 */
export const KNOWN_CLIENT_ONLY_MOD_IDS: ReadonlySet<string> = new Set([
  'sodium',
  'iris',
  'oculus',
  'rubidium',
  'embeddium',
  'optifine',
  'optifabric',
  'modmenu',
  'zoomify',
  'lambdynamiclights',
  'entityculling',
  'immediatelyfast',
  'continuity',
  'indium',
  'reeses-sodium-options',
  'reeses_sodium_options',
  'sodium-extra',
  'sodium_extra',
  'ferritecore-client',
  'dynamicfps',
  'dynamic-fps',
  'dynamic_fps',
  'capes',
  'betterf3',
  'sound-physics-remastered',
  'presencefootsteps',
  'ambientsounds',
  'visuality',
  'falling-leaves',
  'fallingleaves',
  'blur',
  'xaerominimap',
  'xaeroworldmap',
  'journeymap-client',
  'replaymod',
  'flashback',
  'freecam',
  'litematica',
  'minihud',
  'tweakeroo',
  'itemscroller',
  'malilib',
  'legendarytooltips',
  'eatinganimationid',
  'firstperson',
  'notenoughanimations',
  '3dskinlayers',
  'skinlayers3d',
  'shulkerboxtooltip-client',
  'chat_heads',
  'chatheads',
])

export interface LeanBundlePlan {
  loaderKind: DedicatedRentalLoaderKind
  loaderVersion?: string
  minecraftVersion: string
  remoteMods: DedicatedRentalRemoteModRef[]
  bundledMods: InstanceFile[]
  bundledConfigs: InstanceFile[]
  skippedClientOnlyMods: string[]
}

export interface LeanBundlePlanOptions {
  /**
   * Optional set of Modrinth project IDs known to have `server_side === 'unsupported'`.
   */
  clientOnlyModrinthProjectIds?: ReadonlySet<string>
  /**
   * Optional map of normalized relative mod path (e.g. `mods/foo.jar`) to
   * detected client-only flag (e.g. from fabric.mod.json / quilt.mod.json).
   */
  clientOnlyModPaths?: ReadonlySet<string>
  /**
   * Optional explicit allowlist of server mod paths selected by the user during
   * local server configuration (`instance.serverConfig.mods`). Accepts either
   * full paths, relative `mods/...` paths, or basenames. When non-empty, only
   * matching mod JARs are included.
   */
  selectedModPaths?: readonly string[]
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
  if (runtime.quiltLoader) {
    return {
      minecraftVersion,
      loaderKind: 'quilt',
      loaderVersion: runtime.quiltLoader.trim(),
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

/**
 * Extracts a specific small text entry (e.g. `fabric.mod.json` or `quilt.mod.json`)
 * from a ZIP/JAR buffer without external dependencies.
 */
export function readZipTextEntry(zipBuf: Buffer, targetName: string): string | undefined {
  // Locate End of Central Directory (EOCD) signature 0x06054b50 from the end
  let eocdOffset = -1
  const minOffset = Math.max(0, zipBuf.length - 65557)
  for (let i = zipBuf.length - 22; i >= minOffset; i -= 1) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset < 0) return undefined

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10)
  let cdOffset = zipBuf.readUInt32LE(eocdOffset + 16)

  for (let i = 0; i < totalEntries && cdOffset + 46 <= zipBuf.length; i += 1) {
    if (zipBuf.readUInt32LE(cdOffset) !== 0x02014b50) break
    const method = zipBuf.readUInt16LE(cdOffset + 10)
    const compressedSize = zipBuf.readUInt32LE(cdOffset + 20)
    const nameLen = zipBuf.readUInt16LE(cdOffset + 28)
    const extraLen = zipBuf.readUInt16LE(cdOffset + 30)
    const commentLen = zipBuf.readUInt16LE(cdOffset + 32)
    const localHeaderOffset = zipBuf.readUInt32LE(cdOffset + 42)
    const name = zipBuf.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8')

    if (name === targetName) {
      if (localHeaderOffset + 30 > zipBuf.length) return undefined
      if (zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50) return undefined
      const localNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26)
      const localExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28)
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
      const dataEnd = dataStart + compressedSize
      if (dataEnd > zipBuf.length) return undefined
      const payload = zipBuf.subarray(dataStart, dataEnd)
      if (method === 0) {
        return payload.toString('utf8')
      }
      if (method === 8) {
        try {
          return inflateRawSync(payload).toString('utf8')
        } catch {
          return undefined
        }
      }
      return undefined
    }

    cdOffset += 46 + nameLen + extraLen + commentLen
  }
  return undefined
}

/**
 * Lists entry filenames in a ZIP/JAR central directory without decompressing entries.
 */
export function listZipEntryNames(zipBuf: Buffer, maxEntries = 20_000): string[] {
  let eocdOffset = -1
  const minOffset = Math.max(0, zipBuf.length - 65557)
  for (let i = zipBuf.length - 22; i >= minOffset; i -= 1) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset < 0) return []

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10)
  let cdOffset = zipBuf.readUInt32LE(eocdOffset + 16)
  const names: string[] = []

  for (let i = 0; i < totalEntries && names.length < maxEntries && cdOffset + 46 <= zipBuf.length; i += 1) {
    if (zipBuf.readUInt32LE(cdOffset) !== 0x02014b50) break
    const nameLen = zipBuf.readUInt16LE(cdOffset + 28)
    const extraLen = zipBuf.readUInt16LE(cdOffset + 30)
    const commentLen = zipBuf.readUInt16LE(cdOffset + 32)
    if (cdOffset + 46 + nameLen > zipBuf.length) break
    names.push(zipBuf.subarray(cdOffset + 46, cdOffset + 46 + nameLen).toString('utf8'))
    cdOffset += 46 + nameLen + extraLen + commentLen
  }
  return names
}

/**
 * Inspects a local `.jar` file for explicit client-only metadata in
 * `fabric.mod.json` (`"environment": "client"`) or `quilt.mod.json`
 * (`"quilt_loader": { "metadata": ... }` / `"minecraft": { "environment": "client" }`),
 * or a known strictly client-only mod ID.
 */
export async function isLocalModJarClientOnly(jarPath: string): Promise<boolean> {
  try {
    const buf = await readFile(jarPath)
    const fabricRaw = readZipTextEntry(buf, 'fabric.mod.json')
    if (fabricRaw) {
      try {
        const meta = JSON.parse(fabricRaw) as { id?: string; environment?: string }
        if (meta.environment === 'client') return true
        if (typeof meta.id === 'string' && KNOWN_CLIENT_ONLY_MOD_IDS.has(meta.id.toLowerCase())) {
          return true
        }
      } catch {
        // ignore malformed json
      }
    }
    const quiltRaw = readZipTextEntry(buf, 'quilt.mod.json')
    if (quiltRaw) {
      try {
        const meta = JSON.parse(quiltRaw) as {
          quilt_loader?: { id?: string }
          minecraft?: { environment?: string }
          environment?: string
        }
        if (meta.minecraft?.environment === 'client' || meta.environment === 'client') {
          return true
        }
        const id = meta.quilt_loader?.id
        if (typeof id === 'string' && KNOWN_CLIENT_ONLY_MOD_IDS.has(id.toLowerCase())) {
          return true
        }
      } catch {
        // ignore malformed json
      }
    }
    return false
  } catch {
    return false
  }
}

function matchesKnownClientOnlyFilename(relPath: string): boolean {
  const file = basename(relPath).toLowerCase().replace(/\.jar$/, '')
  for (const modId of KNOWN_CLIENT_ONLY_MOD_IDS) {
    if (
      file === modId ||
      file.startsWith(`${modId}-`) ||
      file.startsWith(`${modId}_`) ||
      file.startsWith(`${modId}+`)
    ) {
      return true
    }
  }
  return false
}

/**
 * Scans local mod JARs in `instancePath` to detect client-only mods via
 * `fabric.mod.json` / `quilt.mod.json`. Returns a Set of normalized relative paths.
 */
export async function detectClientOnlyModPaths(
  instancePath: string,
  files: readonly InstanceFile[],
): Promise<Set<string>> {
  const result = new Set<string>()
  const modPaths: string[] = []
  for (const file of files) {
    const rel = file.path.replaceAll('\\', '/').replace(/^\.\//, '')
    if (rel.startsWith('mods/') && rel.toLowerCase().endsWith('.jar')) {
      modPaths.push(rel)
    }
  }
  await Promise.all(
    modPaths.map(async (rel) => {
      if (await isLocalModJarClientOnly(join(instancePath, rel))) {
        result.add(rel)
      }
    }),
  )
  return result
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
 * - `skippedClientOnlyMods`: client-only mods excluded from deployment
 */
export function planLeanServerBundle(
  runtime: Partial<RuntimeVersions>,
  files: readonly InstanceFile[],
  options?: LeanBundlePlanOptions,
): LeanBundlePlan {
  const loader = resolveInstanceLoaderSpec(runtime)
  const remoteMods: DedicatedRentalRemoteModRef[] = []
  const bundledMods: InstanceFile[] = []
  const bundledConfigs: InstanceFile[] = []
  const skippedClientOnlyMods: string[] = []

  const explicitModNames = options?.selectedModPaths?.length
    ? new Set(
      options.selectedModPaths.map((p) =>
        basename(p.replaceAll('\\', '/')).toLowerCase(),
      ),
    )
    : undefined

  for (const file of files) {
    const rel = file.path.replaceAll('\\', '/').replace(/^\.\//, '')
    if (!isAllowedServerPath(rel)) continue

    if (rel.startsWith('mods/') && rel.toLowerCase().endsWith('.jar')) {
      if (explicitModNames) {
        const modFileName = basename(rel).toLowerCase()
        if (!explicitModNames.has(modFileName)) {
          continue
        }
      } else {
        const isClientOnly =
          options?.clientOnlyModPaths?.has(rel) ||
          (file.modrinth?.projectId &&
            options?.clientOnlyModrinthProjectIds?.has(file.modrinth.projectId)) ||
          matchesKnownClientOnlyFilename(rel)

        if (isClientOnly) {
          skippedClientOnlyMods.push(basename(rel))
          continue
        }
      }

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
    skippedClientOnlyMods,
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

export function createSimpleZip(entries: Array<{ name: string; data: Buffer }>): Buffer {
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
