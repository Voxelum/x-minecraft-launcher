import type { FabricModMetadata, ForgeModMetadata, ForgeModTOMLData, LiteloaderModMetadata, QuiltModMetadata } from '@xmcl/mod-parser'

export interface NeoforgeModMetadataLike extends ForgeModTOMLData {
  children: ForgeModTOMLData[]
}

export interface ForgeModMetadataLike extends ForgeModMetadata {
  modid: string
  version: string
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
} | {
  modId: string
  versionRange?: string
  optional?: boolean
  semanticVersion: string | string[]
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
  const deps = resource.metadata.fabric instanceof Array
    ? resource.metadata.fabric[0].depends
    : resource.metadata.fabric.depends
  const result: ModDependencies = []
  if (deps) {
    for (const [k, v] of Object.entries(deps)) {
      result.push({ modId: k, semanticVersion: v })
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
      deps.push({
        modId: dep.modId,
        versionRange: dep.versionRange,
        optional: !dep.mandatory,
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
  if (resource.metadata.forge) {
    result.forge = getForgeModDependencies({ metadata: { forge: resource.metadata.forge } })
  }
  if (resource.metadata.neoforge) {
    result.neoforge = getNeoforgeModDependencies(resource.metadata.neoforge)
  }
  return result
}

export function getModProvides(resource: ModResourceLike) {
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
  }

  if (resource.metadata.fabric) {
    const fabric = resource.metadata.fabric
    if (fabric instanceof Array) {
      for (const mod of fabric) {
        runtime[mod.id] = mod.version
        if (mod.provides) {
          for (const alias of mod.provides) {
            runtime[alias] = mod.version
          }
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
