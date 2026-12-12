import vm from 'node:vm'
import type { Blueprint } from '@xmcl/schematic'
import { VoxelBuilder, type BlockSpec } from './voxel'

export interface VmScriptExecutionOptions {
  /** Execution timeout in milliseconds (default 3000, max 10000). */
  timeoutMs?: number
  /** Deterministic RNG seed passed to `builder` (default 1337). */
  seed?: number
  /** Optional read-only parameters exposed as `params` inside the script. */
  params?: Record<string, unknown>
}

export interface VmScriptExecutionResult {
  blocksModified: number
  logs: string[]
  returned?: unknown
  durationMs: number
}

const MAX_LOG_LINES = 50
const MAX_TIMEOUT_MS = 10_000

/**
 * Execute an AI-authored procedural voxel generation script using Node's built-in `node:vm` module
 * (no extra JS runtime). The context has zero Node globals (`process`, `require`, `fs`, `fetch`,
 * timers, or dynamic code generation from strings).
 *
 * Script API exposed in sandbox scope:
 * - `b` / `builder`: safe wrapper over `VoxelBuilder` (`set`, `get`, `isAirAt`, `fill`, `line`, `cylinder`, `sphere`, `gableRoof`, `layerGrid`, `replace`, `copyRegion`, `mirrorRegion`, `setBlockEntity`, `addEntity`, `random`, `setSeed`, `width`, `height`, `depth`, `size`, `inBounds`)
 * - `size`: `{ x, y, z }`
 * - `params`: cloned read-only user params
 * - `log(...)`: bounded console capture
 * - `Math`, `JSON`, `Array`, `Object`, `Map`, `Set`, `Number`, `String`, `Boolean`, `RegExp`
 */
export function runVoxelVmScript(
  blueprint: Blueprint,
  script: string,
  options: VmScriptExecutionOptions = {},
): VmScriptExecutionResult {
  if (!script.trim()) {
    throw new Error('Script must be a non-empty JavaScript string.')
  }
  const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(100, Math.round(options.timeoutMs ?? 3000)))
  const builder = new VoxelBuilder(blueprint, options.seed ?? 1337)
  const logs: string[] = []

  const pushLog = (...args: unknown[]) => {
    if (logs.length >= MAX_LOG_LINES) return
    const text = args.map((a) => {
      if (typeof a === 'string') return a
      try { return JSON.stringify(a) } catch { return String(a) }
    }).join(' ')
    logs.push(text.slice(0, 500))
  }

  // Expose a clean facade object so host class prototypes cannot be traversed for escape
  const api = Object.freeze({
    get width() { return builder.width },
    get height() { return builder.height },
    get depth() { return builder.depth },
    get size() { return builder.size },
    inBounds: (x: number, y: number, z: number) => builder.inBounds(x, y, z),
    setSeed: (seed: number) => builder.setSeed(seed),
    random: () => builder.random(),
    set: (x: number, y: number, z: number, block: BlockSpec) => builder.set(x, y, z, block),
    get: (x: number, y: number, z: number) => builder.get(x, y, z),
    isAirAt: (x: number, y: number, z: number) => builder.isAirAt(x, y, z),
    fill: (
      x1: number, y1: number, z1: number,
      x2: number, y2: number, z2: number,
      block: BlockSpec,
      mode?: 'solid' | 'hollow' | 'walls' | 'outline' | 'keep' | 'replace',
      replaceFilter?: string,
    ) => builder.fill(x1, y1, z1, x2, y2, z2, block, mode, replaceFilter),
    line: (
      x1: number, y1: number, z1: number,
      x2: number, y2: number, z2: number,
      block: BlockSpec,
      thickness?: number,
    ) => builder.line(x1, y1, z1, x2, y2, z2, block, thickness),
    cylinder: (
      cx: number, y0: number, cz: number,
      radius: number, height: number,
      block: BlockSpec,
      hollow?: boolean,
    ) => builder.cylinder(cx, y0, cz, radius, height, block, hollow),
    sphere: (
      cx: number, cy: number, cz: number,
      radius: number,
      block: BlockSpec,
      opts?: { hollow?: boolean; dome?: boolean },
    ) => builder.sphere(cx, cy, cz, radius, block, opts),
    gableRoof: (
      x1: number, baseY: number, z1: number,
      x2: number, z2: number,
      opts: { stairs: string; ridgeBlock?: BlockSpec; gableWall?: BlockSpec; ridgeAxis?: 'x' | 'z' },
    ) => builder.gableRoof(x1, baseY, z1, x2, z2, opts),
    pagodaRoof: (
      x1: number, baseY: number, z1: number,
      x2: number, z2: number,
      opts: { stairs: string; slab?: string; fillBlock?: BlockSpec; cornerBlock?: BlockSpec; ridgeBlock?: BlockSpec; levels?: number; upturnCorners?: boolean },
    ) => builder.pagodaRoof(x1, baseY, z1, x2, z2, opts),
    arch: (
      cx: number, yBase: number, cz: number,
      span: number, height: number,
      axis: 'x' | 'z',
      block: BlockSpec,
      opts?: { stair?: string; slab?: string; clearInterior?: boolean },
    ) => builder.arch(cx, yBase, cz, span, height, axis, block, opts),
    layerGrid: (
      y: number,
      palette: Record<string, BlockSpec | 'keep'>,
      rows: string[],
      originX?: number,
      originZ?: number,
    ) => builder.layerGrid(y, palette, rows, originX, originZ),
    replace: (
      fromBlock: string,
      toSpec: BlockSpec,
      region?: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number },
    ) => builder.replace(fromBlock, toSpec, region),
    copyRegion: (
      src: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number },
      dst: { x: number; y: number; z: number },
      opts?: { rotateY?: 0 | 90 | 180 | 270; mirror?: 'x' | 'z'; skipAir?: boolean },
    ) => builder.copyRegion(src, dst, opts),
    mirrorRegion: (
      src: { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number },
      axis: 'x' | 'z',
      plane?: number,
      skipAir?: boolean,
    ) => builder.mirrorRegion(src, axis, plane, skipAir),
    setBlockEntity: (x: number, y: number, z: number, data: Record<string, any>) => builder.setBlockEntity(x, y, z, data),
    addEntity: (x: number, y: number, z: number, data: Record<string, any>) => builder.addEntity(x, y, z, data),
    placeModel: (
      x: number,
      y: number,
      z: number,
      modelId: string,
      opts?: { rotationY?: number; scale?: number | [number, number, number]; baseItem?: string; solid?: boolean; lightLevel?: number },
    ) => builder.placeModel(x, y, z, modelId, opts),
  })

  const sandbox = Object.create(null)
  sandbox.b = api
  sandbox.builder = api
  sandbox.size = Object.freeze({ ...blueprint.size })
  sandbox.params = options.params ? structuredClone(options.params) : Object.freeze({})
  sandbox.log = pushLog
  sandbox.console = Object.freeze({ log: pushLog, warn: pushLog, info: pushLog })

  const context = vm.createContext(sandbox, {
    name: 'xmcl-voxel-vm',
    codeGeneration: {
      strings: false,
      wasm: false,
    },
  })

  // Wrap in an IIFE so top-level `return` works cleanly and local vars stay scoped
  const wrapped = `(function() {\n"use strict";\n${script}\n})()`
  const compiled = new vm.Script(wrapped, { filename: 'voxel-generator.js' })

  const start = Date.now()
  const rawReturned = compiled.runInContext(context, {
    timeout: timeoutMs,
    breakOnSigint: false,
  })
  const durationMs = Date.now() - start

  builder.compactPalette()

  let returned: unknown
  if (rawReturned !== undefined) {
    try {
      returned = JSON.parse(JSON.stringify(rawReturned))
    } catch {
      returned = String(rawReturned)
    }
  }

  return {
    blocksModified: builder.blocksModified,
    logs,
    returned,
    durationMs,
  }
}
