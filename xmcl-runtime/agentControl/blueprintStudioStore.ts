import {
  createEmptyBlueprint,
  extractBlueprintCustomModels,
  extractBlueprintVoxels,
  inspectBlueprintSlice,
  runVoxelVmScript,
  VoxelBuilder,
  type BlockSpec,
  type VmScriptExecutionResult,
} from '@xmcl/model-studio'
import {
  BlueprintFormat,
  extensionForFormat,
  getBlockCount,
  getMaterialList,
  readBlueprint,
  writeBlueprint,
  type Blueprint,
} from '@xmcl/schematic'
import { ensureDir, pathExists, readdir, readFile, remove, stat, writeFile } from 'fs-extra'
import { basename, join } from 'path'

export interface BlueprintProjectSummary {
  id: string
  name?: string
  size: { x: number; y: number; z: number }
  blockCount: number
  paletteSize: number
  updatedAt: number
}

function sanitizeId(id: string): string {
  const clean = id.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-|-$/g, '')
  if (!clean || clean === '.' || clean === '..') {
    throw new Error(`Invalid blueprint project id: "${id}"`)
  }
  return clean
}

function sanitizeFileName(name: string): string {
  const clean = name.trim().replace(/[<>:"/\\|?*]+/g, '_').replace(/^\.+/, '')
  if (!clean) throw new Error(`Invalid file name: "${name}"`)
  return clean
}

interface BlueprintUndoStack {
  undo: Uint8Array[]
  redo: Uint8Array[]
}

const MAX_UNDO_DEPTH = 15

/**
 * Manages persisted AI Voxel / Blueprint projects under `<appData>/agent-control/blueprint-studio/`
 * stored natively as `.litematic` files with undo/redo support and direct export to `.litematic`,
 * `.schem`, `.nbt` (vanilla structure / world save structure), and `.json` (Building Gadgets).
 */
export class BlueprintStudioStore {
  private readonly history = new Map<string, BlueprintUndoStack>()

  constructor(private readonly rootDir: string) {}

  private projectFile(id: string): string {
    return join(this.rootDir, `${sanitizeId(id)}.litematic`)
  }

  private getStack(id: string): BlueprintUndoStack {
    const key = sanitizeId(id)
    let stack = this.history.get(key)
    if (!stack) {
      stack = { undo: [], redo: [] }
      this.history.set(key, stack)
    }
    return stack
  }

  private async pushUndo(id: string, bp: Blueprint): Promise<void> {
    const stack = this.getStack(id)
    const bytes = await writeBlueprint(bp, BlueprintFormat.Litematic)
    stack.undo.push(bytes)
    if (stack.undo.length > MAX_UNDO_DEPTH) stack.undo.shift()
    stack.redo = []
  }

  async list(): Promise<BlueprintProjectSummary[]> {
    if (!await pathExists(this.rootDir)) return []
    const files = await readdir(this.rootDir).catch(() => [] as string[])
    const out: BlueprintProjectSummary[] = []
    for (const file of files) {
      if (!file.endsWith('.litematic')) continue
      const full = join(this.rootDir, file)
      try {
        const [raw, st] = await Promise.all([readFile(full), stat(full)])
        const bp = await readBlueprint(raw, file)
        out.push({
          id: file.slice(0, -'.litematic'.length),
          name: bp.name,
          size: bp.size,
          blockCount: getBlockCount(bp),
          paletteSize: bp.palette.length,
          updatedAt: st.mtimeMs,
        })
      } catch {
        // Ignore corrupt files
      }
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt)
  }

  async load(id: string): Promise<Blueprint> {
    const file = this.projectFile(id)
    if (!await pathExists(file)) {
      throw new Error(`Blueprint project not found: "${id}"`)
    }
    const raw = await readFile(file)
    return readBlueprint(raw, file)
  }

  async save(id: string, bp: Blueprint): Promise<void> {
    await ensureDir(this.rootDir)
    const bytes = await writeBlueprint(bp, BlueprintFormat.Litematic)
    await writeFile(this.projectFile(id), Buffer.from(bytes))
  }

  async create(options: {
    id: string
    size: { x: number; y: number; z: number }
    name?: string
    description?: string
    overwrite?: boolean
  }): Promise<Blueprint> {
    const id = sanitizeId(options.id)
    const file = this.projectFile(id)
    if (!options.overwrite && await pathExists(file)) {
      throw new Error(`Blueprint project "${id}" already exists. Pass overwrite: true or choose another id.`)
    }
    const bp = createEmptyBlueprint({
      size: options.size,
      name: options.name ?? id,
      description: options.description,
      format: BlueprintFormat.Litematic,
    })
    this.history.delete(id)
    await this.save(id, bp)
    return bp
  }

  async importFile(options: {
    id: string
    filePath: string
    overwrite?: boolean
  }): Promise<Blueprint> {
    const id = sanitizeId(options.id)
    const dest = this.projectFile(id)
    if (!options.overwrite && await pathExists(dest)) {
      throw new Error(`Blueprint project "${id}" already exists. Pass overwrite: true or choose another id.`)
    }
    if (!await pathExists(options.filePath)) {
      throw new Error(`Source blueprint file not found: ${options.filePath}`)
    }
    const raw = await readFile(options.filePath)
    const bp = await readBlueprint(raw, basename(options.filePath))
    this.history.delete(id)
    await this.save(id, bp)
    return bp
  }

  async remove(id: string): Promise<boolean> {
    const file = this.projectFile(id)
    if (!await pathExists(file)) return false
    await remove(file)
    this.history.delete(sanitizeId(id))
    return true
  }

  async undo(id: string): Promise<Blueprint> {
    const stack = this.getStack(id)
    const prev = stack.undo.pop()
    if (!prev) throw new Error(`Nothing to undo for blueprint "${id}"`)
    const cur = await this.load(id)
    stack.redo.push(await writeBlueprint(cur, BlueprintFormat.Litematic))
    const restored = await readBlueprint(prev, `${id}.litematic`)
    await this.save(id, restored)
    return restored
  }

  async redo(id: string): Promise<Blueprint> {
    const stack = this.getStack(id)
    const next = stack.redo.pop()
    if (!next) throw new Error(`Nothing to redo for blueprint "${id}"`)
    const cur = await this.load(id)
    stack.undo.push(await writeBlueprint(cur, BlueprintFormat.Litematic))
    const restored = await readBlueprint(next, `${id}.litematic`)
    await this.save(id, restored)
    return restored
  }

  async runScript(
    id: string,
    script: string,
    options?: { seed?: number; timeoutMs?: number; params?: Record<string, unknown> },
  ): Promise<{
    blueprint: Blueprint
    execution: VmScriptExecutionResult
    blockCount: number
    materials: ReturnType<typeof getMaterialList>
  }> {
    const bp = await this.load(id)
    await this.pushUndo(id, bp)
    const execution = runVoxelVmScript(bp, script, options)
    await this.save(id, bp)
    return {
      blueprint: bp,
      execution,
      blockCount: getBlockCount(bp),
      materials: getMaterialList(bp),
    }
  }

  async applyOps(
    id: string,
    ops: Array<
      | { op: 'set'; x: number; y: number; z: number; block: BlockSpec }
      | { op: 'fill'; x1: number; y1: number; z1: number; x2: number; y2: number; z2: number; block: BlockSpec; mode?: 'solid' | 'hollow' | 'walls' | 'outline' | 'keep' | 'replace'; replaceFilter?: string }
      | { op: 'line'; x1: number; y1: number; z1: number; x2: number; y2: number; z2: number; block: BlockSpec; thickness?: number }
      | { op: 'cylinder'; cx: number; y0: number; cz: number; radius: number; height: number; block: BlockSpec; hollow?: boolean }
      | { op: 'sphere'; cx: number; cy: number; cz: number; radius: number; block: BlockSpec; hollow?: boolean; dome?: boolean }
      | { op: 'gable_roof'; x1: number; baseY: number; z1: number; x2: number; z2: number; stairs: string; ridgeBlock?: BlockSpec; gableWall?: BlockSpec; ridgeAxis?: 'x' | 'z' }
      | { op: 'layer_grid'; y: number; palette: Record<string, BlockSpec | 'keep'>; rows: string[]; originX?: number; originZ?: number }
      | { op: 'replace'; from: string; to: BlockSpec; region?: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number } }
      | { op: 'copy_region'; src: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number }; dst: { x: number; y: number; z: number }; rotateY?: 0 | 90 | 180 | 270; mirror?: 'x' | 'z'; skipAir?: boolean }
      | { op: 'mirror_region'; src: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number }; axis: 'x' | 'z'; plane?: number; skipAir?: boolean }
      | { op: 'place_model'; x: number; y: number; z: number; modelId: string; rotationY?: number; scale?: number | [number, number, number]; baseItem?: string; solid?: boolean; lightLevel?: number }
    >,
    seed?: number,
  ): Promise<{
    blueprint: Blueprint
    applied: number
    blocksModified: number
    blockCount: number
    materials: ReturnType<typeof getMaterialList>
  }> {
    const bp = await this.load(id)
    await this.pushUndo(id, bp)
    const builder = new VoxelBuilder(bp, seed ?? 1337)
    let applied = 0

    for (const op of ops) {
      switch (op.op) {
        case 'set':
          builder.set(op.x, op.y, op.z, op.block)
          break
        case 'fill':
          builder.fill(op.x1, op.y1, op.z1, op.x2, op.y2, op.z2, op.block, op.mode, op.replaceFilter)
          break
        case 'line':
          builder.line(op.x1, op.y1, op.z1, op.x2, op.y2, op.z2, op.block, op.thickness)
          break
        case 'cylinder':
          builder.cylinder(op.cx, op.y0, op.cz, op.radius, op.height, op.block, op.hollow)
          break
        case 'sphere':
          builder.sphere(op.cx, op.cy, op.cz, op.radius, op.block, { hollow: op.hollow, dome: op.dome })
          break
        case 'gable_roof':
          builder.gableRoof(op.x1, op.baseY, op.z1, op.x2, op.z2, {
            stairs: op.stairs,
            ridgeBlock: op.ridgeBlock,
            gableWall: op.gableWall,
            ridgeAxis: op.ridgeAxis,
          })
          break
        case 'layer_grid':
          builder.layerGrid(op.y, op.palette, op.rows, op.originX, op.originZ)
          break
        case 'replace':
          builder.replace(op.from, op.to, op.region)
          break
        case 'copy_region':
          builder.copyRegion(op.src, op.dst, { rotateY: op.rotateY, mirror: op.mirror, skipAir: op.skipAir })
          break
        case 'mirror_region':
          builder.mirrorRegion(op.src, op.axis, op.plane, op.skipAir)
          break
        case 'place_model':
          builder.placeModel(op.x, op.y, op.z, op.modelId, {
            rotationY: op.rotationY,
            scale: op.scale,
            baseItem: op.baseItem,
            solid: op.solid,
            lightLevel: op.lightLevel,
          })
          break
      }
      applied++
    }

    const compacted = builder.compactPalette()
    await this.save(id, bp)
    return {
      blueprint: bp,
      applied,
      blocksModified: builder.blocksModified,
      blockCount: compacted.blockCount,
      materials: compacted.materials,
    }
  }

  async inspectSlice(id: string, y: number, region?: { x1?: number; z1?: number; x2?: number; z2?: number }) {
    const bp = await this.load(id)
    return inspectBlueprintSlice(bp, y, region)
  }

  async getRenderVoxels(id: string, options?: { minY?: number; maxY?: number }) {
    const bp = await this.load(id)
    const extracted = extractBlueprintVoxels(bp, options)
    const customPlacements = extractBlueprintCustomModels(bp, options)
    return {
      blueprint: bp,
      blockCount: getBlockCount(bp),
      materials: getMaterialList(bp),
      customPlacements,
      ...extracted,
    }
  }

  async exportToInstance(options: {
    id: string
    instanceRoot: string
    format: BlueprintFormat
    fileName?: string
    /** Optional world save name; when set with format="structure", exports directly into `saves/<save>/generated/<namespace>/structures/<name>.nbt` */
    saveName?: string
    namespace?: string
  }): Promise<{
    outputPath: string
    format: BlueprintFormat
    byteLength: number
    blockCount: number
    placeCommand?: string
  }> {
    const bp = await this.load(options.id)
    const bytes = await writeBlueprint(bp, options.format)
    const ext = extensionForFormat(options.format)
    const baseName = sanitizeFileName((options.fileName || options.id).replace(/\.(litematic|schem|schematic|nbt|json)$/i, ''))

    let outputPath: string
    let placeCommand: string | undefined
    if (options.saveName && options.format === BlueprintFormat.Structure) {
      const ns = (options.namespace || 'custom').toLowerCase().replace(/[^a-z0-9_.-]/g, '_') || 'custom'
      const structName = baseName.toLowerCase().replace(/[^a-z0-9_./-]/g, '_')
      const dir = join(options.instanceRoot, 'saves', options.saveName, 'generated', ns, 'structures')
      await ensureDir(dir)
      outputPath = join(dir, `${structName}.nbt`)
      placeCommand = `/place template ${ns}:${structName}`
    } else {
      const dir = join(options.instanceRoot, 'schematics')
      await ensureDir(dir)
      outputPath = join(dir, `${baseName}${ext}`)
    }

    await writeFile(outputPath, Buffer.from(bytes))
    return {
      outputPath,
      format: options.format,
      byteLength: bytes.byteLength,
      blockCount: getBlockCount(bp),
      placeCommand,
    }
  }
}
