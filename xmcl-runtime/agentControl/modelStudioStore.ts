import {
  applyModelEditOps,
  applyPixelOps,
  autoPackModelUv,
  buildProjectTextureDataUrls,
  compileModelResourcePackFiles,
  createBlankTexture,
  createModelProject,
  decodePng,
  deserializeModelProject,
  encodePng,
  paintSymbolGrid,
  renderTexturePreviewPng,
  resolveFacePixelRect,
  resolveTextureVariable,
  serializeModelProject,
  textureToSymbolGrid,
  validateMcJavaModel,
  type DisplayPresetName,
  type McFaceDirection,
  type McJavaModel,
  type ModelEditOp,
  type ModelProject,
  type PixelOp,
  type SerializedModelProject,
  type StudioTexture,
} from '@xmcl/model-studio'
import { ensureDir, pathExists, readdir, readJson, remove, writeFile, writeJson } from 'fs-extra'
import { dirname, join } from 'path'

export interface ModelStudioSummary {
  id: string
  namespace: string
  modelPath: string
  description?: string
  elementCount: number
  textureKeys: string[]
  updatedAt: number
}

function sanitizeProjectId(id: string): string {
  const clean = id.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-|-$/g, '')
  if (!clean || clean === '.' || clean === '..') {
    throw new Error(`Invalid model project id: "${id}"`)
  }
  return clean
}

function sanitizePackName(name: string): string {
  const clean = name.trim().replace(/[<>:"/\\|?*]+/g, '_').replace(/^\.+/, '')
  if (!clean) throw new Error(`Invalid resource pack folder name: "${name}"`)
  return clean
}

interface ProjectUndoStack {
  undo: SerializedModelProject[]
  redo: SerializedModelProject[]
}

const MAX_UNDO_DEPTH = 20

/**
 * Manages persisted AI Model Studio projects under `<appData>/agent-control/model-studio/`
 * with undo/redo snapshots and direct export into Minecraft instance `resourcepacks/`.
 */
export class ModelStudioStore {
  private readonly history = new Map<string, ProjectUndoStack>()

  constructor(private readonly rootDir: string) {}

  private projectFile(id: string): string {
    return join(this.rootDir, `${sanitizeProjectId(id)}.json`)
  }

  private getStack(id: string): ProjectUndoStack {
    const key = sanitizeProjectId(id)
    let stack = this.history.get(key)
    if (!stack) {
      stack = { undo: [], redo: [] }
      this.history.set(key, stack)
    }
    return stack
  }

  private pushUndo(project: ModelProject): void {
    const stack = this.getStack(project.id)
    stack.undo.push(serializeModelProject(project))
    if (stack.undo.length > MAX_UNDO_DEPTH) stack.undo.shift()
    stack.redo = []
  }

  async list(): Promise<ModelStudioSummary[]> {
    if (!await pathExists(this.rootDir)) return []
    const files = await readdir(this.rootDir).catch(() => [] as string[])
    const summaries: ModelStudioSummary[] = []
    for (const file of files) {
      if (!file.endsWith('.json')) continue
      try {
        const data = await readJson(join(this.rootDir, file)) as SerializedModelProject
        summaries.push({
          id: data.id,
          namespace: data.namespace,
          modelPath: data.modelPath,
          description: data.description,
          elementCount: data.model?.elements?.length ?? 0,
          textureKeys: Object.keys(data.textures ?? {}),
          updatedAt: data.updatedAt ?? 0,
        })
      } catch {
        // Ignore corrupt project files
      }
    }
    return summaries.sort((a, b) => b.updatedAt - a.updatedAt)
  }

  async load(id: string): Promise<ModelProject> {
    const file = this.projectFile(id)
    if (!await pathExists(file)) {
      throw new Error(`Model project not found: "${id}"`)
    }
    const data = await readJson(file) as SerializedModelProject
    return deserializeModelProject(data)
  }

  async save(project: ModelProject): Promise<void> {
    project.updatedAt = Date.now()
    await ensureDir(this.rootDir)
    await writeJson(this.projectFile(project.id), serializeModelProject(project), { spaces: 2 })
  }

  async create(options: {
    id: string
    namespace?: string
    modelPath: string
    description?: string
    displayPreset?: DisplayPresetName
    textureSize?: number
    model?: McJavaModel
    overwrite?: boolean
  }): Promise<ModelProject> {
    const id = sanitizeProjectId(options.id)
    const file = this.projectFile(id)
    if (!options.overwrite && await pathExists(file)) {
      throw new Error(`Model project "${id}" already exists. Pass overwrite: true or choose a new id.`)
    }
    const project = createModelProject({ ...options, id })
    this.history.delete(id)
    await this.save(project)
    return project
  }

  async remove(id: string): Promise<boolean> {
    const file = this.projectFile(id)
    if (!await pathExists(file)) return false
    await remove(file)
    this.history.delete(sanitizeProjectId(id))
    return true
  }

  async edit(id: string, ops: ModelEditOp[], autoPackUv?: {
    textureKey?: string
    pixelsPerBlock?: number
    padding?: number
    resizeTexture?: boolean
    fillBackground?: string
  }): Promise<{
    project: ModelProject
    applied: number
    uvPack?: ReturnType<typeof autoPackModelUv>
    validation: ReturnType<typeof validateMcJavaModel>
  }> {
    const project = await this.load(id)
    this.pushUndo(project)
    const { applied } = applyModelEditOps(project.model, ops)

    let uvPack: ReturnType<typeof autoPackModelUv> | undefined
    if (autoPackUv) {
      uvPack = autoPackModelUv(project.model, {
        textureKey: autoPackUv.textureKey,
        pixelsPerBlock: autoPackUv.pixelsPerBlock,
        padding: autoPackUv.padding,
      })
      const texKey = uvPack.textureKey
      const resolvedRef = resolveTextureVariable(project.model, `#${texKey}`)
      if (resolvedRef && (autoPackUv.resizeTexture !== false || !project.textures[resolvedRef])) {
        const existing = project.textures[resolvedRef]
        if (!existing || existing.width !== uvPack.atlasWidth || existing.height !== uvPack.atlasHeight) {
          project.textures[resolvedRef] = createBlankTexture(
            uvPack.atlasWidth,
            uvPack.atlasHeight,
            autoPackUv.fillBackground,
          )
        }
      }
    }

    await this.save(project)
    const validation = validateMcJavaModel(project.model, {
      knownTextures: new Set(Object.keys(project.textures)),
    })
    return { project, applied, uvPack, validation }
  }

  async undo(id: string): Promise<ModelProject> {
    const stack = this.getStack(id)
    const prev = stack.undo.pop()
    if (!prev) throw new Error(`Nothing to undo for project "${id}"`)
    const current = await this.load(id)
    stack.redo.push(serializeModelProject(current))
    const restored = deserializeModelProject(prev)
    await this.save(restored)
    return restored
  }

  async redo(id: string): Promise<ModelProject> {
    const stack = this.getStack(id)
    const next = stack.redo.pop()
    if (!next) throw new Error(`Nothing to redo for project "${id}"`)
    const current = await this.load(id)
    stack.undo.push(serializeModelProject(current))
    const restored = deserializeModelProject(next)
    await this.save(restored)
    return restored
  }

  async editTexture(options: {
    id: string
    /** Texture variable key (e.g. `"0"` or `"#0"`) or concrete texture resource id (e.g. `"custom:item/sword"`) */
    texture?: string
    create?: { width: number; height: number; fill?: string }
    importPngBase64?: string
    /** Target a specific element + face so drawing automatically maps into that face's UV pixel rect */
    faceTarget?: { element: string | number; face: McFaceDirection }
    /** Batch-paint multiple element/group faces in one atomic call without manually calculating UV atlas rects */
    paintFaces?: Array<{
      /** Element name, 0-based index, `"group:<name>"`, or `"*"` for all elements */
      target: string | number
      /** Face directions to paint (default: all 6 faces; shorthand `"sides"` = north/south/east/west) */
      faces?: Array<McFaceDirection | 'sides' | 'all'>
      grid?: { palette: Record<string, string>; rows: string[]; x?: number; y?: number; blend?: boolean; fitToClip?: boolean }
      ops?: PixelOp[]
    }>
    grid?: { palette: Record<string, string>; rows: string[]; x?: number; y?: number; blend?: boolean; fitToClip?: boolean }
    ops?: PixelOp[]
    mcmeta?: StudioTexture['mcmeta']
    inspectGrid?: boolean
  }): Promise<{
    textureRef: string
    width: number
    height: number
    targetRect?: { x: number; y: number; width: number; height: number }
    paintedPixels?: number
    paintedFaceCount?: number
    gridInspection?: ReturnType<typeof textureToSymbolGrid>
    previewPngBase64: string
    previewWidth: number
    previewHeight: number
  }> {
    const project = await this.load(options.id)
    this.pushUndo(project)

    // Resolve texture ref
    let textureRef = options.texture?.trim() || '#0'
    if (textureRef.startsWith('#')) {
      const resolved = resolveTextureVariable(project.model, textureRef)
      if (!resolved) {
        const key = textureRef.slice(1)
        const fallbackRef = `${project.namespace}:${project.modelPath}`
        project.model.textures = { ...project.model.textures, [key]: fallbackRef }
        textureRef = fallbackRef
      } else {
        textureRef = resolved
      }
    } else if (!textureRef.includes(':') && project.model.textures?.[textureRef]) {
      textureRef = resolveTextureVariable(project.model, `#${textureRef}`) ?? textureRef
    }

    if (options.importPngBase64) {
      const decoded = decodePng(new Uint8Array(Buffer.from(options.importPngBase64, 'base64')))
      project.textures[textureRef] = {
        width: decoded.width,
        height: decoded.height,
        rgba: decoded.rgba,
        mcmeta: project.textures[textureRef]?.mcmeta,
      }
    } else if (options.create) {
      project.textures[textureRef] = createBlankTexture(options.create.width, options.create.height, options.create.fill)
    }

    let tex = project.textures[textureRef]
    if (!tex) {
      tex = createBlankTexture(16, 16)
      project.textures[textureRef] = tex
    }

    let targetRect: { x: number; y: number; width: number; height: number } | undefined
    if (options.faceTarget) {
      const elements = project.model.elements ?? []
      const el = typeof options.faceTarget.element === 'number'
        ? elements[options.faceTarget.element]
        : elements.find(e => e.name === options.faceTarget!.element)
      if (!el) throw new Error(`Element not found for faceTarget: ${String(options.faceTarget.element)}`)
      targetRect = resolveFacePixelRect(el, options.faceTarget.face, tex.width, tex.height)
    }

    let paintedPixels = 0
    if (options.grid) {
      const res = paintSymbolGrid(tex, {
        palette: options.grid.palette,
        rows: options.grid.rows,
        x: options.grid.x,
        y: options.grid.y,
        clip: targetRect,
        fitToClip: options.grid.fitToClip ?? Boolean(targetRect),
        blend: options.grid.blend,
      })
      paintedPixels += res.paintedPixels
    }

    if (options.ops && options.ops.length > 0) {
      applyPixelOps(tex, options.ops, targetRect)
    }

    let paintedFaceCount = 0
    if (options.paintFaces && options.paintFaces.length > 0) {
      const elements = project.model.elements ?? []
      const ALL_FACE_DIRS: McFaceDirection[] = ['north', 'south', 'east', 'west', 'up', 'down']
      const SIDE_FACE_DIRS: McFaceDirection[] = ['north', 'south', 'east', 'west']

      const resolveTargets = (target: string | number) => {
        if (typeof target === 'number') {
          const el = elements[target]
          return el ? [el] : []
        }
        if (target === '*' || target === 'all') return elements
        if (target.startsWith('group:')) {
          const g = target.slice('group:'.length)
          return elements.filter(e => e.group === g)
        }
        const exact = elements.filter(e => e.name === target)
        if (exact.length > 0) return exact
        return elements.filter(e => e.group === target)
      }

      const expandFaces = (rawFaces?: Array<McFaceDirection | 'sides' | 'all'>): McFaceDirection[] => {
        if (!rawFaces || rawFaces.length === 0) return ALL_FACE_DIRS
        const set = new Set<McFaceDirection>()
        for (const f of rawFaces) {
          if (f === 'all') ALL_FACE_DIRS.forEach(d => set.add(d))
          else if (f === 'sides') SIDE_FACE_DIRS.forEach(d => set.add(d))
          else set.add(f)
        }
        return [...set]
      }

      for (const entry of options.paintFaces) {
        const matched = resolveTargets(entry.target)
        if (matched.length === 0) {
          throw new Error(`No elements matched paintFaces target: "${String(entry.target)}"`)
        }
        const faces = expandFaces(entry.faces)
        for (const el of matched) {
          for (const dir of faces) {
            if (!el.faces?.[dir]) continue
            const rect = resolveFacePixelRect(el, dir, tex.width, tex.height)
            if (entry.grid) {
              const res = paintSymbolGrid(tex, {
                palette: entry.grid.palette,
                rows: entry.grid.rows,
                x: entry.grid.x,
                y: entry.grid.y,
                clip: rect,
                fitToClip: entry.grid.fitToClip ?? true,
                blend: entry.grid.blend,
              })
              paintedPixels += res.paintedPixels
            }
            if (entry.ops && entry.ops.length > 0) {
              applyPixelOps(tex, entry.ops, rect)
            }
            paintedFaceCount++
          }
        }
      }
    }

    if (options.mcmeta !== undefined) {
      tex.mcmeta = options.mcmeta
    }

    await this.save(project)

    // Collect UV rects on this texture for preview overlay
    const uvRects: Array<{ x: number; y: number; width: number; height: number }> = []
    for (const el of project.model.elements ?? []) {
      for (const [dir, face] of Object.entries(el.faces)) {
        if (!face) continue
        if (resolveTextureVariable(project.model, face.texture) === textureRef) {
          uvRects.push(resolveFacePixelRect(el, dir as McFaceDirection, tex.width, tex.height))
        }
      }
    }

    const preview = renderTexturePreviewPng(tex, {
      uvRects: uvRects.length > 0 ? uvRects : undefined,
      showPixelGrid: true,
    })

    return {
      textureRef,
      width: tex.width,
      height: tex.height,
      targetRect,
      paintedPixels: paintedPixels > 0 ? paintedPixels : undefined,
      paintedFaceCount: paintedFaceCount > 0 ? paintedFaceCount : undefined,
      gridInspection: options.inspectGrid ? textureToSymbolGrid(tex, targetRect) : undefined,
      previewPngBase64: Buffer.from(preview.png).toString('base64'),
      previewWidth: preview.width,
      previewHeight: preview.height,
    }
  }

  async getRenderPayload(id: string): Promise<{
    project: ModelProject
    textureDataUrls: Record<string, string>
    uvMapPreview?: { pngBase64: string; width: number; height: number; textureRef: string }
  }> {
    const project = await this.load(id)
    const textureDataUrls = buildProjectTextureDataUrls(project)

    let uvMapPreview: { pngBase64: string; width: number; height: number; textureRef: string } | undefined
    const primaryRef = resolveTextureVariable(project.model, '#0') ?? Object.keys(project.textures)[0]
    if (primaryRef && project.textures[primaryRef]) {
      const tex = project.textures[primaryRef]!
      const uvRects: Array<{ x: number; y: number; width: number; height: number }> = []
      for (const el of project.model.elements ?? []) {
        for (const [dir, face] of Object.entries(el.faces)) {
          if (!face) continue
          if (resolveTextureVariable(project.model, face.texture) === primaryRef) {
            uvRects.push(resolveFacePixelRect(el, dir as McFaceDirection, tex.width, tex.height))
          }
        }
      }
      const preview = renderTexturePreviewPng(tex, { uvRects, showPixelGrid: true })
      uvMapPreview = {
        pngBase64: Buffer.from(preview.png).toString('base64'),
        width: preview.width,
        height: preview.height,
        textureRef: primaryRef,
      }
    }

    return { project, textureDataUrls, uvMapPreview }
  }

  async exportToResourcePack(options: {
    id: string
    instanceRoot: string
    packName?: string
    minecraftVersion?: string
    packDescription?: string
    itemDefinitionId?: string
    keepElementNames?: boolean
  }): Promise<{
    packName: string
    packDir: string
    filesWritten: string[]
    modelResourceId: string
    giveCommand?: string
    validation: ReturnType<typeof validateMcJavaModel>
  }> {
    const project = await this.load(options.id)
    const packName = sanitizePackName(options.packName || `xmcl-${project.id}`)
    const packDir = join(options.instanceRoot, 'resourcepacks', packName)
    const compiled = compileModelResourcePackFiles(project, {
      minecraftVersion: options.minecraftVersion,
      packDescription: options.packDescription,
      itemDefinitionId: options.itemDefinitionId,
      keepElementNames: options.keepElementNames,
    })

    const filesWritten: string[] = []
    for (const file of compiled.files) {
      const dest = join(packDir, file.path)
      await ensureDir(dirname(dest))
      if (typeof file.content === 'string') {
        await writeFile(dest, file.content, 'utf8')
      } else {
        await writeFile(dest, Buffer.from(file.content))
      }
      filesWritten.push(file.path)
    }

    // Also ensure pack.png exists using primary texture if missing
    const packIconPath = join(packDir, 'pack.png')
    const primaryTex = Object.values(project.textures)[0]
    if (primaryTex && !await pathExists(packIconPath)) {
      const iconPng = encodePng(primaryTex.width, primaryTex.height, primaryTex.rgba)
      await writeFile(packIconPath, Buffer.from(iconPng))
      filesWritten.push('pack.png')
    }

    return {
      packName,
      packDir,
      filesWritten,
      modelResourceId: compiled.modelResourceId,
      giveCommand: compiled.giveCommand,
      validation: compiled.validation,
    }
  }
}
