import { ForgeModParseFailedError, readForgeMod } from '@xmcl/mod-parser'
import { basename } from 'path'
import type { IResourceParser } from './index'
import { readNestedMods } from './nested_mods'
import { ForgeModCommonMetadata, forceForgeModMetadata, normalizeForgeModMetadata } from '../mod'
import { ResourceDomain } from '../ResourceDomain'
import { ResourceType } from '../ResourceType'

export const forgeModParser: IResourceParser<ForgeModCommonMetadata> = {
  type: ResourceType.Forge,
  domain: ResourceDomain.Mods,
  ext: '.jar',
  parseIcon: async (meta, fs) => {
    if (meta.logoFile) {
      return fs.readFile(meta.logoFile)
    }
    return undefined
  },
  parseMetadata: async (fs, fileName) => {
    const { wrapped, nested } = await readNestedMods(fs, 'mods.toml')
    try {
      const metadata = await readForgeMod(fs).then(normalizeForgeModMetadata)
      return { ...metadata, nested }
    } catch (e) {
      if (e instanceof ForgeModParseFailedError) {
        if (wrapped) {
          const metadata = normalizeForgeModMetadata({
            ...e.asm,
            mcmodInfo: [],
            manifest: e.manifest,
            modsToml: [wrapped],
          })
          return { ...metadata, nested }
        }
        return forceForgeModMetadata(e, basename(fileName, '.jar'))
      }
      throw e
    }
  },
  getSuggestedName: (meta) => {
    let name = `${meta.name || meta.modid}`
    if (meta.version) {
      name += `-${meta.version}`
    }
    return name
  },
  getUri: (meta) => {
    const urls: string[] = []
    for (const m of meta.mcmodInfo) {
      urls.push(`forge:${m.modid}:${m.version}`)
    }
    for (const m of meta.modsToml) {
      urls.push(`forge:${m.modid}:${m.version}`)
    }
    for (const m of meta.modAnnotations) {
      if (m.modid && m.version) {
        const uri = `forge:${m.modid}:${m.version}`
        if (urls.indexOf(uri) === -1) {
          urls.push(uri)
        }
      }
    }
    if (meta.manifestMetadata && meta.manifestMetadata.modid && meta.manifestMetadata.version) {
      const m = meta.manifestMetadata
      const uri = `forge:${m.modid}:${m.version}`
      if (urls.indexOf(uri) === -1) {
        urls.push(uri)
      }
    }
    return urls
  },
}
