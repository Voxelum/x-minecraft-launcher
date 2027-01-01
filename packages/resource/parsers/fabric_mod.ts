import { FabricModMetadata, readFabricMod } from '@xmcl/mod-parser'
import { FileSystem, openFileSystem } from '@xmcl/system'
import { ResourceDomain } from '../ResourceDomain'
import { ResourceType } from '../ResourceType'
import type { IResourceParser } from './index'

/**
 * Read the mods nested in the jar of the mod. The nested jars can nest other jars themselves,
 * of these only the provided ids are kept. The loader skips them if they do not match the game,
 * so their own dependencies say nothing about the mod.
 */
async function readNestedMods(
  fs: FileSystem,
  mod: FabricModMetadata,
): Promise<FabricModMetadata[]> {
  const nested = await Promise.all(
    (mod.jars ?? []).map(async (jar) => {
      try {
        const jarFs = await openFileSystem(await fs.readFile(jar.file))
        try {
          const metadata = await readFabricMod(jarFs)
          const deeper = await readNestedMods(jarFs, metadata)
          return [
            metadata,
            ...deeper.map(({ schemaVersion, id, version, provides }) => ({
              schemaVersion,
              id,
              version,
              provides,
            })),
          ]
        } finally {
          jarFs.close()
        }
      } catch {
        return []
      }
    }),
  )
  return nested.flat()
}

export const fabricModParser: IResourceParser<FabricModMetadata | FabricModMetadata[]> = {
  type: ResourceType.Fabric,
  domain: ResourceDomain.Mods,
  ext: '.jar',
  parseIcon: async (meta, fs) => {
    if (meta instanceof Array) {
      meta = meta[0]
    }
    if (meta.icon) {
      return fs.readFile(meta.icon)
    }
    return Promise.resolve(undefined)
  },
  parseMetadata: async (fs) => {
    const result = await readFabricMod(fs)
    if (result.jars) {
      return [result, ...(await readNestedMods(fs, result))]
    }
    return result
  },
  getSuggestedName: (meta) => {
    if (meta instanceof Array) {
      meta = meta[0]
    }
    let name = ''
    if (typeof meta.name === 'string') {
      name += meta.name
    } else if (typeof meta.id === 'string') {
      name += meta.id
    }
    if (typeof meta.version === 'string') {
      name += `-${meta.version}`
    } else {
      name += '-0.0.0'
    }
    return name
  },
  getUri: (meta) => {
    if (meta instanceof Array) {
      meta = meta[0]
    }
    return [`fabric:${meta.id}:${meta.version}`]
  },
}
