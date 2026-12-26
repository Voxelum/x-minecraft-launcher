import { UserPluginEntry, UserPluginManifest } from '@xmcl/runtime-api'
import { pathExists, readFile, readdir, stat } from 'fs-extra'
import { basename, join, resolve, sep } from 'path'

export interface DiscoveredUserPlugin {
  entry: UserPluginEntry
  /** Absolute plugin folder path. */
  dir: string
  manifest: UserPluginManifest
  mainPath?: string
  rendererPath?: string
}

const PLUGIN_ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/i
const MAX_MANIFEST_SIZE = 1024 * 1024

export function isValidPluginId(id: string) {
  return PLUGIN_ID_PATTERN.test(id) && id !== '.' && id !== '..'
}

/**
 * Resolve a manifest relative file and make sure it never escapes the plugin
 * folder. Returns undefined for an invalid or missing file.
 */
export function resolvePluginFile(dir: string, file: string | undefined) {
  if (!file || typeof file !== 'string') return undefined
  const root = resolve(dir)
  const resolved = resolve(root, file)
  if (resolved !== root && !resolved.startsWith(root + sep)) return undefined
  return resolved
}

async function readManifest(dir: string): Promise<{ manifest: UserPluginManifest; error?: string }> {
  const manifestPath = join(dir, 'plugin.json')
  try {
    const info = await stat(manifestPath)
    if (!info.isFile()) {
      return { manifest: {}, error: 'plugin.json is not a file' }
    }
    if (info.size > MAX_MANIFEST_SIZE) {
      return { manifest: {}, error: 'plugin.json is too large' }
    }
    const text = await readFile(manifestPath, 'utf-8')
    const parsed = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { manifest: {}, error: 'plugin.json must be an object' }
    }
    return { manifest: parsed as UserPluginManifest }
  } catch (e) {
    return { manifest: {}, error: `Cannot read plugin.json: ${e instanceof Error ? e.message : String(e)}` }
  }
}

async function optionalFile(path: string | undefined) {
  if (!path) return false
  return stat(path).then((s) => s.isFile(), () => false)
}

/**
 * Scan the user plugin folder. Only folders that contain a `plugin.json` are
 * considered plugins; unrelated folders are ignored.
 */
export async function discoverUserPlugins(root: string): Promise<DiscoveredUserPlugin[]> {
  const dirents = await readdir(root, { withFileTypes: true }).catch(() => [])
  const discovered: DiscoveredUserPlugin[] = []
  const seen = new Set<string>()

  for (const dirent of dirents) {
    if (!dirent.isDirectory() && !dirent.isSymbolicLink()) continue
    const dir = join(root, dirent.name)
    const manifestPath = join(dir, 'plugin.json')
    if (!(await pathExists(manifestPath))) continue

    const { manifest, error: manifestError } = await readManifest(dir)
    const folder = dirent.name
    const rawId = typeof manifest.id === 'string' && manifest.id.trim() ? manifest.id.trim() : folder
    const id = rawId
    let error = manifestError

    if (!isValidPluginId(id)) {
      error = error ?? `Invalid plugin id "${id}". Use letters, digits, ".", "_" or "-".`
    }
    if (seen.has(id)) {
      error = `Duplicate plugin id "${id}". The plugin folder "${folder}" is ignored.`
    } else {
      seen.add(id)
    }

    const mainPath = resolvePluginFile(dir, manifest.main)
    const rendererPath = resolvePluginFile(dir, manifest.renderer)
    if (manifest.main && !mainPath) {
      error = error ?? 'The "main" entry points outside the plugin folder.'
    }
    if (manifest.renderer && !rendererPath) {
      error = error ?? 'The "renderer" entry points outside the plugin folder.'
    }

    const [hasMain, hasRenderer] = await Promise.all([
      optionalFile(mainPath),
      optionalFile(rendererPath),
    ])
    if (manifest.main && !hasMain && !error) {
      error = `The main entry "${manifest.main}" does not exist.`
    }
    if (manifest.renderer && !hasRenderer && !error) {
      error = `The renderer entry "${manifest.renderer}" does not exist.`
    }
    if (manifest.apiVersion !== undefined && manifest.apiVersion !== 1) {
      error = error ?? `Unsupported plugin apiVersion ${manifest.apiVersion}. The supported version is 1.`
    }

    const enabled = !(await pathExists(join(dir, '.disabled')))

    discovered.push({
      dir,
      manifest,
      mainPath: hasMain ? mainPath : undefined,
      rendererPath: hasRenderer ? rendererPath : undefined,
      entry: {
        id,
        name: typeof manifest.name === 'string' && manifest.name.trim() ? manifest.name : folder,
        version: typeof manifest.version === 'string' ? manifest.version : '0.0.0',
        description: typeof manifest.description === 'string' ? manifest.description : undefined,
        author: typeof manifest.author === 'string' ? manifest.author : undefined,
        folder,
        enabled,
        hasMain,
        hasRenderer,
        loaded: false,
        error,
      },
    })
  }

  discovered.sort((a, b) => a.entry.name.localeCompare(b.entry.name))
  return discovered
}

export function getPluginEntryFile(dir: string, file: string | undefined) {
  return resolvePluginFile(dir, file)
}

export function getPluginDisplayFile(dir: string, path: string) {
  const relative = path.slice(resolve(dir).length + 1)
  return `${basename(dir)}/${relative.split(sep).join('/')}`
}
