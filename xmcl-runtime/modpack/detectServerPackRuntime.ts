import type { PartialRuntimeVersions } from '@xmcl/instance'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readServerPackCreatorConfig } from '../launch/serverPackCreator'

async function readJson(path: string): Promise<any> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return undefined
  }
}

async function list(path: string): Promise<string[]> {
  try {
    return await readdir(path)
  } catch {
    return []
  }
}

function neoForgeMinecraft(version: string): string | undefined {
  const match = /^(\d+)\.(\d+)/.exec(version)
  if (!match) return undefined
  return match[2] === '0' ? `1.${match[1]}` : `1.${match[1]}.${match[2]}`
}

const fieldOf: Record<string, 'forge' | 'neoForged' | 'fabricLoader' | 'quiltLoader'> = {
  forge: 'forge',
  neoforge: 'neoForged',
  fabric: 'fabricLoader',
  quilt: 'quiltLoader',
}

/**
 * Work out the Minecraft version and mod loader of an extracted server pack
 * from the metadata and launcher files it ships with.
 */
export async function detectServerPackRuntime(root: string, fallbackMinecraft?: string): Promise<PartialRuntimeVersions | undefined> {
  const creator = await readServerPackCreatorConfig(root).catch(() => undefined)
  if (creator?.minecraftVersion) {
    const field = fieldOf[creator.modloader.toLowerCase()]
    return { minecraft: creator.minecraftVersion, ...(field && creator.modloaderVersion ? { [field]: creator.modloaderVersion } : {}) }
  }

  const manifest = await readJson(join(root, 'manifest.json'))
  const primary = manifest?.minecraft?.modLoaders?.find((l: { primary?: boolean }) => l.primary) ?? manifest?.minecraft?.modLoaders?.[0]
  const manifestMatch = typeof primary?.id === 'string' ? /^(forge|neoforge|fabric|quilt)-(.+)$/i.exec(primary.id) : undefined
  if (manifestMatch && typeof manifest.minecraft?.version === 'string') {
    return { minecraft: manifest.minecraft.version, [fieldOf[manifestMatch[1].toLowerCase()]]: manifestMatch[2] }
  }

  const deps = (await readJson(join(root, 'modrinth.index.json')))?.dependencies
  if (typeof deps?.minecraft === 'string') {
    const runtime: PartialRuntimeVersions = { minecraft: deps.minecraft }
    if (typeof deps.forge === 'string') runtime.forge = deps.forge
    if (typeof deps.neoforge === 'string') runtime.neoForged = deps.neoforge
    if (typeof deps['fabric-loader'] === 'string') runtime.fabricLoader = deps['fabric-loader']
    if (typeof deps['quilt-loader'] === 'string') runtime.quiltLoader = deps['quilt-loader']
    if (runtime.forge || runtime.neoForged || runtime.fabricLoader || runtime.quiltLoader) {
      return runtime
    }
    // Modrinth server packs often bundle a mod loader without declaring it in
    // the manifest. Fall through to the file-based scan below, keeping the
    // declared Minecraft version as the fallback.
    fallbackMinecraft = deps.minecraft
  }

  let minecraft = fallbackMinecraft
  const loader: Partial<PartialRuntimeVersions> = {}

  for (const name of await list(root)) {
    let match = /^forge-(\d+\.\d+(?:\.\d+)?)-([^-]+(?:-[^-]+)?)-(?:installer|universal|shim)\.jar$/i.exec(name)
      ?? /^forge-(\d+\.\d+(?:\.\d+)?)-([\d.]+)\.jar$/i.exec(name)
    if (match) {
      minecraft = match[1]
      loader.forge = match[2]
      break
    }
    match = /^neoforge-([\d.]+(?:-beta)?)-installer\.jar$/i.exec(name)
    if (match) {
      minecraft = neoForgeMinecraft(match[1]) ?? minecraft
      loader.neoForged = match[1]
      break
    }
  }

  if (!loader.forge && !loader.neoForged) {
    const forgeLibs = await list(join(root, 'libraries', 'net', 'minecraftforge', 'forge'))
    const forgeMatch = forgeLibs.map(v => /^(\d+\.\d+(?:\.\d+)?)-(.+)$/.exec(v)).find(Boolean)
    const neoLibs = await list(join(root, 'libraries', 'net', 'neoforged', 'neoforge'))
    const fabricLibs = await list(join(root, 'libraries', 'net', 'fabricmc', 'fabric-loader'))
    const quiltLibs = await list(join(root, 'libraries', 'org', 'quiltmc', 'quilt-loader'))
    if (forgeMatch) {
      minecraft = forgeMatch[1]
      loader.forge = forgeMatch[2]
    } else if (neoLibs[0]) {
      minecraft = neoForgeMinecraft(neoLibs[0]) ?? minecraft
      loader.neoForged = neoLibs[0]
    } else if (fabricLibs[0]) {
      loader.fabricLoader = fabricLibs[0]
    } else if (quiltLibs[0]) {
      loader.quiltLoader = quiltLibs[0]
    }
  }

  if (!minecraft) return undefined
  return { minecraft, ...loader }
}
