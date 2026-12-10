import {
  createDatapackProject,
  scaffoldCustomBlock,
  scaffoldCustomItem,
  scaffoldWorldgenStructure,
  validateDatapack,
  type DatapackProject,
  type DatapackValidationResult,
  type ScaffoldCustomBlockOptions,
  type ScaffoldCustomItemOptions,
  type ScaffoldWorldgenStructureOptions,
} from '@xmcl/model-studio'
import { deserialize, serialize, setPrototypeOf, TagType } from '@xmcl/nbt'
import { ensureDir, pathExists, readdir, readFile, readJson, remove, stat, writeFile, writeJson } from 'fs-extra'
import { dirname, join, relative, resolve } from 'path'

export interface DatapackProjectSummary {
  id: string
  namespace: string
  minecraftVersion: string
  description?: string
  fileCount: number
  updatedAt: number
}

interface DatapackMetaFile {
  id: string
  namespace: string
  minecraftVersion: string
  description?: string
  updatedAt: number
}

const META_FILENAME = '.xmcl-datapack.json'

function sanitizeId(id: string): string {
  const clean = id.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-|-$/g, '')
  if (!clean || clean === '.' || clean === '..') {
    throw new Error(`Invalid datapack project id: "${id}"`)
  }
  return clean
}

function sanitizePackName(name: string): string {
  const clean = name.trim().replace(/[<>:"/\\|?*]+/g, '_').replace(/^\.+/, '')
  if (!clean) throw new Error(`Invalid datapack folder name: "${name}"`)
  return clean
}

function normalizePackRelPath(rawPath: string): string {
  const norm = rawPath.replace(/\\/g, '/').replace(/^\/+/, '').trim()
  if (!norm || norm.includes('..') || norm === META_FILENAME) {
    throw new Error(`Invalid datapack file path: "${rawPath}"`)
  }
  return norm
}

async function collectFilesRecursive(rootDir: string, currentDir = rootDir): Promise<Record<string, string | Uint8Array>> {
  const out: Record<string, string | Uint8Array> = {}
  if (!await pathExists(currentDir)) return out
  const entries = await readdir(currentDir).catch(() => [] as string[])
  for (const name of entries) {
    if (name === META_FILENAME || name.startsWith('.DS_Store')) continue
    const full = join(currentDir, name)
    const st = await stat(full).catch(() => undefined)
    if (!st) continue
    if (st.isDirectory()) {
      Object.assign(out, await collectFilesRecursive(rootDir, full))
    } else {
      const rel = relative(rootDir, full).replace(/\\/g, '/')
      if (rel.endsWith('.nbt') || rel.endsWith('.png') || rel.endsWith('.ogg')) {
        out[rel] = new Uint8Array(await readFile(full))
      } else {
        out[rel] = await readFile(full, 'utf8')
      }
    }
  }
  return out
}

/**
 * Enable a folder datapack (`file/<packName>`) inside a Minecraft world's `level.dat` NBT
 * (`Data.DataPacks.Enabled` / `Disabled`). Returns `true` if `level.dat` was updated.
 */
export async function enableDatapackInLevelDat(saveDir: string, packName: string): Promise<boolean> {
  const levelDatPath = join(saveDir, 'level.dat')
  if (!await pathExists(levelDatPath)) return false
  const raw = await readFile(levelDatPath)
  const parsed = await deserialize(raw, { compressed: 'gzip' }) as any
  const data = parsed?.Data
  if (!data || typeof data !== 'object') return false

  const entryName = `file/${packName}`
  if (!data.DataPacks || typeof data.DataPacks !== 'object') {
    const dpCompound = { Enabled: ['vanilla'], Disabled: [] as string[] }
    setPrototypeOf(dpCompound, { Enabled: [TagType.String], Disabled: [TagType.String] } as any)
    data.DataPacks = dpCompound
  }
  const enabled: string[] = Array.isArray(data.DataPacks.Enabled) ? data.DataPacks.Enabled : ['vanilla']
  const disabled: string[] = Array.isArray(data.DataPacks.Disabled) ? data.DataPacks.Disabled : []
  if (!enabled.includes(entryName)) {
    enabled.push(entryName)
  }
  data.DataPacks.Enabled = enabled
  data.DataPacks.Disabled = disabled.filter(item => item !== entryName)

  const outBytes = await serialize(parsed, { compressed: 'gzip' })
  await writeFile(levelDatPath, outBytes)
  return true
}

/**
 * Persists AI Data Pack projects directly as clean folder trees under `<appData>/agent-control/datapack-studio/<id>/`.
 */
export class DatapackStudioStore {
  constructor(private readonly rootDir: string) {}

  private projectDir(id: string): string {
    return join(this.rootDir, sanitizeId(id))
  }

  private metaPath(id: string): string {
    return join(this.projectDir(id), META_FILENAME)
  }

  async list(): Promise<DatapackProjectSummary[]> {
    if (!await pathExists(this.rootDir)) return []
    const entries = await readdir(this.rootDir).catch(() => [] as string[])
    const out: DatapackProjectSummary[] = []
    for (const entry of entries) {
      const dir = join(this.rootDir, entry)
      const st = await stat(dir).catch(() => undefined)
      if (!st?.isDirectory()) continue
      const meta = await readJson(join(dir, META_FILENAME)).catch(() => undefined) as DatapackMetaFile | undefined
      const files = await collectFilesRecursive(dir)
      out.push({
        id: meta?.id ?? entry,
        namespace: meta?.namespace ?? 'custom',
        minecraftVersion: meta?.minecraftVersion ?? '1.21.4',
        description: meta?.description,
        fileCount: Object.keys(files).length,
        updatedAt: meta?.updatedAt ?? st.mtimeMs,
      })
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt)
  }

  async load(id: string): Promise<DatapackProject> {
    const dir = this.projectDir(id)
    if (!await pathExists(dir)) {
      throw new Error(`Datapack project not found: "${id}"`)
    }
    const meta = await readJson(this.metaPath(id)).catch(() => undefined) as DatapackMetaFile | undefined
    const files = await collectFilesRecursive(dir)
    return {
      id: meta?.id ?? sanitizeId(id),
      namespace: meta?.namespace ?? 'custom',
      minecraftVersion: meta?.minecraftVersion ?? '1.21.4',
      description: meta?.description,
      files,
      updatedAt: meta?.updatedAt ?? Date.now(),
    }
  }

  async save(project: DatapackProject): Promise<void> {
    const dir = this.projectDir(project.id)
    await ensureDir(dir)
    project.updatedAt = Date.now()
    const meta: DatapackMetaFile = {
      id: project.id,
      namespace: project.namespace,
      minecraftVersion: project.minecraftVersion,
      description: project.description,
      updatedAt: project.updatedAt,
    }
    await writeJson(this.metaPath(project.id), meta, { spaces: 2 })

    for (const [relPath, content] of Object.entries(project.files)) {
      const safeRel = normalizePackRelPath(relPath)
      const dest = resolve(dir, safeRel)
      if (!dest.startsWith(`${resolve(dir)}/`)) {
        throw new Error(`Path escapes datapack root: "${relPath}"`)
      }
      await ensureDir(dirname(dest))
      if (typeof content === 'string') {
        await writeFile(dest, content, 'utf8')
      } else {
        await writeFile(dest, Buffer.from(content))
      }
    }
  }

  async create(options: {
    id: string
    namespace?: string
    minecraftVersion?: string
    description?: string
    overwrite?: boolean
  }): Promise<DatapackProject> {
    const id = sanitizeId(options.id)
    const dir = this.projectDir(id)
    if (await pathExists(dir)) {
      if (!options.overwrite) {
        throw new Error(`Datapack project "${id}" already exists. Pass overwrite: true or choose a new id.`)
      }
      await remove(dir)
    }
    const project = createDatapackProject({ ...options, id })
    await this.save(project)
    return project
  }

  async remove(id: string): Promise<boolean> {
    const dir = this.projectDir(id)
    if (!await pathExists(dir)) return false
    await remove(dir)
    return true
  }

  async readFile(id: string, relPath: string): Promise<{ path: string; kind: 'text' | 'binary'; content?: string; byteLength: number }> {
    const project = await this.load(id)
    const safeRel = normalizePackRelPath(relPath)
    const val = project.files[safeRel]
    if (val === undefined) {
      throw new Error(`File not found in datapack "${id}": ${safeRel}`)
    }
    if (typeof val === 'string') {
      return { path: safeRel, kind: 'text', content: val, byteLength: Buffer.byteLength(val, 'utf8') }
    }
    return { path: safeRel, kind: 'binary', byteLength: val.byteLength }
  }

  async writeFiles(id: string, files: Record<string, string | null>): Promise<{
    written: string[]
    deleted: string[]
    validation: DatapackValidationResult
  }> {
    const project = await this.load(id)
    const dir = this.projectDir(project.id)
    const written: string[] = []
    const deleted: string[] = []

    for (const [rawPath, content] of Object.entries(files)) {
      const safeRel = normalizePackRelPath(rawPath)
      const dest = resolve(dir, safeRel)
      if (!dest.startsWith(`${resolve(dir)}/`)) {
        throw new Error(`Path escapes datapack root: "${rawPath}"`)
      }
      if (content === null) {
        delete project.files[safeRel]
        await remove(dest).catch(() => {})
        deleted.push(safeRel)
      } else {
        project.files[safeRel] = content
        written.push(safeRel)
      }
    }

    await this.save(project)
    return {
      written,
      deleted,
      validation: validateDatapack(project),
    }
  }

  async scaffoldItem(id: string, options: ScaffoldCustomItemOptions) {
    const project = await this.load(id)
    const res = scaffoldCustomItem(project, options)
    await this.save(project)
    return { ...res, validation: validateDatapack(project) }
  }

  async scaffoldBlock(id: string, options: ScaffoldCustomBlockOptions) {
    const project = await this.load(id)
    const res = scaffoldCustomBlock(project, options)
    await this.save(project)
    return { ...res, validation: validateDatapack(project) }
  }

  async scaffoldStructure(id: string, options: ScaffoldWorldgenStructureOptions) {
    const project = await this.load(id)
    const res = await scaffoldWorldgenStructure(project, options)
    await this.save(project)
    return { ...res, validation: validateDatapack(project) }
  }

  async validate(id: string, knownResourcePackItems?: Set<string>): Promise<DatapackValidationResult> {
    const project = await this.load(id)
    return validateDatapack(project, { knownResourcePackItems })
  }

  async exportToInstance(options: {
    id: string
    instanceRoot: string
    packName?: string
    /** World save folder name under `<instance>/saves/`. If omitted, exports to global `<instance>/datapacks/`. */
    saveName?: string
    /** When exporting into a world save, also enable `file/<packName>` in `level.dat`. Default `true`. */
    enableInSave?: boolean
  }): Promise<{
    packName: string
    packDir: string
    filesWritten: string[]
    enabledInLevelDat: boolean
    validation: DatapackValidationResult
  }> {
    const project = await this.load(options.id)
    const packName = sanitizePackName(options.packName || `xmcl-${project.id}`)
    const validation = validateDatapack(project)

    let packDir: string
    let saveDir: string | undefined
    if (options.saveName) {
      if (options.saveName.includes('..') || options.saveName.includes('/') || options.saveName.includes('\\')) {
        throw new Error(`Invalid saveName: "${options.saveName}"`)
      }
      saveDir = join(options.instanceRoot, 'saves', options.saveName)
      packDir = join(saveDir, 'datapacks', packName)
    } else {
      packDir = join(options.instanceRoot, 'datapacks', packName)
    }

    const filesWritten: string[] = []
    for (const [relPath, content] of Object.entries(project.files)) {
      const safeRel = normalizePackRelPath(relPath)
      const dest = join(packDir, safeRel)
      await ensureDir(dirname(dest))
      if (typeof content === 'string') {
        await writeFile(dest, content, 'utf8')
      } else {
        await writeFile(dest, Buffer.from(content))
      }
      filesWritten.push(safeRel)
    }

    let enabledInLevelDat = false
    if (saveDir && options.enableInSave !== false) {
      enabledInLevelDat = await enableDatapackInLevelDat(saveDir, packName).catch(() => false)
    }

    return {
      packName,
      packDir,
      filesWritten,
      enabledInLevelDat,
      validation,
    }
  }
}
