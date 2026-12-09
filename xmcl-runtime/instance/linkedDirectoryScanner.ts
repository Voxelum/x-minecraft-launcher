import { existsSync } from 'fs'
import { readdir, readFile, readJson, stat } from 'fs-extra'
import { basename, join, resolve } from 'path'

export interface DiscoveredRuntime {
  minecraft: string
  forge?: string
  neoForged?: string
  fabricLoader?: string
  quiltLoader?: string
}

export interface DiscoveredInstance {
  path: string
  name: string
  runtime: DiscoveredRuntime
  hasInstanceJson: boolean
}

const IGNORED_FOLDERS = new Set([
  'assets',
  'libraries',
  'runtime',
  'logs',
  'crash-reports',
  'jre',
  'bin',
  'cache',
  'temp',
  'tmp',
  'webcache',
  'natives',
  'resourcepacks',
  'shaderpacks',
  'saves',
  'mods',
  'config',
  'screenshots',
  'defaultconfigs',
  'schematics',
  'backups',
  'downloads',
  'versions',
  'instances',
  'profiles',
])

const GAME_DATA_MARKERS = ['mods', 'saves', 'resourcepacks', 'shaderpacks', 'config', 'options.txt']

async function isDir(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory()
  } catch {
    return false
  }
}

async function hasGameDataMarkers(dir: string): Promise<boolean> {
  for (const marker of GAME_DATA_MARKERS) {
    if (existsSync(join(dir, marker))) {
      return true
    }
  }
  return false
}

async function parseCurseForgeMetadata(dir: string): Promise<{ name?: string; runtime?: DiscoveredRuntime } | undefined> {
  const file = join(dir, 'minecraftinstance.json')
  if (!existsSync(file)) return undefined
  try {
    const data = await readJson(file)
    const runtime: DiscoveredRuntime = {
      minecraft: typeof data?.gameVersion === 'string' ? data.gameVersion : '',
    }
    const loaderName = typeof data?.baseModLoader?.name === 'string' ? data.baseModLoader.name.toLowerCase() : ''
    const loaderVer = typeof data?.baseModLoader?.forgeVersion === 'string'
      ? data.baseModLoader.forgeVersion
      : (typeof data?.baseModLoader?.version === 'string' ? data.baseModLoader.version : '')
    if (loaderName.includes('neoforge') && loaderVer) {
      runtime.neoForged = loaderVer
    } else if (loaderName.includes('forge') && loaderVer) {
      runtime.forge = loaderVer
    } else if (loaderName.includes('fabric') && loaderVer) {
      runtime.fabricLoader = loaderVer
    } else if (loaderName.includes('quilt') && loaderVer) {
      runtime.quiltLoader = loaderVer
    }
    return {
      name: typeof data?.name === 'string' && data.name.trim() ? data.name.trim() : undefined,
      runtime,
    }
  } catch {
    return undefined
  }
}

async function parseModrinthMetadata(dir: string): Promise<{ name?: string; runtime?: DiscoveredRuntime } | undefined> {
  const file = join(dir, 'profile.json')
  if (!existsSync(file)) return undefined
  try {
    const data = await readJson(file)
    const runtime: DiscoveredRuntime = {
      minecraft: typeof data?.game_version === 'string' ? data.game_version : '',
    }
    const loader = typeof data?.loader === 'string' ? data.loader.toLowerCase() : ''
    const loaderVer = typeof data?.loader_version === 'string' ? data.loader_version : ''
    if (loader === 'forge' && loaderVer) runtime.forge = loaderVer
    else if (loader === 'neoforge' && loaderVer) runtime.neoForged = loaderVer
    else if (loader === 'fabric' && loaderVer) runtime.fabricLoader = loaderVer
    else if (loader === 'quilt' && loaderVer) runtime.quiltLoader = loaderVer
    return {
      name: typeof data?.name === 'string' && data.name.trim() ? data.name.trim() : undefined,
      runtime,
    }
  } catch {
    return undefined
  }
}

async function parsePrismMetadata(dir: string): Promise<{ name?: string; runtime?: DiscoveredRuntime; gamePath?: string } | undefined> {
  const cfgPath = join(dir, 'instance.cfg')
  if (!existsSync(cfgPath)) return undefined
  let name: string | undefined
  try {
    const cfg = await readFile(cfgPath, 'utf-8')
    const match = cfg.match(/^name=(.+)$/m)
    if (match?.[1]?.trim()) {
      name = match[1].trim()
    }
  } catch {
  }

  const runtime: DiscoveredRuntime = { minecraft: '' }
  const packPath = join(dir, 'mmc-pack.json')
  if (existsSync(packPath)) {
    try {
      const pack = await readJson(packPath)
      const components = Array.isArray(pack?.components) ? pack.components : []
      for (const comp of components) {
        const uid = typeof comp?.uid === 'string' ? comp.uid : ''
        const ver = typeof comp?.version === 'string' ? comp.version : ''
        if (!ver) continue
        if (uid === 'net.minecraft') runtime.minecraft = ver
        else if (uid === 'net.minecraftforge') runtime.forge = ver
        else if (uid === 'net.neoforged') runtime.neoForged = ver
        else if (uid === 'net.fabricmc.fabric-loader') runtime.fabricLoader = ver
        else if (uid === 'org.quiltmc.quilt-loader') runtime.quiltLoader = ver
      }
    } catch {
    }
  }

  const dotMc = join(dir, '.minecraft')
  const plainMc = join(dir, 'minecraft')
  const gamePath = (await isDir(dotMc)) ? dotMc : (await isDir(plainMc)) ? plainMc : dir
  return { name, runtime, gamePath }
}

async function parseVersionJsonMetadata(dir: string): Promise<DiscoveredRuntime | undefined> {
  const folderName = basename(dir)
  const jsonFile = join(dir, `${folderName}.json`)
  if (!existsSync(jsonFile)) return undefined
  try {
    const data = await readJson(jsonFile)
    const runtime: DiscoveredRuntime = { minecraft: '' }
    if (typeof data?.inheritsFrom === 'string') {
      runtime.minecraft = data.inheritsFrom
    } else if (typeof data?.id === 'string' && /^\d+\.\d+/.test(data.id)) {
      runtime.minecraft = data.id
    }
    const patches = Array.isArray(data?.patches) ? data.patches : []
    for (const p of patches) {
      if (p?.id === 'game' && typeof p?.version === 'string') runtime.minecraft = p.version
      else if (p?.id === 'forge' && typeof p?.version === 'string') runtime.forge = p.version
      else if (p?.id === 'neoforge' && typeof p?.version === 'string') runtime.neoForged = p.version
      else if (p?.id === 'fabric' && typeof p?.version === 'string') runtime.fabricLoader = p.version
      else if (p?.id === 'quilt' && typeof p?.version === 'string') runtime.quiltLoader = p.version
    }
    return runtime
  } catch {
    return undefined
  }
}

async function inspectCandidateFolder(dir: string): Promise<DiscoveredInstance | undefined> {
  if (!(await isDir(dir))) return undefined

  if (existsSync(join(dir, 'instance.json'))) {
    return {
      path: resolve(dir),
      name: basename(dir),
      runtime: { minecraft: '' },
      hasInstanceJson: true,
    }
  }

  const prism = await parsePrismMetadata(dir)
  if (prism) {
    return {
      path: resolve(prism.gamePath || dir),
      name: prism.name || basename(dir),
      runtime: prism.runtime || { minecraft: '' },
      hasInstanceJson: existsSync(join(prism.gamePath || dir, 'instance.json')),
    }
  }

  const cf = await parseCurseForgeMetadata(dir)
  if (cf) {
    return {
      path: resolve(dir),
      name: cf.name || basename(dir),
      runtime: cf.runtime || { minecraft: '' },
      hasInstanceJson: false,
    }
  }

  const mr = await parseModrinthMetadata(dir)
  if (mr) {
    return {
      path: resolve(dir),
      name: mr.name || basename(dir),
      runtime: mr.runtime || { minecraft: '' },
      hasInstanceJson: false,
    }
  }

  const verRuntime = await parseVersionJsonMetadata(dir)
  if (verRuntime || (await hasGameDataMarkers(dir))) {
    return {
      path: resolve(dir),
      name: basename(dir),
      runtime: verRuntime || { minecraft: '' },
      hasInstanceJson: false,
    }
  }

  return undefined
}

const CONTAINER_NAMES = new Set(['instances', 'profiles', 'versions'])

function toPathKey(p: string): string {
  const normalized = resolve(p)
  return process.platform === 'win32' || process.platform === 'darwin'
    ? normalized.toLowerCase()
    : normalized
}

async function scanSubfolders(containerDir: string, seen: Set<string>, results: DiscoveredInstance[]) {
  if (!(await isDir(containerDir))) return
  let entries: string[]
  try {
    entries = await readdir(containerDir)
  } catch {
    return
  }
  await Promise.all(entries.map(async (entry) => {
    if (entry.startsWith('.') || IGNORED_FOLDERS.has(entry.toLowerCase())) return
    const subPath = join(containerDir, entry)
    const found = await inspectCandidateFolder(subPath)
    if (found) {
      const key = toPathKey(found.path)
      if (!seen.has(key)) {
        seen.add(key)
        results.push(found)
      }
    }
  }))
}

export async function scanLinkedDirectoryPath(rootPath: string): Promise<DiscoveredInstance[]> {
  const normalizedRoot = resolve(rootPath)
  if (!(await isDir(normalizedRoot))) return []

  const results: DiscoveredInstance[] = []
  const seen = new Set<string>()

  if (existsSync(join(normalizedRoot, 'instance.json'))) {
    const direct = await inspectCandidateFolder(normalizedRoot)
    if (direct) {
      seen.add(toPathKey(direct.path))
      results.push(direct)
      return results
    }
  }

  let rootEntries: string[] = []
  try {
    rootEntries = await readdir(normalizedRoot)
  } catch {
    return []
  }

  for (const entry of rootEntries) {
    if (CONTAINER_NAMES.has(entry.toLowerCase())) {
      const containerPath = join(normalizedRoot, entry)
      if (await isDir(containerPath)) {
        await scanSubfolders(containerPath, seen, results)
      }
    }
  }

  await scanSubfolders(normalizedRoot, seen, results)

  if (results.length === 0) {
    const standalone = await inspectCandidateFolder(normalizedRoot)
    if (standalone && !seen.has(toPathKey(standalone.path))) {
      seen.add(toPathKey(standalone.path))
      results.push(standalone)
    }
  }

  return results
}
