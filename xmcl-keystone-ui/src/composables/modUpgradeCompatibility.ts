import { basename } from '@/util/basename'
import { clientCurseforgeV1, clientModrinthV2 } from '@/util/clients'
import { getCurseforgeModLoaderTypeFromRuntime } from '@/util/curseforge'
import { getModrinthModLoaders } from '@/util/modrinth'
import { FileModLoaderType } from '@xmcl/curseforge'
import type { RuntimeVersions } from '@xmcl/instance'
import type { ProjectVersion } from '@xmcl/modrinth'
import { isModFileLocked, type ModLockIdentitySource } from '@xmcl/runtime-api'

export type CompatibilityStatus = 'compatible' | 'upgradable' | 'incompatible' | 'unknown'
export type CompatibilityContentType = 'mods' | 'resourcepacks' | 'shaderpacks'
export type CompatibilityPolicy = 'modrinth' | 'curseforge' | 'curseforgeOnly' | 'modrinthOnly'

export interface CompatibilityFileInput {
  path: string
  fileName?: string
  name?: string
  hash?: string
  enabled?: boolean
  version?: string
  modrinth?: {
    projectId: string
    versionId?: string
  }
  curseforge?: {
    projectId: number
    fileId?: number
  }
}

export interface CompatibilityCheckItem {
  id: string
  name: string
  fileName: string
  path: string
  enabled: boolean
  status: CompatibilityStatus
  provider?: 'modrinth' | 'curseforge'
  currentVersion?: string
  targetVersion?: string
}

export interface CompatibilityProgress {
  checked: number
  total: number
}

export interface CompatibilityCheckDeps {
  modrinth?: Pick<typeof clientModrinthV2, 'getLatestVersionsFromHashes' | 'getProjectVersions'>
  curseforge?: Pick<typeof clientCurseforgeV1, 'getModFiles'>
}

export interface CompatibilityCheckOptions {
  files: readonly CompatibilityFileInput[]
  targetRuntime: RuntimeVersions
  contentType: CompatibilityContentType
  policy: CompatibilityPolicy
  releaseOnly: boolean
  includeDisabled?: boolean
  signal?: AbortSignal
  onProgress?: (progress: CompatibilityProgress) => void
  deps?: CompatibilityCheckDeps
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError')
  }
}

/**
 * Pure helper to compute enabled mod file paths that have no upgrade plan
 * and are NOT version-locked (used when switching MC versions).
 */
export function selectModsWithoutUpgrade(
  mods: ReadonlyArray<ModLockIdentitySource & { enabled: boolean }>,
  plannedPaths: ReadonlySet<string>,
  lockedKeys: ReadonlySet<string>,
): string[] {
  return mods
    .filter(m => m.enabled && !plannedPaths.has(m.path) && !isModFileLocked(m, lockedKeys))
    .map(m => m.path)
}

export async function checkCompatibilityForRuntime(
  options: CompatibilityCheckOptions,
): Promise<CompatibilityCheckItem[]> {
  const {
    files,
    targetRuntime,
    contentType,
    policy,
    releaseOnly,
    includeDisabled = false,
    signal,
    onProgress,
    deps,
  } = options

  const modrinthClient = deps?.modrinth ?? clientModrinthV2
  const curseforgeClient = deps?.curseforge ?? clientCurseforgeV1

  const filtered = includeDisabled
    ? [...files]
    : files.filter(f => f.enabled !== false && !f.path.endsWith('.disabled'))

  const total = filtered.length
  let checked = 0
  const emitProgress = () => {
    onProgress?.({ checked, total })
  }
  emitProgress()

  if (total === 0) {
    return []
  }

  const results = new Map<string, CompatibilityCheckItem>()
  const makeBase = (f: CompatibilityFileInput): Omit<CompatibilityCheckItem, 'status'> => {
    const fileName = f.fileName || basename(f.path)
    return {
      id: f.modrinth?.projectId ?? (f.curseforge ? String(f.curseforge.projectId) : f.path),
      name: f.name || fileName,
      fileName,
      path: f.path,
      enabled: f.enabled !== false && !f.path.endsWith('.disabled'),
      currentVersion: f.version,
    }
  }

  const pending = new Set<CompatibilityFileInput>()
  for (const f of filtered) {
    if (!f.modrinth?.projectId && !f.curseforge?.projectId) {
      results.set(f.path, {
        ...makeBase(f),
        status: 'unknown',
      })
      checked++
    } else {
      pending.add(f)
    }
  }
  emitProgress()

  const loaders = contentType === 'mods' ? getModrinthModLoaders(targetRuntime) : undefined
  const gameVersions = [targetRuntime.minecraft]
  const cfLoaderType = contentType === 'mods'
    ? getCurseforgeModLoaderTypeFromRuntime(targetRuntime)
    : FileModLoaderType.Any

  async function checkModrinth(targets: CompatibilityFileInput[]) {
    if (targets.length === 0) return
    throwIfAborted(signal)

    const withHash = targets.filter(t => !!t.hash)
    const updatesByHash: Record<string, ProjectVersion> = withHash.length > 0
      ? await modrinthClient.getLatestVersionsFromHashes(
          withHash.map(t => t.hash!),
          { algorithm: 'sha1', gameVersions, loaders },
          signal,
        ).catch(() => ({}))
      : {}

    const updatesByProjectId = new Map<string, ProjectVersion>()
    for (const v of Object.values(updatesByHash)) {
      updatesByProjectId.set(v.project_id, v)
    }

    const batch = 8
    for (let i = 0; i < targets.length; i += batch) {
      throwIfAborted(signal)
      await Promise.allSettled(targets.slice(i, i + batch).map(async (f) => {
        const projectId = f.modrinth!.projectId
        let candidate = updatesByProjectId.get(projectId)

        if (!candidate || (releaseOnly && candidate.version_type !== 'release')) {
          const versions = await modrinthClient.getProjectVersions(
            projectId,
            { loaders, gameVersions },
            signal,
          ).catch(() => [] as ProjectVersion[])
          candidate = releaseOnly
            ? versions.find(v => v.version_type === 'release')
            : versions[0]
        }

        if (candidate) {
          const isSame = !!f.modrinth?.versionId && candidate.id === f.modrinth.versionId
          results.set(f.path, {
            ...makeBase(f),
            status: isSame ? 'compatible' : 'upgradable',
            provider: 'modrinth',
            targetVersion: candidate.version_number,
          })
          pending.delete(f)
        }
        checked++
        emitProgress()
      }))
    }
  }

  async function checkCurseforge(targets: CompatibilityFileInput[]) {
    if (targets.length === 0) return
    const batch = 8
    for (let i = 0; i < targets.length; i += batch) {
      throwIfAborted(signal)
      await Promise.allSettled(targets.slice(i, i + batch).map(async (f) => {
        const resp = await curseforgeClient.getModFiles({
          modId: f.curseforge!.projectId,
          gameVersion: targetRuntime.minecraft,
          modLoaderType: cfLoaderType,
        }, signal).catch(() => ({ data: [] }))
        const candidates = releaseOnly
          ? resp.data.filter(item => item.releaseType === 1)
          : resp.data

        if (candidates.length > 0) {
          const best = candidates[0]
          const isSame = !!f.curseforge?.fileId && best.id === f.curseforge.fileId
          results.set(f.path, {
            ...makeBase(f),
            status: isSame ? 'compatible' : 'upgradable',
            provider: 'curseforge',
            targetVersion: best.displayName || best.fileName,
          })
          pending.delete(f)
        }
        checked++
        emitProgress()
      }))
    }
  }

  const pickTargets = (predicate: (f: CompatibilityFileInput) => boolean) => {
    const picked: CompatibilityFileInput[] = []
    for (const f of pending) {
      if (predicate(f)) picked.push(f)
    }
    return picked
  }

  if (policy === 'modrinth') {
    await checkModrinth(pickTargets(f => !!f.modrinth?.projectId))
    await checkCurseforge(pickTargets(f => !!f.curseforge?.projectId))
  } else if (policy === 'curseforge') {
    await checkCurseforge(pickTargets(f => !!f.curseforge?.projectId))
    await checkModrinth(pickTargets(f => !!f.modrinth?.projectId))
  } else if (policy === 'modrinthOnly') {
    await checkModrinth(pickTargets(f => !!f.modrinth?.projectId))
  } else if (policy === 'curseforgeOnly') {
    await checkCurseforge(pickTargets(f => !!f.curseforge?.projectId))
  }

  // Remaining pending items with platform metadata had no compatible release on enabled platforms
  for (const f of pending) {
    if (!results.has(f.path)) {
      results.set(f.path, {
        ...makeBase(f),
        status: 'incompatible',
      })
    }
  }
  checked = total
  emitProgress()

  return filtered.map(f => results.get(f.path)!)
}
