import {
  compareNeoForgeVersions,
  pickLatestForge,
  sortNeoForgeVersions,
  type PartialRuntimeVersions,
  type RuntimeVersions,
} from '@xmcl/instance'
import type { ForgeVersion, OptifineVersion, VersionMetadataService } from '@xmcl/runtime-api'

export type LoaderKey = 'forge' | 'neoForged' | 'fabricLoader' | 'quiltLoader' | 'optifine'

export interface LoaderUpgradeItem {
  key: LoaderKey
  name: string
  from: string
  to: string
}

export interface LoaderUpgradePlan {
  items: LoaderUpgradeItem[]
  runtime: PartialRuntimeVersions
}

export interface LoaderAvailabilityItem {
  key: LoaderKey
  name: string
  available: boolean
  latestVersion?: string
}

const LOADER_DISPLAY_NAMES: Record<LoaderKey, string> = {
  forge: 'Forge',
  neoForged: 'NeoForge',
  fabricLoader: 'Fabric Loader',
  quiltLoader: 'Quilt Loader',
  optifine: 'OptiFine',
}

export function hasModLoader(runtime: Pick<RuntimeVersions, 'forge' | 'neoForged' | 'fabricLoader' | 'quiltLoader' | 'optifine'>): boolean {
  return !!(runtime.forge || runtime.neoForged || runtime.fabricLoader || runtime.quiltLoader || runtime.optifine)
}

function compareDottedVersions(a: string, b: string): number {
  const split = (v: string) => {
    const [core, pre] = v.split('-', 2)
    return {
      nums: core.split('.').map(p => Number.parseInt(p, 10) || 0),
      pre: pre ?? '',
    }
  }
  const pa = split(a)
  const pb = split(b)
  const len = Math.max(pa.nums.length, pb.nums.length)
  for (let i = 0; i < len; i++) {
    const diff = (pa.nums[i] ?? 0) - (pb.nums[i] ?? 0)
    if (diff !== 0) return diff
  }
  if (!pa.pre && pb.pre) return 1
  if (pa.pre && !pb.pre) return -1
  return pa.pre.localeCompare(pb.pre)
}

export function pickTargetForgeVersion(versions: ForgeVersion[], releaseOnly: boolean): string | undefined {
  if (!versions.length) return undefined
  if (releaseOnly) {
    const recommended = versions.find(v => v.type === 'recommended')
    if (recommended) return recommended.version
  }
  return pickLatestForge(versions) || undefined
}

export function pickTargetNeoForgeVersion(versions: string[], releaseOnly: boolean): string | undefined {
  if (!versions.length) return undefined
  const sorted = sortNeoForgeVersions(versions)
  if (releaseOnly) {
    const stable = sorted.find(v => !v.includes('-'))
    if (stable) return stable
  }
  return sorted[0]
}

export function pickTargetFabricOrQuiltVersion(
  gameVersions: string[],
  loaderVersions: Array<{ version: string; stable?: boolean }>,
  minecraft: string,
  releaseOnly: boolean,
): string | undefined {
  if (!gameVersions.includes(minecraft) || !loaderVersions.length) return undefined
  if (releaseOnly) {
    const stable = loaderVersions.find(v => v.stable === true)
    if (stable) return stable.version
  }
  return loaderVersions[0]?.version
}

export function pickTargetOptifineVersion(versions: OptifineVersion[], minecraft: string): string | undefined {
  const filtered = versions.filter(v => {
    const mc = v.mcversion.endsWith('.0') ? v.mcversion.slice(0, -2) : v.mcversion
    return mc === minecraft
  })
  if (!filtered.length) return undefined
  filtered.sort((a, b) => {
    const typeCmp = a.type.localeCompare(b.type)
    if (typeCmp === 0) {
      return -a.patch.localeCompare(b.patch)
    }
    return -typeCmp
  })
  const best = filtered[0]
  return `${best.type}_${best.patch}`
}

function stripMinecraftPrefix(version: string, minecraft?: string): string {
  if (minecraft && version.startsWith(`${minecraft}-`)) {
    return version.slice(minecraft.length + 1)
  }
  return version
}

function isNewerLoaderVersion(key: LoaderKey, from: string, to: string, optifineSorted?: string[], minecraft?: string): boolean {
  if (!to || from === to) return false
  if (key === 'neoForged') {
    const normFrom = stripMinecraftPrefix(from, minecraft)
    const normTo = stripMinecraftPrefix(to, minecraft)
    if (normFrom === normTo) return false
    return compareNeoForgeVersions(normTo, normFrom) > 0
  }
  if (key === 'optifine') {
    if (optifineSorted) {
      const toIdx = optifineSorted.indexOf(to)
      const fromIdx = optifineSorted.indexOf(from)
      if (toIdx !== -1 && fromIdx !== -1) {
        return toIdx < fromIdx
      }
    }
    return to.localeCompare(from) > 0
  }
  return compareDottedVersions(to, from) > 0
}

export function mergeRuntimePatch(
  oldRuntime: RuntimeVersions,
  patch: PartialRuntimeVersions,
): RuntimeVersions {
  return {
    ...oldRuntime,
    ...patch,
    minecraft: patch.minecraft || oldRuntime.minecraft,
  }
}

export async function checkLoaderUpgrade(
  runtime: RuntimeVersions,
  customVersion: string | undefined,
  releaseOnly: boolean,
  metadataService: Pick<
    VersionMetadataService,
    'getForgeVersions' | 'getNeoForgedVersions' | 'getFabricVersions' | 'getQuiltVersions' | 'getOptifineVersions'
  >,
): Promise<LoaderUpgradePlan | undefined> {
  if (customVersion || !runtime.minecraft || !hasModLoader(runtime)) {
    return undefined
  }

  const minecraft = runtime.minecraft
  const items: LoaderUpgradeItem[] = []
  const patch: PartialRuntimeVersions = { minecraft }
  const tasks: Promise<void>[] = []

  if (runtime.forge) {
    tasks.push(
      metadataService.getForgeVersions(minecraft).then((versions) => {
        const target = pickTargetForgeVersion(versions, releaseOnly)
        if (target && isNewerLoaderVersion('forge', runtime.forge!, target)) {
          items.push({ key: 'forge', name: LOADER_DISPLAY_NAMES.forge, from: runtime.forge!, to: target })
          patch.forge = target
        }
      }).catch(() => undefined),
    )
  }

  if (runtime.neoForged) {
    tasks.push(
      metadataService.getNeoForgedVersions(minecraft).then((versions) => {
        const target = pickTargetNeoForgeVersion(versions, releaseOnly)
        if (target && isNewerLoaderVersion('neoForged', runtime.neoForged!, target, undefined, minecraft)) {
          items.push({ key: 'neoForged', name: LOADER_DISPLAY_NAMES.neoForged, from: runtime.neoForged!, to: target })
          patch.neoForged = target
        }
      }).catch(() => undefined),
    )
  }

  if (runtime.fabricLoader) {
    tasks.push(
      metadataService.getFabricVersions().then((data) => {
        const target = pickTargetFabricOrQuiltVersion(data.gameVersions, data.loaderVersions, minecraft, releaseOnly)
        if (target && isNewerLoaderVersion('fabricLoader', runtime.fabricLoader!, target)) {
          items.push({ key: 'fabricLoader', name: LOADER_DISPLAY_NAMES.fabricLoader, from: runtime.fabricLoader!, to: target })
          patch.fabricLoader = target
        }
      }).catch(() => undefined),
    )
  }

  if (runtime.quiltLoader) {
    tasks.push(
      metadataService.getQuiltVersions().then((data) => {
        const target = pickTargetFabricOrQuiltVersion(data.gameVersions, data.loaderVersions, minecraft, releaseOnly)
        if (target && isNewerLoaderVersion('quiltLoader', runtime.quiltLoader!, target)) {
          items.push({ key: 'quiltLoader', name: LOADER_DISPLAY_NAMES.quiltLoader, from: runtime.quiltLoader!, to: target })
          patch.quiltLoader = target
        }
      }).catch(() => undefined),
    )
  }

  if (runtime.optifine) {
    tasks.push(
      metadataService.getOptifineVersions().then((versions) => {
        const filtered = versions.filter(v => {
          const mc = v.mcversion.endsWith('.0') ? v.mcversion.slice(0, -2) : v.mcversion
          return mc === minecraft
        })
        filtered.sort((a, b) => {
          const typeCmp = a.type.localeCompare(b.type)
          if (typeCmp === 0) return -a.patch.localeCompare(b.patch)
          return -typeCmp
        })
        const sortedNames = filtered.map(v => `${v.type}_${v.patch}`)
        const target = sortedNames[0]
        if (target && isNewerLoaderVersion('optifine', runtime.optifine!, target, sortedNames)) {
          items.push({ key: 'optifine', name: LOADER_DISPLAY_NAMES.optifine, from: runtime.optifine!, to: target })
          patch.optifine = target
        }
      }).catch(() => undefined),
    )
  }

  await Promise.all(tasks)

  if (items.length === 0) {
    return undefined
  }

  return {
    items,
    runtime: patch,
  }
}

export async function checkLoaderAvailabilityForMinecraft(
  runtime: RuntimeVersions,
  targetMinecraft: string,
  releaseOnly: boolean,
  metadataService: Pick<
    VersionMetadataService,
    'getForgeVersions' | 'getNeoForgedVersions' | 'getFabricVersions' | 'getQuiltVersions' | 'getOptifineVersions'
  >,
): Promise<LoaderAvailabilityItem[]> {
  const results: LoaderAvailabilityItem[] = []
  const tasks: Promise<void>[] = []

  if (runtime.forge) {
    tasks.push(
      metadataService.getForgeVersions(targetMinecraft).then((versions) => {
        const latest = pickTargetForgeVersion(versions, releaseOnly)
        results.push({ key: 'forge', name: LOADER_DISPLAY_NAMES.forge, available: !!latest, latestVersion: latest })
      }).catch(() => {
        results.push({ key: 'forge', name: LOADER_DISPLAY_NAMES.forge, available: false })
      }),
    )
  }

  if (runtime.neoForged) {
    tasks.push(
      metadataService.getNeoForgedVersions(targetMinecraft).then((versions) => {
        const latest = pickTargetNeoForgeVersion(versions, releaseOnly)
        results.push({ key: 'neoForged', name: LOADER_DISPLAY_NAMES.neoForged, available: !!latest, latestVersion: latest })
      }).catch(() => {
        results.push({ key: 'neoForged', name: LOADER_DISPLAY_NAMES.neoForged, available: false })
      }),
    )
  }

  if (runtime.fabricLoader) {
    tasks.push(
      metadataService.getFabricVersions().then((data) => {
        const latest = pickTargetFabricOrQuiltVersion(data.gameVersions, data.loaderVersions, targetMinecraft, releaseOnly)
        results.push({ key: 'fabricLoader', name: LOADER_DISPLAY_NAMES.fabricLoader, available: !!latest, latestVersion: latest })
      }).catch(() => {
        results.push({ key: 'fabricLoader', name: LOADER_DISPLAY_NAMES.fabricLoader, available: false })
      }),
    )
  }

  if (runtime.quiltLoader) {
    tasks.push(
      metadataService.getQuiltVersions().then((data) => {
        const latest = pickTargetFabricOrQuiltVersion(data.gameVersions, data.loaderVersions, targetMinecraft, releaseOnly)
        results.push({ key: 'quiltLoader', name: LOADER_DISPLAY_NAMES.quiltLoader, available: !!latest, latestVersion: latest })
      }).catch(() => {
        results.push({ key: 'quiltLoader', name: LOADER_DISPLAY_NAMES.quiltLoader, available: false })
      }),
    )
  }

  if (runtime.optifine) {
    tasks.push(
      metadataService.getOptifineVersions().then((versions) => {
        const latest = pickTargetOptifineVersion(versions, targetMinecraft)
        results.push({ key: 'optifine', name: LOADER_DISPLAY_NAMES.optifine, available: !!latest, latestVersion: latest })
      }).catch(() => {
        results.push({ key: 'optifine', name: LOADER_DISPLAY_NAMES.optifine, available: false })
      }),
    )
  }

  await Promise.all(tasks)
  return results
}
