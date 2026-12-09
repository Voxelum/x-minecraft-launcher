import { existsSync, readFile } from 'fs-extra'
import { basename, dirname, join, sep } from 'path'
import { pathToFileURL } from 'url'
import { RuntimeVersions } from '../instance'
import { InstanceFile } from '../files'
import { getInstanceFiles } from '../files_discovery'
import { Logger } from '../internal_type'
import { CreateInstanceOptions } from '../create'

// Modrinth ids are 8-char base62. Validate user-supplied profile.json before
// trusting it (third-party exporters have been seen to inject paths).
const MODRINTH_ID_RE = /^[0-9A-Za-z]{8}$/
const isModrinthId = (v: unknown): v is string => typeof v === 'string' && MODRINTH_ID_RE.test(v)

/**
 * Modrinth project interface (simplified)
 */
export interface Project {
  id: string
  title: string
  description: string
  // Add other fields as needed
}

/**
 * Modrinth project version interface (simplified)
 */
export interface ProjectVersion {
  id: string
  project_id: string
  name: string
  files: Array<{
    hashes: { sha1: string; sha256: string }
    url: string
    filename: string
    primary: boolean
    size: number
  }>
  // Add other fields as needed
}

/**
 * Modrinth profile structure
 */
export interface ModrinthProfile {
  install_stage: 'installed' | string
  /**
   * Relative path like 'Aged'
   */
  path: string
  metadata: {
    name: string
    icon: string
    groups: string[]
    game_version: string
    /**
     * Loader type: 'fabric', 'forge', 'quilt', 'neoforge'
     */
    loader: string
    loader_version: {
      /**
       * Version ID like '0.14.21'
       */
      id: string
      /**
       * URL to loader metadata
       */
      url: string
      stable: boolean
    }
    linked_data?: {
      project_id: string
      version_id: string
      locked: boolean
    }
    date_created: string
    date_modified: string
    last_played: string
    submitted_time_played: number
    recent_time_played: number
  }
  /**
   * The modrinth version id for updates
   */
  modrinth_update_version: string

  /**
   * Project files indexed by relative path
   */
  projects: Record<
    string,
    {
      sha512: string
      disabled: boolean
      file_name: string
      metadata: {
        type: string
        project: Project
        version: ProjectVersion | string | null
        update_version: ProjectVersion | null
        incompatible: boolean
      }
    }
  >
}

/**
 * A profile row read from the Modrinth App `app.db` SQLite database.
 */
interface ModrinthDbInstance {
  path: string
  name: string
  iconPath?: string
  gameVersion: string
  loader: string
  loaderVersion?: string
  projectId?: string
  versionId?: string
}

/**
 * Locate the Modrinth App `app.db` for a given profile folder or app root.
 */
export function findModrinthAppDb(instanceOrRoot: string): string | undefined {
  for (const dir of [instanceOrRoot, dirname(dirname(instanceOrRoot))]) {
    const db = join(dir, 'app.db')
    if (existsSync(db)) return db
  }
  return undefined
}

async function openReadonly(dbPath: string) {
  const { DatabaseSync } = await import('node:sqlite')
  return new DatabaseSync(dbPath, { readOnly: true })
}

type Db = Awaited<ReturnType<typeof openReadonly>>

function hasTable(db: Db, name: string) {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)
}

/**
 * Read all profiles from `app.db`. Supports both the legacy `profiles` table and the
 * newer `instances` + `instance_content_sets` + `instance_links` layout.
 */
export async function readModrinthAppDb(dbPath: string): Promise<ModrinthDbInstance[]> {
  const db = await openReadonly(dbPath)
  try {
    const result = new Map<string, ModrinthDbInstance>()
    if (hasTable(db, 'profiles')) {
      const rows = db.prepare(
        'SELECT path, name, icon_path, game_version, mod_loader, mod_loader_version, linked_project_id, linked_version_id FROM profiles',
      ).all() as any[]
      for (const r of rows) {
        result.set(r.path, {
          path: r.path,
          name: r.name,
          iconPath: r.icon_path ?? undefined,
          gameVersion: r.game_version,
          loader: r.mod_loader,
          loaderVersion: r.mod_loader_version ?? undefined,
          projectId: r.linked_project_id ?? undefined,
          versionId: r.linked_version_id ?? undefined,
        })
      }
    }
    if (hasTable(db, 'instances') && hasTable(db, 'instance_content_sets')) {
      const hasLinks = hasTable(db, 'instance_links')
      const rows = db.prepare(
        hasLinks
          ? `SELECT i.path, i.name, i.icon_path, cs.game_version, cs.loader, cs.loader_version,
                    l.modrinth_project_id, l.modrinth_version_id
             FROM instances i
             JOIN instance_content_sets cs ON cs.id = i.applied_content_set_id
             LEFT JOIN instance_links l ON l.instance_id = i.id AND l.link_kind = 'modrinth_modpack'`
          : `SELECT i.path, i.name, i.icon_path, cs.game_version, cs.loader, cs.loader_version,
                    NULL AS modrinth_project_id, NULL AS modrinth_version_id
             FROM instances i
             JOIN instance_content_sets cs ON cs.id = i.applied_content_set_id`,
      ).all() as any[]
      for (const r of rows) {
        const prev = result.get(r.path)
        result.set(r.path, {
          path: r.path,
          name: r.name,
          iconPath: r.icon_path ?? undefined,
          gameVersion: r.game_version,
          loader: r.loader,
          loaderVersion: r.loader_version ?? undefined,
          projectId: r.modrinth_project_id ?? prev?.projectId ?? undefined,
          versionId: r.modrinth_version_id ?? prev?.versionId ?? undefined,
        })
      }
    }
    return [...result.values()]
  } finally {
    db.close()
  }
}

function dbInstanceToOptions(inst: ModrinthDbInstance, root: string): CreateInstanceOptions {
  let icon = ''
  if (inst.iconPath) {
    const url = new URL('http://launcher/media')
    url.searchParams.append('path', inst.iconPath.startsWith('/') || /^[A-Za-z]:/.test(inst.iconPath)
      ? inst.iconPath
      : join(root, 'profiles', inst.path, inst.iconPath))
    icon = url.toString()
  }
  const loader = inst.loader.toLowerCase()
  const v = inst.loaderVersion || undefined
  const options: CreateInstanceOptions = {
    name: inst.name,
    icon,
    runtime: {
      minecraft: inst.gameVersion,
      forge: loader === 'forge' ? v : undefined,
      fabricLoader: loader === 'fabric' ? v : undefined,
      quiltLoader: loader === 'quilt' ? v : undefined,
      neoForged: loader === 'neoforge' ? v : undefined,
    },
    resourcepacks: true,
    shaderpacks: true,
  }
  if (isModrinthId(inst.projectId) && isModrinthId(inst.versionId)) {
    options.upstream = {
      type: 'modrinth-modpack',
      projectId: inst.projectId,
      versionId: inst.versionId,
    }
  }
  return options
}

/**
 * Parse every profile of a Modrinth App root (the folder containing `profiles/`).
 * Uses `app.db` when present, and falls back to per-profile `profile.json` files.
 */
export async function parseModrinthRoot(root: string): Promise<Array<{ path: string; options: CreateInstanceOptions }>> {
  const profilesDir = join(root, 'profiles')
  const { readdir } = await import('fs-extra')
  const result: Array<{ path: string; options: CreateInstanceOptions }> = []
  const seen = new Set<string>()

  const dbPath = join(root, 'app.db')
  if (existsSync(dbPath)) {
    try {
      for (const inst of await readModrinthAppDb(dbPath)) {
        const instancePath = join(profilesDir, inst.path)
        if (!existsSync(instancePath)) continue
        seen.add(inst.path)
        result.push({ path: instancePath, options: dbInstanceToOptions(inst, root) })
      }
    } catch {
      // unreadable database, fall back to profile.json below
    }
  }

  for (const name of await readdir(profilesDir)) {
    if (seen.has(name)) continue
    const instancePath = join(profilesDir, name)
    if (!existsSync(join(instancePath, 'profile.json'))) continue
    try {
      result.push({ path: instancePath, options: await parseModrinthInstance(instancePath) })
    } catch {
      // skip broken profile
    }
  }
  return result
}

/**
 * Parse Modrinth instance configuration
 */
export async function parseModrinthInstance(instancePath: string): Promise<CreateInstanceOptions> {
  if (!existsSync(join(instancePath, 'profile.json'))) {
    // Newer Modrinth App versions keep metadata in app.db
    const root = dirname(dirname(instancePath))
    const dbPath = join(root, 'app.db')
    if (existsSync(dbPath)) {
      const name = basename(instancePath)
      const inst = (await readModrinthAppDb(dbPath)).find((i) => i.path === name)
      if (inst) return dbInstanceToOptions(inst, root)
    }
  }
  const data = await readFile(join(instancePath, 'profile.json'), 'utf-8')
  const modrinth = JSON.parse(data) as ModrinthProfile

  let icon = ''
  if (modrinth.metadata.icon) {
    const url = new URL('http://launcher/media')
    url.searchParams.append('path', modrinth.metadata.icon)
    icon = url.toString()
  }

  const options: CreateInstanceOptions = {
    name: modrinth.metadata.name,
    icon,
    runtime: {
      minecraft: modrinth.metadata.game_version,
      forge: modrinth.metadata.loader === 'forge' ? modrinth.metadata.loader_version.id : undefined,
      fabricLoader:
        modrinth.metadata.loader === 'fabric' ? modrinth.metadata.loader_version.id : undefined,
      quiltLoader:
        modrinth.metadata.loader === 'quilt' ? modrinth.metadata.loader_version.id : undefined,
      neoForged:
        modrinth.metadata.loader === 'neoforge' ? modrinth.metadata.loader_version.id : undefined,
    },
    resourcepacks: true,
    shaderpacks: true,
  }

  if (modrinth.metadata.linked_data && isModrinthId(modrinth.metadata.linked_data.project_id) && isModrinthId(modrinth.metadata.linked_data.version_id)) {
    options.upstream = {
      type: 'modrinth-modpack',
      projectId: modrinth.metadata.linked_data.project_id,
      versionId: modrinth.metadata.linked_data.version_id,
    }
  }

  return options
}

/**
 * Read file hashes and Modrinth project/version ids for a profile from `app.db`.
 */
async function readModrinthDbFiles(instancePath: string) {
  const map = new Map<string, { sha1?: string; projectId?: string; versionId?: string }>()
  const dbPath = join(dirname(dirname(instancePath)), 'app.db')
  if (!existsSync(dbPath)) return map
  let db: Db | undefined
  try {
    db = await openReadonly(dbPath)
    if (!hasTable(db, 'instances') || !hasTable(db, 'instance_files')) return map
    const rows = db.prepare(
      `SELECT f.relative_path, f.sha1, e.project_id, e.version_id
       FROM instances i
       JOIN instance_files f ON f.instance_id = i.id
       LEFT JOIN instance_content_entries e ON e.file_id = f.id
       WHERE i.path = ?`,
    ).all(basename(instancePath)) as any[]
    for (const r of rows) {
      map.set(String(r.relative_path).replace(/\\/g, '/'), {
        sha1: r.sha1 || undefined,
        projectId: r.project_id ?? undefined,
        versionId: r.version_id ?? undefined,
      })
    }
  } catch {
    // best effort
  } finally {
    db?.close()
  }
  return map
}

/**
 * Parse Modrinth instance files
 */
export async function parseModrinthInstanceFiles(
  instancePath: string,
  logger?: Logger,
): Promise<InstanceFile[]> {
  const files = await getInstanceFiles(instancePath, logger, (f) => {
    if (f === 'profile.json') return true
    return false
  })

  if (!existsSync(join(instancePath, 'profile.json'))) {
    const dbMeta = await readModrinthDbFiles(instancePath)
    for (const [file] of files) {
      const osPath = file.path.replace(/\//g, sep)
      file.downloads = [pathToFileURL(join(instancePath, osPath)).toString()]
      const meta = dbMeta.get(file.path)
      if (meta) {
        if (meta.sha1) file.hashes.sha1 = meta.sha1
        if (isModrinthId(meta.projectId) && isModrinthId(meta.versionId)) {
          file.modrinth = { projectId: meta.projectId, versionId: meta.versionId }
        }
      }
    }
    return files.map(([file]) => file)
  }

  const data = await readFile(join(instancePath, 'profile.json'), 'utf-8')
  const modrinth = JSON.parse(data) as ModrinthProfile

  for (const [file] of files) {
    const osPath = file.path.replace(/\//g, sep)
    const existedProject = modrinth.projects[file.path] || modrinth.projects[osPath]
    file.downloads = [pathToFileURL(join(instancePath, osPath)).toString()]

    if (existedProject) {
      if (typeof existedProject.metadata.version !== 'string' && existedProject.metadata.version) {
        const existedFile = existedProject.metadata.version.files.find(
          (f) => f.hashes.sha256 === existedProject.sha512,
        )
        if (existedFile) {
          file.hashes.sha1 = existedFile.hashes.sha1
          if (isModrinthId(existedProject.metadata.project.id) && isModrinthId(existedProject.metadata.version.id)) {
            file.modrinth = {
              projectId: existedProject.metadata.project.id,
              versionId: existedProject.metadata.version.id,
            }
          }
          file.downloads.push(existedFile.url)
        }
      }
    }
  }

  return files.map(([file]) => file)
}
