import { CurseforgeV1Client, getCurseforgeFileDownloadUrls } from '@xmcl/curseforge'
import type { InstanceFile, PartialRuntimeVersions, RuntimeVersions } from '@xmcl/instance'
import { ModrinthV2Client } from '@xmcl/modrinth'
import type { SharedProfileModEntry, SharedProfilePayload } from '@xmcl/runtime-api'
import { posix } from 'path'

const MODRINTH_ID_RE = /^[0-9A-Za-z]{8}$/
const CHUNK_SIZE = 128

export interface ExtractSharedProfileModsResult {
  mods: SharedProfileModEntry[]
  skippedMods: string[]
}

/**
 * Filter an instance's manifest files down to enabled mods that can be downloaded
 * from Modrinth or CurseForge. Configs, resourcepacks, disabled mods, and
 * unrecognized local-only jars are excluded (local-only mods are reported in `skippedMods`).
 */
export function extractSharedProfileMods(files: readonly InstanceFile[]): ExtractSharedProfileModsResult {
  const mods: SharedProfileModEntry[] = []
  const skippedMods: string[] = []
  const seen = new Set<string>()

  for (const file of files) {
    const normalizedPath = file.path.replace(/\\/g, '/')
    if (!normalizedPath.startsWith('mods/')) continue
    // Ignore subdirectories inside mods/ (e.g. mods/.connector, mods/memory_repo) and disabled mods
    const fileName = normalizedPath.slice('mods/'.length)
    if (!fileName || fileName.includes('/')) continue
    if (fileName.endsWith('.disabled') || fileName.endsWith('.txt') || fileName.endsWith('.json')) continue

    const modrinth = file.modrinth
    if (
      modrinth &&
      typeof modrinth.projectId === 'string' &&
      typeof modrinth.versionId === 'string' &&
      MODRINTH_ID_RE.test(modrinth.projectId) &&
      MODRINTH_ID_RE.test(modrinth.versionId)
    ) {
      const key = `mr:${modrinth.projectId}:${modrinth.versionId}`
      if (!seen.has(key)) {
        seen.add(key)
        mods.push({
          modrinth: {
            projectId: modrinth.projectId,
            versionId: modrinth.versionId,
          },
        })
      }
      continue
    }

    const curseforge = file.curseforge
    if (
      curseforge &&
      Number.isInteger(curseforge.projectId) &&
      curseforge.projectId > 0 &&
      Number.isInteger(curseforge.fileId) &&
      curseforge.fileId > 0
    ) {
      const key = `cf:${curseforge.projectId}:${curseforge.fileId}`
      if (!seen.has(key)) {
        seen.add(key)
        mods.push({
          curseforge: {
            projectId: curseforge.projectId,
            fileId: curseforge.fileId,
          },
        })
      }
      continue
    }

    skippedMods.push(fileName)
  }

  return { mods, skippedMods }
}

export function sanitizeRuntimeForSharedProfile(runtime: RuntimeVersions): PartialRuntimeVersions {
  const out: PartialRuntimeVersions = {
    minecraft: runtime.minecraft?.trim() || '',
  }
  if (runtime.forge?.trim()) out.forge = runtime.forge.trim()
  if (runtime.neoForged?.trim()) out.neoForged = runtime.neoForged.trim()
  if (runtime.fabricLoader?.trim()) out.fabricLoader = runtime.fabricLoader.trim()
  if (runtime.quiltLoader?.trim()) out.quiltLoader = runtime.quiltLoader.trim()
  if (runtime.optifine?.trim()) out.optifine = runtime.optifine.trim()
  if (runtime.labyMod?.trim()) out.labyMod = runtime.labyMod.trim()
  return out
}

function sanitizeModFileName(raw: string): string | undefined {
  const cleaned = posix.basename(raw.replace(/\\/g, '/')).trim()
  if (!cleaned || cleaned === '.' || cleaned === '..' || cleaned.includes('/') || cleaned.includes('\0')) {
    return undefined
  }
  return cleaned
}

export function parseSharedProfilePayload(raw: unknown, fallbackUrl?: string): SharedProfilePayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid shared profile response')
  }
  const obj = raw as Record<string, unknown>
  const id = typeof obj.id === 'string' ? obj.id.trim() : ''
  const name = typeof obj.name === 'string' ? obj.name.trim() : ''
  const revision = typeof obj.revision === 'number' && Number.isInteger(obj.revision) && obj.revision >= 1
    ? obj.revision
    : 0
  const url = typeof obj.url === 'string' && obj.url.trim() ? obj.url.trim() : (fallbackUrl || '')
  const runtimeRaw = obj.runtime
  if (!id || !name || !revision || !runtimeRaw || typeof runtimeRaw !== 'object' || Array.isArray(runtimeRaw)) {
    throw new Error('Invalid shared profile payload')
  }
  const rtObj = runtimeRaw as Record<string, unknown>
  const minecraft = typeof rtObj.minecraft === 'string' ? rtObj.minecraft.trim() : ''
  if (!minecraft) {
    throw new Error('Shared profile is missing Minecraft version')
  }
  const runtime: PartialRuntimeVersions = { minecraft }
  for (const key of ['forge', 'neoForged', 'fabricLoader', 'quiltLoader', 'optifine', 'labyMod'] as const) {
    const value = rtObj[key]
    if (typeof value === 'string' && value.trim()) {
      runtime[key] = value.trim()
    }
  }
  if (!Array.isArray(obj.mods)) {
    throw new Error('Shared profile is missing mods list')
  }
  const mods: SharedProfileModEntry[] = []
  for (const item of obj.mods) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const entry = item as Record<string, unknown>
    if (entry.modrinth && typeof entry.modrinth === 'object') {
      const mr = entry.modrinth as Record<string, unknown>
      if (typeof mr.projectId === 'string' && typeof mr.versionId === 'string') {
        mods.push({ modrinth: { projectId: mr.projectId, versionId: mr.versionId } })
      }
    } else if (entry.curseforge && typeof entry.curseforge === 'object') {
      const cf = entry.curseforge as Record<string, unknown>
      if (
        typeof cf.projectId === 'number' &&
        Number.isInteger(cf.projectId) &&
        cf.projectId > 0 &&
        typeof cf.fileId === 'number' &&
        Number.isInteger(cf.fileId) &&
        cf.fileId > 0
      ) {
        mods.push({ curseforge: { projectId: cf.projectId, fileId: cf.fileId } })
      }
    }
  }
  return {
    id,
    url,
    name,
    revision,
    runtime,
    mods,
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : '',
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '',
  }
}

/**
 * Resolve plain platform mod references from a shared profile into complete
 * `InstanceFile[]` entries with sanitized `mods/<filename>` paths, hashes,
 * sizes, and download URLs.
 */
export async function resolveSharedProfileMods(
  mods: readonly SharedProfileModEntry[],
  curseforgeClient: Pick<CurseforgeV1Client, 'getFiles'>,
  modrinthClient: Pick<ModrinthV2Client, 'getProjectVersionsById'>,
  signal?: AbortSignal,
): Promise<{ files: InstanceFile[]; unresolvedCount: number }> {
  const modrinthEntries: Array<{ projectId: string; versionId: string }> = []
  const curseforgeEntries: Array<{ projectId: number; fileId: number }> = []

  for (const entry of mods) {
    if ('modrinth' in entry) {
      if (MODRINTH_ID_RE.test(entry.modrinth.versionId)) {
        modrinthEntries.push(entry.modrinth)
      }
    } else if ('curseforge' in entry) {
      if (Number.isInteger(entry.curseforge.fileId) && entry.curseforge.fileId > 0) {
        curseforgeEntries.push(entry.curseforge)
      }
    }
  }

  const files: InstanceFile[] = []
  const usedPaths = new Set<string>()
  let resolvedCount = 0

  const resolveModrinth = async () => {
    for (let i = 0; i < modrinthEntries.length; i += CHUNK_SIZE) {
      const chunk = modrinthEntries.slice(i, i + CHUNK_SIZE)
      const versions = await modrinthClient
        .getProjectVersionsById(
          chunk.map((item) => item.versionId),
          signal,
        )
        .catch(() => [])
      const byId = new Map(versions.map((v) => [v.id, v]))
      for (const item of chunk) {
        const version = byId.get(item.versionId)
        if (!version || !version.files?.length) continue
        const primary = version.files.find((f) => f.primary) ?? version.files[0]
        const fileName = sanitizeModFileName(primary.filename)
        if (!fileName || !primary.hashes?.sha1 || !primary.url) continue
        const path = `mods/${fileName}`
        if (usedPaths.has(path)) {
          resolvedCount += 1
          continue
        }
        usedPaths.add(path)
        const hashes: Record<string, string> = { sha1: primary.hashes.sha1 }
        if (primary.hashes.sha512) {
          hashes.sha512 = primary.hashes.sha512
        }
        files.push({
          path,
          hashes,
          size: primary.size,
          downloads: [primary.url],
          modrinth: {
            projectId: version.project_id || item.projectId,
            versionId: version.id,
          },
        })
        resolvedCount += 1
      }
    }
  }

  const resolveCurseforge = async () => {
    for (let i = 0; i < curseforgeEntries.length; i += CHUNK_SIZE) {
      const chunk = curseforgeEntries.slice(i, i + CHUNK_SIZE)
      const cfFiles = await curseforgeClient
        .getFiles(
          chunk.map((item) => item.fileId),
          signal,
        )
        .catch(() => [])
      const byId = new Map(cfFiles.map((f) => [f.id, f]))
      for (const item of chunk) {
        const cfFile = byId.get(item.fileId)
        if (!cfFile) continue
        const fileName = sanitizeModFileName(cfFile.fileName)
        if (!fileName) continue
        const sha1 = cfFile.hashes?.find((h) => h.algo === 1)?.value
        const md5 = cfFile.hashes?.find((h) => h.algo === 2)?.value
        const hashes: Record<string, string> = {}
        if (sha1) hashes.sha1 = sha1
        if (md5) hashes.md5 = md5
        if (!hashes.sha1 && !hashes.md5) continue
        const downloads = getCurseforgeFileDownloadUrls(cfFile.id, cfFile.fileName, cfFile.downloadUrl)
        if (downloads.length === 0) continue
        const path = `mods/${fileName}`
        if (usedPaths.has(path)) {
          resolvedCount += 1
          continue
        }
        usedPaths.add(path)
        files.push({
          path,
          hashes,
          size: cfFile.fileLength,
          downloads,
          curseforge: {
            projectId: cfFile.modId || item.projectId,
            fileId: cfFile.id,
          },
        })
        resolvedCount += 1
      }
    }
  }

  await Promise.all([resolveModrinth(), resolveCurseforge()])

  const totalRequested = modrinthEntries.length + curseforgeEntries.length
  return {
    files,
    unresolvedCount: Math.max(0, totalRequested - resolvedCount),
  }
}
