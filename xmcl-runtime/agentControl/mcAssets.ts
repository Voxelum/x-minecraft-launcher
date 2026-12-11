import { openFileSystem, type FileSystem } from '@xmcl/system'
import { pathExists, readdir, readJson, stat } from 'fs-extra'
import { join } from 'path'

export type McAssetCategory = 'texture' | 'model' | 'blockstate' | 'item' | 'lang' | 'data' | 'all'

export interface McAssetSearchEntry {
  /** Normalized resource ID, e.g. `minecraft:block/oak_planks` or `create:item/brass_ingot` */
  id: string
  namespace: string
  category: Exclude<McAssetCategory, 'all'>
  /** Full archive-relative path, e.g. `assets/minecraft/models/block/oak_planks.json` */
  assetPath: string
  source: 'resourcepack' | 'mod' | 'vanilla'
  sourceName: string
}

export interface McAssetSource {
  source: 'resourcepack' | 'mod' | 'vanilla'
  sourceName: string
  path: string
}

export interface McAssetReadResult {
  assetPath: string
  source: 'resourcepack' | 'mod' | 'vanilla'
  sourceName: string
  kind: 'json' | 'text' | 'png'
  text?: string
  json?: unknown
  pngBase64?: string
  byteLength: number
}

function classifyAssetPath(assetPath: string): { namespace: string; category: Exclude<McAssetCategory, 'all'>; id: string } | undefined {
  const norm = assetPath.replace(/^\/+/, '').replace(/\\/g, '/')
  const assetMatch = /^assets\/([^/]+)\/(.+)$/.exec(norm)
  if (assetMatch) {
    const namespace = assetMatch[1]!
    const rest = assetMatch[2]!
    if (rest.startsWith('textures/') && rest.endsWith('.png')) {
      return { namespace, category: 'texture', id: `${namespace}:${rest.slice('textures/'.length, -4)}` }
    }
    if (rest.startsWith('models/') && rest.endsWith('.json')) {
      return { namespace, category: 'model', id: `${namespace}:${rest.slice('models/'.length, -5)}` }
    }
    if (rest.startsWith('blockstates/') && rest.endsWith('.json')) {
      return { namespace, category: 'blockstate', id: `${namespace}:${rest.slice('blockstates/'.length, -5)}` }
    }
    if (rest.startsWith('items/') && rest.endsWith('.json')) {
      return { namespace, category: 'item', id: `${namespace}:${rest.slice('items/'.length, -5)}` }
    }
    if (rest.startsWith('lang/') && rest.endsWith('.json')) {
      return { namespace, category: 'lang', id: `${namespace}:${rest.slice('lang/'.length, -5)}` }
    }
    return undefined
  }
  const dataMatch = /^data\/([^/]+)\/(.+)$/.exec(norm)
  if (dataMatch) {
    const namespace = dataMatch[1]!
    const rest = dataMatch[2]!
    return { namespace, category: 'data', id: `${namespace}:${rest}` }
  }
  return undefined
}

async function listAllFiles(fs: FileSystem, dir: string, out: string[], maxFiles = 25_000): Promise<void> {
  if (out.length >= maxFiles) return
  let entries: string[]
  try {
    entries = await fs.listFiles(dir)
  } catch {
    return
  }
  for (const name of entries) {
    if (out.length >= maxFiles) return
    const child = dir ? `${dir}/${name}` : name
    const isDir = await fs.isDirectory(child).catch(() => false)
    if (isDir) {
      await listAllFiles(fs, child, out, maxFiles)
    } else {
      out.push(child)
    }
  }
}

/**
 * Resolve the ordered asset sources for an instance:
 * 1. Resource packs in `<instance>/resourcepacks/` (directories and zips)
 * 2. Mod jars in `<instance>/mods/`
 * 3. Vanilla Minecraft client jar in `<gameData>/versions/<ver>/<ver>.jar`
 */
export async function resolveInstanceAssetSources(options: {
  instancePath: string
  gameDataPath: string
  minecraftVersion?: string
}): Promise<McAssetSource[]> {
  const sources: McAssetSource[] = []

  // 1. Instance resourcepacks
  const rpDir = join(options.instancePath, 'resourcepacks')
  if (await pathExists(rpDir)) {
    const entries = await readdir(rpDir).catch(() => [] as string[])
    for (const entry of entries) {
      if (entry.startsWith('.')) continue
      const full = join(rpDir, entry)
      const st = await stat(full).catch(() => undefined)
      if (!st) continue
      if (st.isDirectory() || entry.endsWith('.zip')) {
        sources.push({ source: 'resourcepack', sourceName: entry, path: full })
      }
    }
  }

  // 2. Instance mods
  const modsDir = join(options.instancePath, 'mods')
  if (await pathExists(modsDir)) {
    const entries = await readdir(modsDir).catch(() => [] as string[])
    for (const entry of entries) {
      if (!entry.endsWith('.jar')) continue
      sources.push({ source: 'mod', sourceName: entry, path: join(modsDir, entry) })
    }
  }

  // 3. Vanilla client jar
  const versionsDir = join(options.gameDataPath, 'versions')
  let mcVer = options.minecraftVersion
  if (!mcVer) {
    const instanceJson = await readJson(join(options.instancePath, 'instance.json')).catch(() => undefined)
    mcVer = typeof instanceJson?.runtime?.minecraft === 'string'
      ? instanceJson.runtime.minecraft
      : typeof instanceJson?.version === 'string'
        ? instanceJson.version
        : undefined
  }
  const candidateJars: Array<{ name: string; path: string }> = []
  if (mcVer) {
    candidateJars.push({ name: mcVer, path: join(versionsDir, mcVer, `${mcVer}.jar`) })
  }
  const installedDirs = await readdir(versionsDir).catch(() => [] as string[])
  const vanillaDirs = installedDirs
    .filter(d => /^1\.\d+(\.\d+)*$/.test(d) && d !== mcVer)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  for (const dir of vanillaDirs.slice(0, 3)) {
    candidateJars.push({ name: dir, path: join(versionsDir, dir, `${dir}.jar`) })
  }
  for (const cand of candidateJars) {
    if (await pathExists(cand.path)) {
      sources.push({ source: 'vanilla', sourceName: cand.name, path: cand.path })
      break
    }
  }

  return sources
}

/**
 * Search Minecraft vanilla, mod, and resourcepack assets in an instance.
 */
export async function searchInstanceAssets(options: {
  instancePath: string
  gameDataPath: string
  minecraftVersion?: string
  query?: string
  namespace?: string
  category?: McAssetCategory
  limit?: number
}): Promise<{ items: McAssetSearchEntry[]; sourcesScanned: number; truncated: boolean }> {
  const sources = await resolveInstanceAssetSources(options)
  const category = options.category ?? 'all'
  const queryLower = (options.query ?? '').trim().toLowerCase()
  const nsFilter = (options.namespace ?? '').trim().toLowerCase()
  const limit = Math.min(Math.max(1, options.limit ?? 50), 200)

  const seen = new Set<string>()
  const items: McAssetSearchEntry[] = []
  let truncated = false

  const rootDirs = category === 'data'
    ? ['data']
    : category === 'all'
      ? ['assets', 'data']
      : ['assets']

  for (const src of sources) {
    let fs: FileSystem | undefined
    try {
      fs = await openFileSystem(src.path)
      const fileList: string[] = []
      for (const rootDir of rootDirs) {
        if (await fs.existsFile(rootDir).catch(() => false)) {
          await listAllFiles(fs, rootDir, fileList)
        }
      }
      for (const assetPath of fileList) {
        const info = classifyAssetPath(assetPath)
        if (!info) continue
        if (category !== 'all' && info.category !== category) continue
        if (nsFilter && info.namespace.toLowerCase() !== nsFilter) continue
        if (queryLower && !info.id.toLowerCase().includes(queryLower) && !assetPath.toLowerCase().includes(queryLower)) {
          continue
        }
        const dedupeKey = `${info.category}:${info.id}`
        if (seen.has(dedupeKey)) continue
        seen.add(dedupeKey)
        if (items.length < limit) {
          items.push({
            id: info.id,
            namespace: info.namespace,
            category: info.category,
            assetPath,
            source: src.source,
            sourceName: src.sourceName,
          })
        } else {
          truncated = true
        }
      }
    } catch {
      // Skip unreadable archive
    } finally {
      try { fs?.close() } catch { /* ignore */ }
    }
  }

  return {
    items,
    sourcesScanned: sources.length,
    truncated,
  }
}

/**
 * Convert a friendly resource id + category into an archive-relative path, or pass through explicit `assets/...` / `data/...`.
 */
export function resolveMcAssetPath(input: { assetPath?: string; id?: string; category?: Exclude<McAssetCategory, 'all'> }): string {
  if (input.assetPath) {
    const norm = input.assetPath.replace(/^\/+/, '').replace(/\\/g, '/')
    if (!norm.startsWith('assets/') && !norm.startsWith('data/')) {
      throw new Error(`assetPath must start with "assets/" or "data/": ${input.assetPath}`)
    }
    if (norm.includes('..')) throw new Error(`Invalid assetPath: ${input.assetPath}`)
    return norm
  }
  if (!input.id) throw new Error('Either assetPath or id is required')
  const colon = input.id.indexOf(':')
  const ns = colon >= 0 ? input.id.slice(0, colon) : 'minecraft'
  const path = (colon >= 0 ? input.id.slice(colon + 1) : input.id).replace(/^\/+/, '')
  const cat = input.category ?? 'model'
  switch (cat) {
    case 'texture': return `assets/${ns}/textures/${path.replace(/\.png$/i, '')}.png`
    case 'model': return `assets/${ns}/models/${path.replace(/\.json$/i, '')}.json`
    case 'blockstate': return `assets/${ns}/blockstates/${path.replace(/\.json$/i, '')}.json`
    case 'item': return `assets/${ns}/items/${path.replace(/\.json$/i, '')}.json`
    case 'lang': return `assets/${ns}/lang/${path.replace(/\.json$/i, '')}.json`
    case 'data': return `data/${ns}/${path}`
  }
}

/**
 * Read a specific asset file (JSON, text, or PNG) from the instance's layered resourcepack -> mod -> vanilla sources.
 */
export async function readInstanceAsset(options: {
  instancePath: string
  gameDataPath: string
  minecraftVersion?: string
  assetPath?: string
  id?: string
  category?: Exclude<McAssetCategory, 'all'>
}): Promise<McAssetReadResult | undefined> {
  const targetPath = resolveMcAssetPath(options)
  const sources = await resolveInstanceAssetSources(options)

  for (const src of sources) {
    let fs: FileSystem | undefined
    try {
      fs = await openFileSystem(src.path)
      if (!await fs.existsFile(targetPath).catch(() => false)) continue
      const buf = Buffer.from(await fs.readFileBuffered(targetPath))
      if (targetPath.endsWith('.png')) {
        return {
          assetPath: targetPath,
          source: src.source,
          sourceName: src.sourceName,
          kind: 'png',
          pngBase64: buf.toString('base64'),
          byteLength: buf.byteLength,
        }
      }
      const text = buf.toString('utf8')
      if (targetPath.endsWith('.json') || targetPath.endsWith('.mcmeta')) {
        try {
          return {
            assetPath: targetPath,
            source: src.source,
            sourceName: src.sourceName,
            kind: 'json',
            text,
            json: JSON.parse(text),
            byteLength: buf.byteLength,
          }
        } catch {
          // Fall through to plain text
        }
      }
      return {
        assetPath: targetPath,
        source: src.source,
        sourceName: src.sourceName,
        kind: 'text',
        text,
        byteLength: buf.byteLength,
      }
    } catch {
      // Skip unreadable archive
    } finally {
      try { fs?.close() } catch { /* ignore */ }
    }
  }
  return undefined
}
