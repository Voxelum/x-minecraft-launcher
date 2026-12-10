import {
  clearSkinRegion,
  convertSkinVariant,
  createBlankSkinLayer,
  createSkinProject,
  decodePng,
  deserializeSkinProject,
  encodeSkinProjectPng,
  findSkinLayer,
  flattenSkinProject,
  inspectSkinPartGrid,
  mirrorSkinLimb,
  paintSkinParts,
  renderSkinSheetPreviewPng,
  serializeSkinProject,
  SKIN_HEIGHT,
  SKIN_WIDTH,
  type PixelOp,
  type SerializedSkinProject,
  type SkinBodyPart,
  type SkinFaceName,
  type SkinModelVariant,
  type SkinPaintTarget,
  type SkinPartLayer,
  type SkinProject,
  type SkinRect,
} from '@xmcl/model-studio'
import { applyPixelOps, paintSymbolGrid } from '@xmcl/model-studio'
import { ensureDir, pathExists, readdir, readJson, remove, writeFile, writeJson } from 'fs-extra'
import { join } from 'path'

export interface SkinProjectSummary {
  id: string
  name: string
  variant: SkinModelVariant
  layerCount: number
  layers: Array<{ id: string; name: string; visible: boolean; opacity: number }>
  updatedAt: number
}

function sanitizeSkinId(id: string): string {
  const clean = id.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-|-$/g, '')
  if (!clean || clean === '.' || clean === '..') {
    throw new Error(`Invalid skin project id: "${id}"`)
  }
  return clean
}

interface SkinUndoStack {
  undo: SerializedSkinProject[]
  redo: SerializedSkinProject[]
}

const MAX_UNDO_DEPTH = 20

/**
 * Manages persisted multi-layer AI Player Skin projects under `<appData>/agent-control/skin-studio/`
 * supporting both Classic (Steve 4px arms) and Slim (Alex 3px arms) models, named composite layers,
 * undo/redo snapshots, and PNG flattening for Local Closet saving & account upload.
 */
export class SkinStudioStore {
  private readonly history = new Map<string, SkinUndoStack>()

  constructor(private readonly rootDir: string) {}

  private projectFile(id: string): string {
    return join(this.rootDir, `${sanitizeSkinId(id)}.json`)
  }

  private getStack(id: string): SkinUndoStack {
    const key = sanitizeSkinId(id)
    let stack = this.history.get(key)
    if (!stack) {
      stack = { undo: [], redo: [] }
      this.history.set(key, stack)
    }
    return stack
  }

  private pushUndo(project: SkinProject): void {
    const stack = this.getStack(project.id)
    stack.undo.push(serializeSkinProject(project))
    if (stack.undo.length > MAX_UNDO_DEPTH) stack.undo.shift()
    stack.redo = []
  }

  async list(): Promise<SkinProjectSummary[]> {
    if (!await pathExists(this.rootDir)) return []
    const files = await readdir(this.rootDir).catch(() => [] as string[])
    const out: SkinProjectSummary[] = []
    for (const file of files) {
      if (!file.endsWith('.json')) continue
      try {
        const data = await readJson(join(this.rootDir, file)) as SerializedSkinProject
        out.push({
          id: data.id,
          name: data.name || data.id,
          variant: data.variant === 'slim' ? 'slim' : 'classic',
          layerCount: data.layers?.length ?? 0,
          layers: (data.layers ?? []).map(l => ({
            id: l.id,
            name: l.name,
            visible: l.visible,
            opacity: l.opacity,
          })),
          updatedAt: data.updatedAt ?? 0,
        })
      } catch {
        // Ignore corrupt project files
      }
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt)
  }

  async load(id: string): Promise<SkinProject> {
    const file = this.projectFile(id)
    if (!await pathExists(file)) {
      throw new Error(`Skin project not found: "${id}"`)
    }
    const data = await readJson(file) as SerializedSkinProject
    return deserializeSkinProject(data)
  }

  async save(project: SkinProject): Promise<void> {
    project.updatedAt = Date.now()
    await ensureDir(this.rootDir)
    await writeJson(this.projectFile(project.id), serializeSkinProject(project), { spaces: 2 })
  }

  async create(options: {
    id: string
    name?: string
    variant?: SkinModelVariant
    description?: string
    initialPng?: Uint8Array
    layers?: Array<{ id: string; name?: string }>
    overwrite?: boolean
  }): Promise<SkinProject> {
    const id = sanitizeSkinId(options.id)
    const file = this.projectFile(id)
    if (!options.overwrite && await pathExists(file)) {
      throw new Error(`Skin project "${id}" already exists. Pass overwrite: true or choose another id.`)
    }
    const project = createSkinProject({ ...options, id })
    this.history.delete(id)
    await this.save(project)
    return project
  }

  async setMeta(id: string, patch: { name?: string; variant?: SkinModelVariant; description?: string }): Promise<SkinProject> {
    const project = await this.load(id)
    this.pushUndo(project)
    if (patch.name !== undefined) project.name = patch.name.trim() || project.name
    if (patch.variant !== undefined && patch.variant !== project.variant) {
      convertSkinVariant(project, patch.variant)
    }
    if (patch.description !== undefined) project.description = patch.description
    await this.save(project)
    return project
  }

  async remove(id: string): Promise<boolean> {
    const file = this.projectFile(id)
    if (!await pathExists(file)) return false
    await remove(file)
    this.history.delete(sanitizeSkinId(id))
    return true
  }

  async undo(id: string): Promise<SkinProject> {
    const stack = this.getStack(id)
    const prev = stack.undo.pop()
    if (!prev) throw new Error(`Nothing to undo for skin "${id}"`)
    const cur = await this.load(id)
    stack.redo.push(serializeSkinProject(cur))
    const restored = deserializeSkinProject(prev)
    await this.save(restored)
    return restored
  }

  async redo(id: string): Promise<SkinProject> {
    const stack = this.getStack(id)
    const next = stack.redo.pop()
    if (!next) throw new Error(`Nothing to redo for skin "${id}"`)
    const cur = await this.load(id)
    stack.undo.push(serializeSkinProject(cur))
    const restored = deserializeSkinProject(next)
    await this.save(restored)
    return restored
  }

  async manageLayer(
    id: string,
    op:
      | { action: 'add'; layerId: string; name?: string; index?: number; opacity?: number; initialPngBase64?: string }
      | { action: 'remove'; layerId: string }
      | { action: 'update'; layerId: string; name?: string; visible?: boolean; opacity?: number }
      | { action: 'reorder'; order: string[] }
      | { action: 'duplicate'; layerId: string; newLayerId: string; name?: string }
      | { action: 'merge_down'; layerId: string }
      | { action: 'flatten'; name?: string },
  ): Promise<SkinProject> {
    const project = await this.load(id)
    this.pushUndo(project)

    switch (op.action) {
      case 'add': {
        const lid = sanitizeSkinId(op.layerId)
        if (project.layers.some(l => l.id === lid)) {
          throw new Error(`Layer "${lid}" already exists in skin "${id}"`)
        }
        const layer = createBlankSkinLayer(lid, op.name ?? lid, op.opacity ?? 1)
        if (op.initialPngBase64) {
          const decoded = decodePng(new Uint8Array(Buffer.from(op.initialPngBase64, 'base64')))
          if (decoded.width !== SKIN_WIDTH || decoded.height !== SKIN_HEIGHT) {
            throw new Error(`Layer PNG must be 64x64 (got ${decoded.width}x${decoded.height})`)
          }
          layer.rgba = decoded.rgba
        }
        if (op.index !== undefined && op.index >= 0 && op.index <= project.layers.length) {
          project.layers.splice(op.index, 0, layer)
        } else {
          project.layers.push(layer)
        }
        break
      }
      case 'remove': {
        if (project.layers.length <= 1) {
          throw new Error('Cannot remove the last remaining layer of a skin project.')
        }
        const idx = project.layers.findIndex(l => l.id === op.layerId)
        if (idx < 0) throw new Error(`Layer not found: "${op.layerId}"`)
        project.layers.splice(idx, 1)
        break
      }
      case 'update': {
        const layer = findSkinLayer(project, op.layerId)
        if (op.name !== undefined) layer.name = op.name
        if (op.visible !== undefined) layer.visible = op.visible
        if (op.opacity !== undefined) layer.opacity = Math.max(0, Math.min(1, op.opacity))
        break
      }
      case 'reorder': {
        const byId = new Map(project.layers.map(l => [l.id, l]))
        const reordered = []
        for (const lid of op.order) {
          const l = byId.get(lid)
          if (!l) throw new Error(`Unknown layer id in order: "${lid}"`)
          reordered.push(l)
          byId.delete(lid)
        }
        for (const remaining of byId.values()) reordered.push(remaining)
        project.layers = reordered
        break
      }
      case 'duplicate': {
        const src = findSkinLayer(project, op.layerId)
        const newId = sanitizeSkinId(op.newLayerId)
        if (project.layers.some(l => l.id === newId)) {
          throw new Error(`Layer "${newId}" already exists`)
        }
        const copy = createBlankSkinLayer(newId, op.name ?? `${src.name} Copy`, src.opacity)
        copy.visible = src.visible
        copy.rgba = new Uint8Array(src.rgba)
        const idx = project.layers.indexOf(src)
        project.layers.splice(idx + 1, 0, copy)
        break
      }
      case 'merge_down': {
        const idx = project.layers.findIndex(l => l.id === op.layerId)
        if (idx <= 0) throw new Error(`Layer "${op.layerId}" cannot be merged down (must be above another layer)`)
        const upper = project.layers[idx]!
        const lower = project.layers[idx - 1]!
        const merged = flattenSkinProject({
          ...project,
          layers: [
            { ...lower, visible: true, opacity: 1 },
            { ...upper, visible: true },
          ],
        })
        lower.rgba = merged.rgba
        project.layers.splice(idx, 1)
        break
      }
      case 'flatten': {
        const flat = flattenSkinProject(project)
        const mergedLayer = createBlankSkinLayer('base', op.name ?? 'Flattened Skin', 1)
        mergedLayer.rgba = flat.rgba
        project.layers = [mergedLayer]
        break
      }
    }

    await this.save(project)
    return project
  }

  async editPixels(
    id: string,
    options: {
      layerId?: string
      paintParts?: SkinPaintTarget[]
      mirrorLimbs?: Array<{ limb: 'arm' | 'leg'; from?: 'right' | 'left'; partLayers?: SkinPartLayer[] }>
      clear?: Array<{ part?: SkinBodyPart; partLayer?: SkinPartLayer; faces?: Array<SkinFaceName | 'sides' | 'all'>; rect?: SkinRect }>
      grid?: { palette: Record<string, string>; rows: string[]; x?: number; y?: number; blend?: boolean }
      ops?: PixelOp[]
    },
  ): Promise<{
    project: SkinProject
    layerId: string
    paintedPixels: number
    paintedFaceCount: number
    previewPngBase64: string
    previewWidth: number
    previewHeight: number
    skinDataUrl: string
  }> {
    const project = await this.load(id)
    this.pushUndo(project)
    const layer = findSkinLayer(project, options.layerId)
    const tex = { width: SKIN_WIDTH, height: SKIN_HEIGHT, rgba: layer.rgba }

    let paintedPixels = 0
    let paintedFaceCount = 0

    if (options.clear) {
      for (const c of options.clear) {
        clearSkinRegion(project, { layerId: layer.id, ...c })
      }
    }

    if (options.paintParts && options.paintParts.length > 0) {
      const res = paintSkinParts(project, layer.id, options.paintParts)
      paintedPixels += res.paintedPixels
      paintedFaceCount += res.paintedFaceCount
    }

    if (options.grid) {
      const res = paintSymbolGrid(tex, options.grid)
      paintedPixels += res.paintedPixels
    }

    if (options.ops && options.ops.length > 0) {
      applyPixelOps(tex, options.ops)
    }

    if (options.mirrorLimbs) {
      for (const m of options.mirrorLimbs) {
        const res = mirrorSkinLimb(project, { layerId: layer.id, ...m })
        paintedPixels += res.copiedPixels
      }
    }

    await this.save(project)

    const preview = renderSkinSheetPreviewPng(project, true)
    const flatPng = encodeSkinProjectPng(project)
    return {
      project,
      layerId: layer.id,
      paintedPixels,
      paintedFaceCount,
      previewPngBase64: Buffer.from(preview.png).toString('base64'),
      previewWidth: preview.width,
      previewHeight: preview.height,
      skinDataUrl: `data:image/png;base64,${Buffer.from(flatPng).toString('base64')}`,
    }
  }

  async inspectPart(
    id: string,
    options: { part: SkinBodyPart; partLayer?: SkinPartLayer; face: SkinFaceName; layerId?: string },
  ) {
    const project = await this.load(id)
    return inspectSkinPartGrid(project, options)
  }

  async getFlattenedPng(id: string): Promise<{ project: SkinProject; png: Uint8Array; dataUrl: string }> {
    const project = await this.load(id)
    const png = encodeSkinProjectPng(project)
    return {
      project,
      png,
      dataUrl: `data:image/png;base64,${Buffer.from(png).toString('base64')}`,
    }
  }

  async writeTempPng(id: string): Promise<{ project: SkinProject; filePath: string; png: Uint8Array; dataUrl: string }> {
    const { project, png, dataUrl } = await this.getFlattenedPng(id)
    const exportDir = join(this.rootDir, 'exports')
    await ensureDir(exportDir)
    const filePath = join(exportDir, `${sanitizeSkinId(id)}.png`)
    await writeFile(filePath, Buffer.from(png))
    return { project, filePath, png, dataUrl }
  }
}
