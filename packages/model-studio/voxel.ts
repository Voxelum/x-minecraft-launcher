import {
  blockIndex,
  BlueprintFormat,
  getBlockCount,
  getMaterialList,
  isAir,
  parseBlockState,
  stringifyBlockState,
  type BlockState,
  type Blueprint,
  type BlueprintBlockEntity,
  type BlueprintEntity,
  type MaterialEntry,
} from '@xmcl/schematic'

export const MAX_BLUEPRINT_AXIS = 256
export const MAX_BLUEPRINT_VOLUME = 4_194_304 // 256 * 256 * 64

export type BlockInput = string | BlockState

export interface WeightedBlockChoice {
  block: BlockInput
  weight: number
}

export type BlockSpec = BlockInput | WeightedBlockChoice[]

function normalizeBlockState(input: BlockInput): BlockState {
  if (typeof input === 'string') return parseBlockState(input)
  const name = input.name.includes(':') ? input.name : `minecraft:${input.name}`
  return input.properties && Object.keys(input.properties).length > 0
    ? { name, properties: { ...input.properties } }
    : { name }
}

function deterministicRand(seed: number): () => number {
  let s = (seed | 0) || 0x517cc1b7
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function createEmptyBlueprint(options: {
  size: { x: number; y: number; z: number }
  name?: string
  author?: string
  description?: string
  format?: BlueprintFormat
  dataVersion?: number
}): Blueprint {
  const { x, y, z } = options.size
  if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z) || x <= 0 || y <= 0 || z <= 0) {
    throw new Error(`Invalid blueprint size: ${x}x${y}x${z}`)
  }
  if (x > MAX_BLUEPRINT_AXIS || y > MAX_BLUEPRINT_AXIS || z > MAX_BLUEPRINT_AXIS || x * y * z > MAX_BLUEPRINT_VOLUME) {
    throw new Error(`Blueprint size ${x}x${y}x${z} exceeds studio limit (max axis ${MAX_BLUEPRINT_AXIS}, max volume ${MAX_BLUEPRINT_VOLUME})`)
  }
  return {
    format: options.format ?? BlueprintFormat.Litematic,
    name: options.name,
    author: options.author ?? 'XMCL AI',
    description: options.description,
    dataVersion: options.dataVersion ?? 4189, // MC 1.21.4
    size: { x, y, z },
    palette: [{ name: 'minecraft:air' }],
    blocks: new Uint16Array(x * y * z),
    blockEntities: [],
    entities: [],
  }
}

/**
 * Rotate directional Minecraft blockstate properties around the Y axis by `steps` × 90° clockwise (looking down -Y).
 */
export function rotateBlockStateY(state: BlockState, steps: number): BlockState {
  const s = ((steps % 4) + 4) % 4
  if (s === 0 || !state.properties) return state
  const props = { ...state.properties }
  const cw: Record<string, string> = { north: 'east', east: 'south', south: 'west', west: 'north' }

  const rotDir = (dir: string) => {
    let cur = dir
    for (let i = 0; i < s; i++) cur = cw[cur] ?? cur
    return cur
  }

  if (props.facing && cw[props.facing]) {
    props.facing = rotDir(props.facing)
  }
  if (props.axis && (props.axis === 'x' || props.axis === 'z') && (s % 2 === 1)) {
    props.axis = props.axis === 'x' ? 'z' : 'x'
  }
  // Cardinal connection booleans (fences, panes, walls, redstone)
  if (props.north !== undefined || props.east !== undefined || props.south !== undefined || props.west !== undefined) {
    const orig = { north: props.north, east: props.east, south: props.south, west: props.west }
    for (const [dir, val] of Object.entries(orig)) {
      if (val !== undefined) props[rotDir(dir)] = val
    }
  }
  if (props.rotation !== undefined) {
    const r = Number(props.rotation)
    if (Number.isInteger(r)) props.rotation = String((r + s * 4) % 16)
  }
  return { name: state.name, properties: props }
}

/**
 * Mirror directional Minecraft blockstate properties along `'x'` or `'z'`.
 */
export function mirrorBlockState(state: BlockState, axis: 'x' | 'z'): BlockState {
  if (!state.properties) return state
  const props = { ...state.properties }
  const flipDir = (dir: string) => {
    if (axis === 'x') return dir === 'east' ? 'west' : dir === 'west' ? 'east' : dir
    return dir === 'north' ? 'south' : dir === 'south' ? 'north' : dir
  }
  if (props.facing) props.facing = flipDir(props.facing)
  if (axis === 'x' && (props.east !== undefined || props.west !== undefined)) {
    const e = props.east
    props.east = props.west!
    props.west = e!
  }
  if (axis === 'z' && (props.north !== undefined || props.south !== undefined)) {
    const n = props.north
    props.north = props.south!
    props.south = n!
  }
  if (props.hinge === 'left' || props.hinge === 'right') {
    props.hinge = props.hinge === 'left' ? 'right' : 'left'
  }
  return { name: state.name, properties: props }
}

/**
 * High-level ergonomic Voxel Builder operating directly on a native `@xmcl/schematic` `Blueprint`.
 * Exposed both to declarative `blueprint_edit` ops and to the Node `vm` procedural scripting sandbox.
 */
export class VoxelBuilder {
  private readonly paletteMap = new Map<string, number>()
  private rand: () => number
  public blocksModified = 0

  constructor(
    public readonly blueprint: Blueprint,
    seed = 1337,
  ) {
    this.rand = deterministicRand(seed)
    this.rebuildPaletteIndex()
  }

  get width(): number { return this.blueprint.size.x }
  get height(): number { return this.blueprint.size.y }
  get depth(): number { return this.blueprint.size.z }
  get size(): { x: number; y: number; z: number } { return { ...this.blueprint.size } }

  setSeed(seed: number): void {
    this.rand = deterministicRand(seed)
  }

  random(): number {
    return this.rand()
  }

  private rebuildPaletteIndex(): void {
    this.paletteMap.clear()
    this.blueprint.palette.forEach((state, idx) => {
      this.paletteMap.set(stringifyBlockState(state), idx)
    })
  }

  private internState(input: BlockInput): number {
    const state = normalizeBlockState(input)
    const key = stringifyBlockState(state)
    const existing = this.paletteMap.get(key)
    if (existing !== undefined) return existing
    const idx = this.blueprint.palette.length
    if (idx >= 65535) throw new Error('Blueprint palette exceeded 65,535 distinct block states')
    this.blueprint.palette.push(state)
    this.paletteMap.set(key, idx)
    return idx
  }

  private pickState(spec: BlockSpec): number {
    if (!Array.isArray(spec)) return this.internState(spec)
    if (spec.length === 0) return 0
    const total = spec.reduce((sum, item) => sum + Math.max(0, item.weight), 0)
    if (total <= 0) return this.internState(spec[0]!.block)
    let r = this.rand() * total
    for (const item of spec) {
      r -= Math.max(0, item.weight)
      if (r <= 0) return this.internState(item.block)
    }
    return this.internState(spec[spec.length - 1]!.block)
  }

  inBounds(x: number, y: number, z: number): boolean {
    return (
      x >= 0 && y >= 0 && z >= 0 &&
      x < this.blueprint.size.x &&
      y < this.blueprint.size.y &&
      z < this.blueprint.size.z
    )
  }

  set(x: number, y: number, z: number, block: BlockSpec): boolean {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    const iz = Math.floor(z)
    if (!this.inBounds(ix, iy, iz)) return false
    const idx = this.pickState(block)
    this.blueprint.blocks[blockIndex(this.blueprint.size, ix, iy, iz)] = idx
    this.blocksModified++
    return true
  }

  get(x: number, y: number, z: number): string {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    const iz = Math.floor(z)
    if (!this.inBounds(ix, iy, iz)) return 'minecraft:air'
    const idx = this.blueprint.blocks[blockIndex(this.blueprint.size, ix, iy, iz)]!
    const state = this.blueprint.palette[idx]
    return state ? stringifyBlockState(state) : 'minecraft:air'
  }

  isAirAt(x: number, y: number, z: number): boolean {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    const iz = Math.floor(z)
    if (!this.inBounds(ix, iy, iz)) return true
    const idx = this.blueprint.blocks[blockIndex(this.blueprint.size, ix, iy, iz)]!
    return isAir(this.blueprint.palette[idx])
  }

  fill(
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    block: BlockSpec,
    mode: 'solid' | 'hollow' | 'walls' | 'outline' | 'keep' | 'replace' = 'solid',
    replaceFilter?: string,
  ): number {
    const minX = Math.max(0, Math.min(Math.floor(x1), Math.floor(x2)))
    const maxX = Math.min(this.width - 1, Math.max(Math.floor(x1), Math.floor(x2)))
    const minY = Math.max(0, Math.min(Math.floor(y1), Math.floor(y2)))
    const maxY = Math.min(this.height - 1, Math.max(Math.floor(y1), Math.floor(y2)))
    const minZ = Math.max(0, Math.min(Math.floor(z1), Math.floor(z2)))
    const maxZ = Math.min(this.depth - 1, Math.max(Math.floor(z1), Math.floor(z2)))
    const filterName = replaceFilter ? parseBlockState(replaceFilter).name : undefined

    let count = 0
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          const onX = x === minX || x === maxX
          const onY = y === minY || y === maxY
          const onZ = z === minZ || z === maxZ

          if (mode === 'hollow' && !onX && !onY && !onZ) continue
          if (mode === 'walls' && !onX && !onZ) continue
          if (mode === 'outline' && ((onX ? 1 : 0) + (onY ? 1 : 0) + (onZ ? 1 : 0) < 2)) continue
          if (mode === 'keep' && !this.isAirAt(x, y, z)) continue
          if (mode === 'replace' && filterName) {
            const cur = this.blueprint.palette[this.blueprint.blocks[blockIndex(this.blueprint.size, x, y, z)]!]
            if (!cur || cur.name !== filterName) continue
          }

          if (this.set(x, y, z, block)) count++
        }
      }
    }
    return count
  }

  /**
   * 3D Bresenham-style line between two voxel coordinates.
   */
  line(
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
    block: BlockSpec,
    thickness = 1,
  ): number {
    const dx = x2 - x1
    const dy = y2 - y1
    const dz = z2 - z1
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz))))
    const r = Math.max(0, Math.floor((thickness - 1) / 2))
    let count = 0
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const cx = Math.round(x1 + dx * t)
      const cy = Math.round(y1 + dy * t)
      const cz = Math.round(z1 + dz * t)
      if (r === 0) {
        if (this.set(cx, cy, cz, block)) count++
      } else {
        count += this.fill(cx - r, cy - r, cz - r, cx + r, cy + r, cz + r, block)
      }
    }
    return count
  }

  /**
   * Vertical cylinder centered at `(cx, y0..y0+height-1, cz)` with radius `radius`.
   */
  cylinder(
    cx: number, y0: number, cz: number,
    radius: number, height: number,
    block: BlockSpec,
    hollow = false,
  ): number {
    const rCeil = Math.ceil(radius)
    const rSq = (radius + 0.35) * (radius + 0.35)
    const innerSq = Math.max(0, radius - 0.85) * Math.max(0, radius - 0.85)
    let count = 0
    for (let dy = 0; dy < height; dy++) {
      const y = Math.floor(y0 + dy)
      for (let dz = -rCeil; dz <= rCeil; dz++) {
        for (let dx = -rCeil; dx <= rCeil; dx++) {
          const d2 = dx * dx + dz * dz
          if (d2 > rSq) continue
          if (hollow && d2 < innerSq) continue
          if (this.set(cx + dx, y, cz + dz, block)) count++
        }
      }
    }
    return count
  }

  /**
   * Sphere or dome (`dome = true` keeps only `dy >= 0`).
   */
  sphere(
    cx: number, cy: number, cz: number,
    radius: number,
    block: BlockSpec,
    options: { hollow?: boolean; dome?: boolean } = {},
  ): number {
    const rCeil = Math.ceil(radius)
    const rSq = (radius + 0.35) * (radius + 0.35)
    const innerSq = Math.max(0, radius - 0.85) * Math.max(0, radius - 0.85)
    let count = 0
    const yStart = options.dome ? 0 : -rCeil
    for (let dy = yStart; dy <= rCeil; dy++) {
      for (let dz = -rCeil; dz <= rCeil; dz++) {
        for (let dx = -rCeil; dx <= rCeil; dx++) {
          const d2 = dx * dx + dy * dy + dz * dz
          if (d2 > rSq) continue
          if (options.hollow && d2 < innerSq) continue
          if (this.set(cx + dx, cy + dy, cz + dz, block)) count++
        }
      }
    }
    return count
  }

  /**
   * Build a pitched gable roof over `(x1..x2, baseY, z1..z2)` with properly oriented stair blocks.
   */
  gableRoof(
    x1: number, baseY: number, z1: number,
    x2: number, z2: number,
    options: {
      stairs: string
      ridgeBlock?: BlockSpec
      gableWall?: BlockSpec
      ridgeAxis?: 'x' | 'z'
    },
  ): number {
    const minX = Math.min(Math.floor(x1), Math.floor(x2))
    const maxX = Math.max(Math.floor(x1), Math.floor(x2))
    const minZ = Math.min(Math.floor(z1), Math.floor(z2))
    const maxZ = Math.max(Math.floor(z1), Math.floor(z2))
    const ridgeAxis = options.ridgeAxis ?? ((maxX - minX) >= (maxZ - minZ) ? 'x' : 'z')
    const stairBase = parseBlockState(options.stairs).name
    const ridgeBlock = options.ridgeBlock ?? stairBase.replace(/_stairs$/, '_slab')
    let count = 0

    if (ridgeAxis === 'x') {
      const span = maxZ - minZ + 1
      const levels = Math.ceil(span / 2)
      for (let step = 0; step < levels; step++) {
        const y = baseY + step
        const zl = minZ + step
        const zr = maxZ - step
        if (options.gableWall && zl + 1 <= zr - 1) {
          for (let z = zl + 1; z <= zr - 1; z++) {
            if (this.set(minX, y, z, options.gableWall)) count++
            if (this.set(maxX, y, z, options.gableWall)) count++
          }
        }
        for (let x = minX; x <= maxX; x++) {
          if (zl === zr) {
            if (this.set(x, y, zl, ridgeBlock)) count++
          } else {
            if (this.set(x, y, zl, `${stairBase}[facing=south]`)) count++
            if (this.set(x, y, zr, `${stairBase}[facing=north]`)) count++
          }
        }
      }
    } else {
      const span = maxX - minX + 1
      const levels = Math.ceil(span / 2)
      for (let step = 0; step < levels; step++) {
        const y = baseY + step
        const xl = minX + step
        const xr = maxX - step
        if (options.gableWall && xl + 1 <= xr - 1) {
          for (let x = xl + 1; x <= xr - 1; x++) {
            if (this.set(x, y, minZ, options.gableWall)) count++
            if (this.set(x, y, maxZ, options.gableWall)) count++
          }
        }
        for (let z = minZ; z <= maxZ; z++) {
          if (xl === xr) {
            if (this.set(xl, y, z, ridgeBlock)) count++
          } else {
            if (this.set(xl, y, z, `${stairBase}[facing=east]`)) count++
            if (this.set(xr, y, z, `${stairBase}[facing=west]`)) count++
          }
        }
      }
    }
    return count
  }

  /**
   * Build a four-sided hipped or East-Asian pagoda roof over `(x1..x2, baseY, z1..z2)` with
   * optional upturned corner eaves (`upturnCorners: true`) and customizable ridge/eave trims.
   */
  pagodaRoof(
    x1: number, baseY: number, z1: number,
    x2: number, z2: number,
    options: {
      stairs: string
      slab?: string
      fillBlock?: BlockSpec
      cornerBlock?: BlockSpec
      ridgeBlock?: BlockSpec
      levels?: number
      upturnCorners?: boolean
    },
  ): number {
    const minX = Math.min(Math.floor(x1), Math.floor(x2))
    const maxX = Math.max(Math.floor(x1), Math.floor(x2))
    const minZ = Math.min(Math.floor(z1), Math.floor(z2))
    const maxZ = Math.max(Math.floor(z1), Math.floor(z2))
    const stairBase = parseBlockState(options.stairs).name
    const slabBase = options.slab ? parseBlockState(options.slab).name : stairBase.replace(/_stairs$/, '_slab')
    const cornerBlock = options.cornerBlock ?? `${slabBase}[type=bottom]`
    const ridgeBlock = options.ridgeBlock ?? `${slabBase}[type=top]`
    const maxLevels = Math.ceil(Math.min(maxX - minX + 1, maxZ - minZ + 1) / 2)
    const levels = Math.min(maxLevels, Math.max(1, options.levels ?? maxLevels))
    let count = 0

    for (let step = 0; step < levels; step++) {
      const y = baseY + step
      const xl = minX + step
      const xr = maxX - step
      const zl = minZ + step
      const zr = maxZ - step
      if (xl > xr || zl > zr) break

      // Optional interior ceiling fill to avoid light leaks under sloped eaves
      if (options.fillBlock && xl + 1 <= xr - 1 && zl + 1 <= zr - 1 && step < levels - 1) {
        count += this.fill(xl + 1, y, zl + 1, xr - 1, y, zr - 1, options.fillBlock, 'outline')
      }

      if (xl === xr || zl === zr) {
        count += this.fill(xl, y, zl, xr, y, zr, ridgeBlock)
        continue
      }

      // North & South slopes
      for (let x = xl + 1; x <= xr - 1; x++) {
        if (this.set(x, y, zl, `${stairBase}[facing=south]`)) count++
        if (this.set(x, y, zr, `${stairBase}[facing=north]`)) count++
      }
      // West & East slopes
      for (let z = zl + 1; z <= zr - 1; z++) {
        if (this.set(xl, y, z, `${stairBase}[facing=east]`)) count++
        if (this.set(xr, y, z, `${stairBase}[facing=west]`)) count++
      }
      // Four corners (with optional upturned flying eaves on the lowest tier)
      const corners: Array<[number, number]> = [[xl, zl], [xr, zl], [xl, zr], [xr, zr]]
      for (const [cx, cz] of corners) {
        if (this.set(cx, y, cz, cornerBlock)) count++
        if (options.upturnCorners && step === 0) {
          const ox = cx === xl ? cx - 1 : cx + 1
          const oz = cz === zl ? cz - 1 : cz + 1
          if (this.set(ox, y + 1, oz, `${slabBase}[type=bottom]`)) count++
          if (this.set(cx, y + 1, oz, `${slabBase}[type=bottom]`)) count++
          if (this.set(ox, y + 1, cz, `${slabBase}[type=bottom]`)) count++
        }
      }
    }
    return count
  }

  /**
   * Build a decorative arch along the X or Z axis spanning `(x1..x2, yBase..yBase+height-1, z)`.
   */
  arch(
    cx: number, yBase: number, cz: number,
    span: number, height: number,
    axis: 'x' | 'z',
    block: BlockSpec,
    options?: { stair?: string; slab?: string; clearInterior?: boolean },
  ): number {
    const half = Math.floor(span / 2)
    const stairBase = options?.stair ? parseBlockState(options.stair).name : undefined
    const slabBase = options?.slab ? parseBlockState(options.slab).name : undefined
    let count = 0

    for (let dy = 0; dy < height; dy++) {
      const y = yBase + dy
      // Clear doorway interior
      if (options?.clearInterior !== false) {
        for (let d = -half + 1; d <= half - 1; d++) {
          const x = axis === 'x' ? cx + d : cx
          const z = axis === 'z' ? cz + d : cz
          if (dy < height - 1) {
            if (this.set(x, y, z, 'minecraft:air')) count++
          }
        }
      }
      // Side jambs
      const lx = axis === 'x' ? cx - half : cx
      const lz = axis === 'z' ? cz - half : cz
      const rx = axis === 'x' ? cx + half : cx
      const rz = axis === 'z' ? cz + half : cz
      if (this.set(lx, y, lz, block)) count++
      if (this.set(rx, y, rz, block)) count++
    }
    // Top lintel + inner corner corbels
    const topY = yBase + height - 1
    for (let d = -half; d <= half; d++) {
      const x = axis === 'x' ? cx + d : cx
      const z = axis === 'z' ? cz + d : cz
      if (this.set(x, topY, z, slabBase && Math.abs(d) < half - 1 ? `${slabBase}[type=top]` : block)) count++
    }
    if (stairBase && half >= 2 && height >= 3) {
      const corbelY = topY - 1
      const fLeft = axis === 'x' ? 'west' : 'north'
      const fRight = axis === 'x' ? 'east' : 'south'
      if (this.set(axis === 'x' ? cx - half + 1 : cx, corbelY, axis === 'z' ? cz - half + 1 : cz, `${stairBase}[facing=${fLeft},half=top]`)) count++
      if (this.set(axis === 'x' ? cx + half - 1 : cx, corbelY, axis === 'z' ? cz + half - 1 : cz, `${stairBase}[facing=${fRight},half=top]`)) count++
    }
    return count
  }

  /**
   * Paint a horizontal Y-layer using an LLM-friendly ASCII symbol grid + block palette!
   */
  layerGrid(
    y: number,
    palette: Record<string, BlockSpec | 'keep'>,
    rows: string[],
    originX = 0,
    originZ = 0,
  ): number {
    let count = 0
    for (let rz = 0; rz < rows.length; rz++) {
      const row = rows[rz]!
      for (let rx = 0; rx < row.length; rx++) {
        const sym = row[rx]!
        if (sym === ' ') continue
        const mapped = palette[sym]
        if (mapped === undefined) {
          if (sym === '.') {
            if (this.set(originX + rx, y, originZ + rz, 'minecraft:air')) count++
            continue
          }
          throw new Error(`Unknown block symbol "${sym}" at row ${rz}, col ${rx}`)
        }
        if (mapped === 'keep') continue
        if (this.set(originX + rx, y, originZ + rz, mapped)) count++
      }
    }
    return count
  }

  /**
   * Replace all blocks matching `fromBlock` (by block name) with `toSpec` (supports weighted weathering mixes).
   */
  replace(
    fromBlock: string,
    toSpec: BlockSpec,
    region?: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number },
  ): number {
    const targetName = parseBlockState(fromBlock).name
    const x1 = region ? Math.max(0, Math.min(region.x1, region.x2)) : 0
    const x2 = region ? Math.min(this.width - 1, Math.max(region.x1, region.x2)) : this.width - 1
    const y1 = region ? Math.max(0, Math.min(region.y1, region.y2)) : 0
    const y2 = region ? Math.min(this.height - 1, Math.max(region.y1, region.y2)) : this.height - 1
    const z1 = region ? Math.max(0, Math.min(region.z1, region.z2)) : 0
    const z2 = region ? Math.min(this.depth - 1, Math.max(region.z1, region.z2)) : this.depth - 1
    let count = 0
    for (let y = y1; y <= y2; y++) {
      for (let z = z1; z <= z2; z++) {
        for (let x = x1; x <= x2; x++) {
          const curIdx = this.blueprint.blocks[blockIndex(this.blueprint.size, x, y, z)]!
          const cur = this.blueprint.palette[curIdx]
          if (cur && cur.name === targetName) {
            if (this.set(x, y, z, toSpec)) count++
          }
        }
      }
    }
    return count
  }

  /**
   * Copy a source cuboid and paste it at `(dstX, dstY, dstZ)`, with optional Y rotation (`0|90|180|270`) or X/Z mirror.
   */
  copyRegion(
    src: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number },
    dst: { x: number; y: number; z: number },
    options: { rotateY?: 0 | 90 | 180 | 270; mirror?: 'x' | 'z'; skipAir?: boolean } = {},
  ): number {
    const minX = Math.min(src.x1, src.x2), maxX = Math.max(src.x1, src.x2)
    const minY = Math.min(src.y1, src.y2), maxY = Math.max(src.y1, src.y2)
    const minZ = Math.min(src.z1, src.z2), maxZ = Math.max(src.z1, src.z2)
    const w = maxX - minX + 1
    const h = maxY - minY + 1
    const d = maxZ - minZ + 1

    const snapshot: Array<{ dx: number; dy: number; dz: number; state: BlockState }> = []
    for (let dy = 0; dy < h; dy++) {
      for (let dz = 0; dz < d; dz++) {
        for (let dx = 0; dx < w; dx++) {
          if (!this.inBounds(minX + dx, minY + dy, minZ + dz)) continue
          const idx = this.blueprint.blocks[blockIndex(this.blueprint.size, minX + dx, minY + dy, minZ + dz)]!
          const state = this.blueprint.palette[idx]
          if (!state || (options.skipAir && isAir(state))) continue
          snapshot.push({ dx, dy, dz, state })
        }
      }
    }

    const steps = ((options.rotateY ?? 0) / 90) % 4
    let count = 0
    for (const item of snapshot) {
      let rx = item.dx
      let rz = item.dz
      let state = item.state
      if (options.mirror === 'x') {
        rx = w - 1 - rx
        state = mirrorBlockState(state, 'x')
      } else if (options.mirror === 'z') {
        rz = d - 1 - rz
        state = mirrorBlockState(state, 'z')
      }
      if (steps === 1) {
        const nx = d - 1 - rz
        const nz = rx
        rx = nx; rz = nz
        state = rotateBlockStateY(state, 1)
      } else if (steps === 2) {
        rx = w - 1 - rx
        rz = d - 1 - rz
        state = rotateBlockStateY(state, 2)
      } else if (steps === 3) {
        const nx = rz
        const nz = w - 1 - rx
        rx = nx; rz = nz
        state = rotateBlockStateY(state, 3)
      }
      if (this.set(dst.x + rx, dst.y + item.dy, dst.z + rz, state)) count++
    }
    return count
  }

  /**
   * Mirror a region onto the opposite side of the blueprint along `'x'` or `'z'` (great for symmetric castles/houses).
   */
  mirrorRegion(
    src: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number },
    axis: 'x' | 'z',
    plane?: number,
    skipAir = true,
  ): number {
    const minX = Math.min(src.x1, src.x2), maxX = Math.max(src.x1, src.x2)
    const minY = Math.min(src.y1, src.y2), maxY = Math.max(src.y1, src.y2)
    const minZ = Math.min(src.z1, src.z2), maxZ = Math.max(src.z1, src.z2)
    const p = plane ?? (axis === 'x' ? (this.width - 1) / 2 : (this.depth - 1) / 2)

    const snapshot: Array<{ x: number; y: number; z: number; state: BlockState }> = []
    for (let y = minY; y <= maxY; y++) {
      for (let z = minZ; z <= maxZ; z++) {
        for (let x = minX; x <= maxX; x++) {
          if (!this.inBounds(x, y, z)) continue
          const idx = this.blueprint.blocks[blockIndex(this.blueprint.size, x, y, z)]!
          const state = this.blueprint.palette[idx]
          if (!state || (skipAir && isAir(state))) continue
          snapshot.push({ x, y, z, state })
        }
      }
    }

    let count = 0
    for (const item of snapshot) {
      const mx = axis === 'x' ? Math.round(2 * p - item.x) : item.x
      const mz = axis === 'z' ? Math.round(2 * p - item.z) : item.z
      if (this.set(mx, item.y, mz, mirrorBlockState(item.state, axis))) count++
    }
    return count
  }

  setBlockEntity(x: number, y: number, z: number, data: Record<string, any>): void {
    const pos: [number, number, number] = [Math.floor(x), Math.floor(y), Math.floor(z)]
    const existingIdx = this.blueprint.blockEntities.findIndex(
      be => be.pos[0] === pos[0] && be.pos[1] === pos[1] && be.pos[2] === pos[2],
    )
    const entry: BlueprintBlockEntity = { pos, data: structuredClone(data) }
    if (existingIdx >= 0) this.blueprint.blockEntities[existingIdx] = entry
    else this.blueprint.blockEntities.push(entry)
  }

  addEntity(x: number, y: number, z: number, data: Record<string, any>): void {
    const entry: BlueprintEntity = { pos: [x, y, z], data: structuredClone(data) }
    this.blueprint.entities.push(entry)
  }

  /**
   * Place a custom 3D model (from Model Studio or Resource Pack `item_model`) inside the building
   * as a native Minecraft `minecraft:item_display` entity, optionally accompanied by a solid barrier
   * or light block so it behaves cleanly in-game AND renders natively in XMCL's 3D blueprint preview.
   */
  placeModel(
    x: number,
    y: number,
    z: number,
    modelId: string,
    options?: {
      rotationY?: number
      scale?: number | [number, number, number]
      baseItem?: string
      solid?: boolean
      lightLevel?: number
    },
  ): boolean {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    const iz = Math.floor(z)
    if (!this.inBounds(ix, iy, iz)) return false

    const rotY = Number.isFinite(options?.rotationY) ? Number(options!.rotationY) : 0
    const rawScale = options?.scale ?? 1
    const scaleTuple: [number, number, number] = Array.isArray(rawScale)
      ? [Number(rawScale[0]) || 1, Number(rawScale[1]) || 1, Number(rawScale[2]) || 1]
      : [Number(rawScale) || 1, Number(rawScale) || 1, Number(rawScale) || 1]

    const px = x + 0.5
    const py = y + 0.5
    const pz = z + 0.5
    const baseItem = options?.baseItem || 'minecraft:paper'

    // Replace any existing custom model entity at the same voxel cell so re-running stays idempotent
    this.blueprint.entities = this.blueprint.entities.filter((e) => {
      if (e.data?.id !== 'minecraft:item_display') return true
      return !(Math.floor(e.pos[0]) === ix && Math.floor(e.pos[1]) === iy && Math.floor(e.pos[2]) === iz)
    })

    const entityData: Record<string, any> = {
      id: 'minecraft:item_display',
      Pos: [px, py, pz],
      Rotation: [rotY, 0],
      Tags: ['xmcl_custom_model', `xmcl_model:${modelId}`],
      item_display: 'fixed',
      xmcl_model_id: modelId,
      xmcl_rotation_y: rotY,
      xmcl_scale_x: scaleTuple[0],
      xmcl_scale_y: scaleTuple[1],
      xmcl_scale_z: scaleTuple[2],
      item: {
        id: baseItem,
        count: 1,
        components: {
          'minecraft:item_model': modelId,
        },
      },
    }

    this.blueprint.entities.push({
      pos: [px, py, pz],
      data: entityData,
    })

    if (options?.solid) {
      this.set(ix, iy, iz, 'minecraft:barrier')
    } else if (options?.lightLevel !== undefined && options.lightLevel > 0) {
      const lvl = Math.min(15, Math.max(1, Math.floor(options.lightLevel)))
      this.set(ix, iy, iz, `minecraft:light[level=${lvl}]`)
    }
    this.blocksModified++
    return true
  }

  /**
   * Compact unused palette entries and return summary stats.
   */
  compactPalette(): { paletteSize: number; blockCount: number; materials: MaterialEntry[] } {
    const used = new Map<number, number>()
    const newPalette: BlockState[] = [{ name: 'minecraft:air' }]
    used.set(0, 0)
    const { blocks, palette } = this.blueprint

    for (let i = 0; i < blocks.length; i++) {
      const oldIdx = blocks[i]!
      const state = palette[oldIdx]
      if (!state || isAir(state)) {
        blocks[i] = 0
        continue
      }
      let newIdx = used.get(oldIdx)
      if (newIdx === undefined) {
        newIdx = newPalette.length
        newPalette.push(state)
        used.set(oldIdx, newIdx)
      }
      blocks[i] = newIdx
    }
    this.blueprint.palette = newPalette
    this.rebuildPaletteIndex()
    return {
      paletteSize: newPalette.length,
      blockCount: getBlockCount(this.blueprint),
      materials: getMaterialList(this.blueprint),
    }
  }
}

/**
 * Inspect a single horizontal Y-slice of a blueprint as a compact ASCII legend + grid for the LLM.
 */
export function inspectBlueprintSlice(
  blueprint: Blueprint,
  y: number,
  region?: { x1?: number; z1?: number; x2?: number; z2?: number },
): { y: number; legend: Record<string, string>; rows: string[] } {
  const iy = Math.max(0, Math.min(blueprint.size.y - 1, Math.floor(y)))
  const x1 = Math.max(0, region?.x1 ?? 0)
  const z1 = Math.max(0, region?.z1 ?? 0)
  const x2 = Math.min(blueprint.size.x - 1, region?.x2 ?? blueprint.size.x - 1)
  const z2 = Math.min(blueprint.size.z - 1, region?.z2 ?? blueprint.size.z - 1)

  const symbols = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789@#$%&*+=-~^'
  const blockToSym = new Map<string, string>()
  const legend: Record<string, string> = { '.': 'minecraft:air' }
  let nextIdx = 0

  const rows: string[] = []
  for (let z = z1; z <= z2; z++) {
    let row = ''
    for (let x = x1; x <= x2; x++) {
      const idx = blueprint.blocks[blockIndex(blueprint.size, x, iy, z)]!
      const state = blueprint.palette[idx]
      if (!state || isAir(state)) {
        row += '.'
        continue
      }
      const key = stringifyBlockState(state)
      let sym = blockToSym.get(key)
      if (!sym) {
        sym = nextIdx < symbols.length ? symbols[nextIdx++]! : '?'
        blockToSym.set(key, sym)
        legend[sym] = key
      }
      row += sym
    }
    rows.push(row)
  }
  return { y: iy, legend, rows }
}

/**
 * Extracted custom 3D model placement stored in blueprint `entities` (from `placeModel` or native
 * `minecraft:item_display` entities with `minecraft:item_model` components).
 */
export interface ExtractedBlueprintCustomModel {
  modelId: string
  x: number
  y: number
  z: number
  rotationY?: number
  scale?: number | [number, number, number]
}

export function extractBlueprintCustomModels(
  blueprint: Blueprint,
  options?: { minY?: number; maxY?: number },
): ExtractedBlueprintCustomModel[] {
  const yStart = Math.max(0, options?.minY ?? 0)
  const yEnd = Math.min(blueprint.size.y - 1, options?.maxY ?? blueprint.size.y - 1)
  const out: ExtractedBlueprintCustomModel[] = []

  for (const entity of blueprint.entities ?? []) {
    const d = entity.data
    if (!d || typeof d !== 'object') continue
    const explicitId = typeof d.xmcl_model_id === 'string' ? d.xmcl_model_id.trim() : ''
    const itemModelComp = typeof d.item?.components?.['minecraft:item_model'] === 'string'
      ? d.item.components['minecraft:item_model'].trim()
      : ''
    const tagMatch = Array.isArray(d.Tags)
      ? d.Tags.find((t: unknown): t is string => typeof t === 'string' && t.startsWith('xmcl_model:'))
      : undefined
    const modelId = explicitId || (tagMatch ? tagMatch.slice('xmcl_model:'.length) : '') || itemModelComp
    if (!modelId) continue

    const rawPos = Array.isArray(d.Pos) && d.Pos.length >= 3 ? d.Pos : entity.pos
    const vx = Number(rawPos[0]) - 0.5
    const vy = Number(rawPos[1]) - 0.5
    const vz = Number(rawPos[2]) - 0.5
    if (vy < yStart - 0.5 || vy > yEnd + 0.5) continue

    const rotY = typeof d.xmcl_rotation_y === 'number'
      ? d.xmcl_rotation_y
      : (Array.isArray(d.Rotation) && typeof d.Rotation[0] === 'number' ? d.Rotation[0] : 0)

    const sx = typeof d.xmcl_scale_x === 'number' ? d.xmcl_scale_x : 1
    const sy = typeof d.xmcl_scale_y === 'number' ? d.xmcl_scale_y : 1
    const sz = typeof d.xmcl_scale_z === 'number' ? d.xmcl_scale_z : 1
    const scale: number | [number, number, number] | undefined =
      (sx === 1 && sy === 1 && sz === 1)
        ? undefined
        : (sx === sy && sy === sz ? sx : [sx, sy, sz])

    out.push({
      modelId,
      x: vx,
      y: vy,
      z: vz,
      ...(rotY ? { rotationY: rotY } : {}),
      ...(scale !== undefined ? { scale } : {}),
    })
  }
  return out
}

/**
 * Extract flattened `[x, y, z, paletteIndex]` voxels for Three.js rendering, optionally clipped to a Y slice range.
 */
export function extractBlueprintVoxels(
  blueprint: Blueprint,
  options?: { minY?: number; maxY?: number; maxVoxels?: number },
): {
  size: { x: number; y: number; z: number }
  palette: BlockState[]
  voxels: number[]
  truncated: boolean
} {
  const { size, palette, blocks } = blueprint
  const air = palette.map(s => isAir(s))
  const yStart = Math.max(0, options?.minY ?? 0)
  const yEnd = Math.min(size.y - 1, options?.maxY ?? size.y - 1)
  const maxVoxels = options?.maxVoxels ?? 300_000
  const voxels: number[] = []
  let truncated = false

  outer: for (let y = yStart; y <= yEnd; y++) {
    for (let z = 0; z < size.z; z++) {
      for (let x = 0; x < size.x; x++) {
        const idx = blocks[blockIndex(size, x, y, z)]!
        if (air[idx]) continue
        if (voxels.length / 4 >= maxVoxels) {
          truncated = true
          break outer
        }
        voxels.push(x, y, z, idx)
      }
    }
  }
  return { size: { ...size }, palette, voxels, truncated }
}
