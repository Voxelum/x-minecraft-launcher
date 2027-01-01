import { parseVersion } from '@xmcl/semver'
import type { FabricModMetadata, ForgeModMetadata, ForgeModTOMLData, LiteloaderModMetadata, QuiltModMetadata } from '@xmcl/mod-parser'

/**
 * A mod nested in the jar of another mod
 */
export type ForgeNestedModLike = Pick<ForgeModTOMLData, 'modid' | 'version' | 'provides'>

export interface NeoforgeModMetadataLike extends ForgeModTOMLData {
  children: ForgeModTOMLData[]
  nested?: ForgeNestedModLike[]
}

export interface ForgeModMetadataLike extends ForgeModMetadata {
  modid: string
  version: string
  nested?: ForgeNestedModLike[]
}

export interface ModResourceLike {
  metadata: {
    fabric?: FabricModMetadata | FabricModMetadata[]
    forge?: ForgeModMetadataLike
    neoforge?: NeoforgeModMetadataLike
    liteloader?: LiteloaderModMetadata
    quilt?: QuiltModMetadata
  }
}

export interface FabricModResourceLike {
  metadata: {
    fabric: FabricModMetadata | FabricModMetadata[]
  }
}

export interface ForgeModResourceLike {
  metadata: {
    forge: ForgeModMetadata
  }
}

export type ModDependencies = ModDependency[]

export type ModDependency = {
  modId: string
  versionRange: string
  optional?: boolean
  semanticVersion?: string | string[]
  /** When true, matching the version range/semver means the two mods are incompatible (`breaks` / `conflicts` / NeoForge `type="incompatible"`). */
  incompatible?: boolean
  kind?: 'depends' | 'breaks' | 'conflicts' | 'incompatible'
} | {
  modId: string
  versionRange?: string
  optional?: boolean
  semanticVersion: string | string[]
  incompatible?: boolean
  kind?: 'depends' | 'breaks' | 'conflicts' | 'incompatible'
}

function parseForgeDependenciesString(dep: string) {
  return dep.split(';')
    .map(d => d.split(':'))
    .filter(d => d[0].startsWith('required'))
    .map(d => d[1].split('@'))
    .map(v => ({ modId: v[0] === 'Forge' ? 'forge' : v[0], versionRange: v[1] ?? '' }))
}

export function getLegacyForgeDependencies(mod: ForgeModMetadata) {
  const mods: ModDependencies = []
  // for legacy mods, we respect annotation more
  for (const anno of mod.modAnnotations) {
    const allDeps: ModDependency[] = []
    // Resolve common dependencies
    if (anno.dependencies) {
      allDeps.push(...parseForgeDependenciesString(anno.dependencies))
    }
    // Resolve Minecraft dependency
    if (anno.acceptedMinecraftVersions) {
      allDeps.push({ modId: 'minecraft', versionRange: anno.acceptedMinecraftVersions })
    } else {
      const mcmodInfo = mod.mcmodInfo.find(m => m.modid === anno.modid)
      if (mcmodInfo && mcmodInfo.mcversion) {
        allDeps.push({ modId: 'minecraft', semanticVersion: `~${mcmodInfo.mcversion}` })
      }
    }

    if (allDeps.every(v => v.modId !== 'forge')) {
      allDeps.push({
        modId: 'forge',
        versionRange: '[*]',
      })
    }

    mods.push(...allDeps)
  }

  return mods
}

export function getFabricModDependencies(resource: FabricModResourceLike): ModDependencies {
  const entries = resource.metadata.fabric instanceof Array
    ? resource.metadata.fabric
    : [resource.metadata.fabric]
  const result: ModDependencies = []
  for (const mod of entries) {
    if (!mod) continue
    if (mod.depends) {
      for (const [k, v] of Object.entries(mod.depends)) {
        result.push({ modId: k, semanticVersion: v, kind: 'depends' })
      }
    }
    const breaks = (mod as { breaks?: Record<string, string | string[]> }).breaks
    if (breaks) {
      for (const [k, v] of Object.entries(breaks)) {
        result.push({ modId: k, semanticVersion: v, incompatible: true, kind: 'breaks' })
      }
    }
    const conflicts = (mod as { conflicts?: Record<string, string | string[]> }).conflicts
    if (conflicts) {
      for (const [k, v] of Object.entries(conflicts)) {
        result.push({ modId: k, semanticVersion: v, incompatible: true, kind: 'conflicts' })
      }
    }
  }
  return result
}

export function getQuiltModDependencies(metadata: QuiltModMetadata): ModDependencies {
  const result: ModDependencies = []
  const loader = metadata?.quilt_loader as {
    depends?: Array<string | { id?: string; versions?: string | string[]; optional?: boolean }>
    breaks?: Array<string | { id?: string; versions?: string | string[] }>
  } | undefined
  for (const dep of loader?.depends ?? []) {
    if (typeof dep === 'string') {
      result.push({ modId: dep, semanticVersion: '*', kind: 'depends' })
    } else if (dep && typeof dep.id === 'string') {
      result.push({
        modId: dep.id,
        semanticVersion: dep.versions ?? '*',
        optional: Boolean(dep.optional),
        kind: 'depends',
      })
    }
  }
  for (const brk of loader?.breaks ?? []) {
    if (typeof brk === 'string') {
      result.push({ modId: brk, semanticVersion: '*', incompatible: true, kind: 'breaks' })
    } else if (brk && typeof brk.id === 'string') {
      result.push({
        modId: brk.id,
        semanticVersion: brk.versions ?? '*',
        incompatible: true,
        kind: 'breaks',
      })
    }
  }
  return result
}

export function getNeoforgeModDependencies(metadata: NeoforgeModMetadataLike): ModDependencies {
  const mods: ModDependencies = []

  const arr = [metadata, ...metadata.children]

  for (const mod of arr) {
    const deps: ModDependencies = []
    for (const dep of mod.dependencies || []) {
      const depType = (dep as { type?: string }).type?.toLowerCase()
      if (depType === 'incompatible') {
        const range = dep.versionRange && dep.versionRange !== '[*]' && dep.versionRange !== '*'
          ? dep.versionRange
          : undefined
        deps.push(
          range
            ? { modId: dep.modId, versionRange: range, incompatible: true, kind: 'incompatible' }
            : { modId: dep.modId, semanticVersion: '*', incompatible: true, kind: 'incompatible' },
        )
        continue
      }
      if (depType === 'discouraged') {
        continue
      }
      deps.push({
        modId: dep.modId,
        versionRange: dep.versionRange,
        optional: depType ? depType !== 'required' : !dep.mandatory,
        kind: 'depends',
      })
    }
    if (deps.every(d => d.modId !== 'neoforge')) {
      deps.push({
        modId: 'neoforge',
        versionRange: mod.loaderVersion,
      })
    }
    mods.push(...deps)
  }

  return mods
}

export function getForgeModDependencies(resource: ForgeModResourceLike): ModDependencies {
  const mods: ModDependencies = []
  if (resource.metadata.forge.modsToml.length > 0) {
    // new mod
    for (const mod of resource.metadata.forge.modsToml) {
      const deps: ModDependencies = []
      for (const dep of mod.dependencies) {
        deps.push({
          modId: dep.modId,
          versionRange: dep.versionRange,
          optional: !dep.mandatory,
        })
      }
      if (deps.every(d => d.modId !== 'forge')) {
        deps.push({
          modId: 'forge',
          versionRange: mod.loaderVersion,
        })
      }
      mods.push(...deps)
    }
  } else {
    // legacy mod
    mods.push(...getLegacyForgeDependencies(resource.metadata.forge))
  }

  return mods
}

export function getModDependencies(resource: ModResourceLike): Record<string, ModDependencies> {
  const result: Record<string, ModDependencies> = {}
  if (resource.metadata.fabric) {
    result.fabric = getFabricModDependencies({ metadata: { fabric: resource.metadata.fabric } })
  }
  if (resource.metadata.quilt) {
    result.quilt = getQuiltModDependencies(resource.metadata.quilt)
  }
  if (resource.metadata.forge) {
    result.forge = getForgeModDependencies({ metadata: { forge: resource.metadata.forge } })
  }
  if (resource.metadata.neoforge) {
    result.neoforge = getNeoforgeModDependencies(resource.metadata.neoforge)
  }
  return result
}

function isNewerVersion(version: string, current: string) {
  try {
    return parseVersion(version).compareTo(parseVersion(current)) > 0
  } catch {
    return false
  }
}

/**
 * Merge the mods provided by a mod file into the runtime. If several files provide the same mod,
 * which is common for nested mods, the mod loader only loads the newest one.
 */
export function mergeModProvides(runtime: Record<string, string>, provides: Record<string, string>) {
  for (const [id, version] of Object.entries(provides)) {
    if (typeof runtime[id] !== 'string' || !runtime[id] || isNewerVersion(version, runtime[id])) {
      runtime[id] = version
    }
  }
}

function mergeForgeNestedMods(runtime: Record<string, string>, nested: ForgeNestedModLike[] = []) {
  for (const mod of nested) {
    for (const id of [mod.modid, ...(mod.provides ?? [])]) {
      mergeModProvides(runtime, { [id]: mod.version })
    }
  }
}

/**
 * Get the ids and versions of the mods in a mod file.
 *
 * @param resource The mod file
 * @param includeNested Whether to include the mods nested in the jar. Turn this off to tell which mod the file is.
 */
export function getModProvides(resource: ModResourceLike, includeNested = true) {
  const runtime: Record<string, string> = {}
  if (resource.metadata.forge) {
    const meta = resource.metadata.forge

    if (meta.manifest?.['Automatic-Module-Name'] === 'org.sinytra.connector' ||
      meta.manifest?.['Implementation-Title'] === 'Connector') {
      if (meta.manifest['Fabric-Loader-Version']) {
        runtime.fabricLoader = meta.manifest['Fabric-Loader-Version']
        runtime.fabricloader = runtime.fabricLoader
      }
    }

    runtime[meta.modid] = meta.version
    if (meta.modsToml.length > 0) {
      for (const m of meta.modsToml) {
        runtime[m.modid] = m.version
        if (m.provides) {
          for (const alias of m.provides) {
            runtime[alias] = m.version
          }
        }
      }
    }
    if (includeNested) {
      mergeForgeNestedMods(runtime, meta.nested)
    }

    if (runtime.fabric_api && !runtime['fabric-api']) {
      runtime['fabric-api'] = runtime.fabric_api
    }
    if (runtime.fabric_api && !runtime.fabric) {
      runtime.fabric = runtime.fabric_api
    }
  }

  if (resource.metadata.neoforge) {
    const meta = resource.metadata.neoforge
    runtime[meta.modid] = meta.version

    for (const child of meta.children) {
      runtime[child.modid] = child.version
    }
    if (includeNested) {
      mergeForgeNestedMods(runtime, meta.nested)
    }
  }

  if (resource.metadata.fabric) {
    const fabric = resource.metadata.fabric
    if (fabric instanceof Array) {
      for (const mod of includeNested ? fabric : fabric.slice(0, 1)) {
        for (const id of [mod.id, ...(mod.provides ?? [])]) {
          mergeModProvides(runtime, { [id]: mod.version })
        }
      }
    } else {
      runtime[fabric.id] = fabric.version
      if (fabric.provides) {
        for (const alias of fabric.provides) {
          runtime[alias] = fabric.version
        }
      }
    }
  }

  if (resource.metadata.liteloader) {
    const meta = resource.metadata.liteloader
    runtime[meta.name] = meta.version ?? ''
  }

  if (resource.metadata.quilt) {
    const meta = resource.metadata.quilt
    runtime[meta.quilt_loader.id] = meta.quilt_loader.version
  }

  return runtime
}
