import type { StudioTexture } from './types'

export type RgbaColor = [number, number, number, number]

export function parseColor(input: string): RgbaColor {
  const s = input.trim().toLowerCase()
  if (s === 'transparent' || s === 'none' || s === '') {
    return [0, 0, 0, 0]
  }
  if (s.startsWith('#')) {
    const hex = s.slice(1)
    if (hex.length === 3) {
      return [
        parseInt(hex[0]! + hex[0]!, 16),
        parseInt(hex[1]! + hex[1]!, 16),
        parseInt(hex[2]! + hex[2]!, 16),
        255,
      ]
    }
    if (hex.length === 4) {
      return [
        parseInt(hex[0]! + hex[0]!, 16),
        parseInt(hex[1]! + hex[1]!, 16),
        parseInt(hex[2]! + hex[2]!, 16),
        parseInt(hex[3]! + hex[3]!, 16),
      ]
    }
    if (hex.length === 6) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
        255,
      ]
    }
    if (hex.length === 8) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
        parseInt(hex.slice(6, 8), 16),
      ]
    }
  }
  const rgbaMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)$/.exec(s)
  if (rgbaMatch) {
    const r = clampByte(Number(rgbaMatch[1]))
    const g = clampByte(Number(rgbaMatch[2]))
    const b = clampByte(Number(rgbaMatch[3]))
    const rawA = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1
    const a = rawA <= 1 ? clampByte(Math.round(rawA * 255)) : clampByte(Math.round(rawA))
    return [r, g, b, a]
  }
  throw new Error(`Invalid color string: "${input}". Expected #RGB, #RGBA, #RRGGBB, #RRGGBBAA, rgb(...), rgba(...), or "transparent".`)
}

export function formatHexColor(rgba: RgbaColor): string {
  const [r, g, b, a] = rgba
  if (a === 0) return 'transparent'
  const hex = `#${toHex(r)}${toHex(g)}${toHex(b)}`
  return a === 255 ? hex : `${hex}${toHex(a)}`
}

function toHex(n: number): string {
  return clampByte(n).toString(16).padStart(2, '0')
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)))
}

export function createBlankTexture(width: number, height: number, fill?: string): StudioTexture {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || width > 1024 || height > 1024) {
    throw new Error(`Invalid texture dimensions: ${width}x${height} (must be integers in 1..1024)`)
  }
  const rgba = new Uint8Array(width * height * 4)
  const tex: StudioTexture = { width, height, rgba }
  if (fill) {
    const c = parseColor(fill)
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = c[0]
      rgba[i + 1] = c[1]
      rgba[i + 2] = c[2]
      rgba[i + 3] = c[3]
    }
  }
  return tex
}

export function cloneTexture(tex: StudioTexture): StudioTexture {
  return {
    width: tex.width,
    height: tex.height,
    rgba: new Uint8Array(tex.rgba),
    mcmeta: tex.mcmeta ? structuredClone(tex.mcmeta) : undefined,
  }
}

export function getPixel(tex: StudioTexture, x: number, y: number): RgbaColor {
  if (x < 0 || y < 0 || x >= tex.width || y >= tex.height) return [0, 0, 0, 0]
  const i = (y * tex.width + x) * 4
  return [tex.rgba[i]!, tex.rgba[i + 1]!, tex.rgba[i + 2]!, tex.rgba[i + 3]!]
}

export function setPixel(tex: StudioTexture, x: number, y: number, color: RgbaColor, blend = false): void {
  if (x < 0 || y < 0 || x >= tex.width || y >= tex.height) return
  const i = (y * tex.width + x) * 4
  if (!blend) {
    tex.rgba[i] = color[0]
    tex.rgba[i + 1] = color[1]
    tex.rgba[i + 2] = color[2]
    tex.rgba[i + 3] = color[3]
    return
  }
  // Standard Porter-Duff source-over alpha compositing
  const sa = color[3] / 255
  const da = tex.rgba[i + 3]! / 255
  const outA = sa + da * (1 - sa)
  if (outA <= 0) {
    tex.rgba[i] = 0
    tex.rgba[i + 1] = 0
    tex.rgba[i + 2] = 0
    tex.rgba[i + 3] = 0
    return
  }
  tex.rgba[i] = clampByte((color[0] * sa + tex.rgba[i]! * da * (1 - sa)) / outA)
  tex.rgba[i + 1] = clampByte((color[1] * sa + tex.rgba[i + 1]! * da * (1 - sa)) / outA)
  tex.rgba[i + 2] = clampByte((color[2] * sa + tex.rgba[i + 2]! * da * (1 - sa)) / outA)
  tex.rgba[i + 3] = clampByte(outA * 255)
}

export interface PaintGridOptions {
  /**
   * Symbol -> color map, e.g. `{ ".": "transparent", "#": "#3a3a4a", "g": "#00e5ff" }`.
   * Any symbol mapped to `"keep"` or `"skip"` leaves the underlying pixel untouched.
   * By default, `"."` maps to `"transparent"` and `" "` maps to `"keep"` unless overridden in `palette`.
   */
  palette: Record<string, string>
  /**
   * Rows of symbols. Each row can either be a compact single-char string (e.g. `"..####.."`)
   * or a whitespace-separated token string if multi-character tokens are used in `palette`.
   */
  rows: string[]
  /** Destination top-left pixel X (default 0) */
  x?: number
  /** Destination top-left pixel Y (default 0) */
  y?: number
  /** Optional target bounding box to clamp/fit drawing into (e.g. a face's UV pixel rect) */
  clip?: { x: number; y: number; width: number; height: number }
  /** If true, scales the grid nearest-neighbor to exactly fill `clip` when dimensions differ */
  fitToClip?: boolean
  /** Alpha-blend painted pixels over existing pixels instead of replacing (default false) */
  blend?: boolean
}

function tokenizeGridRow(row: string, palette: Record<string, string>): string[] {
  const hasMultiCharKey = Object.keys(palette).some(k => k.length > 1)
  if (hasMultiCharKey) {
    return row.trim().split(/\s+/).filter(Boolean)
  }
  return Array.from(row)
}

/**
 * Paint a symbol-grid pixel art matrix onto a texture (LLM-native ANSI/ASCII style pixel art).
 */
export function paintSymbolGrid(tex: StudioTexture, options: PaintGridOptions): { paintedPixels: number; gridWidth: number; gridHeight: number } {
  const { palette, rows, blend = false, clip, fitToClip = false } = options
  if (rows.length === 0) return { paintedPixels: 0, gridWidth: 0, gridHeight: 0 }

  const tokenized = rows.map(row => tokenizeGridRow(row, palette))
  const gridHeight = tokenized.length
  const gridWidth = Math.max(...tokenized.map(r => r.length), 0)
  if (gridWidth === 0) return { paintedPixels: 0, gridWidth: 0, gridHeight }

  const resolvedPalette = new Map<string, RgbaColor | 'keep'>()
  for (const [sym, val] of Object.entries(palette)) {
    const trimmed = val.trim().toLowerCase()
    if (trimmed === 'keep' || trimmed === 'skip') {
      resolvedPalette.set(sym, 'keep')
    } else {
      resolvedPalette.set(sym, parseColor(val))
    }
  }
  if (!resolvedPalette.has('.')) resolvedPalette.set('.', [0, 0, 0, 0])
  if (!resolvedPalette.has(' ')) resolvedPalette.set(' ', 'keep')

  const baseX = options.x ?? clip?.x ?? 0
  const baseY = options.y ?? clip?.y ?? 0
  const clipMinX = clip ? clip.x : 0
  const clipMinY = clip ? clip.y : 0
  const clipMaxX = clip ? clip.x + clip.width : tex.width
  const clipMaxY = clip ? clip.y + clip.height : tex.height

  let paintedPixels = 0

  if (clip && fitToClip && (gridWidth !== clip.width || gridHeight !== clip.height)) {
    for (let dy = 0; dy < clip.height; dy++) {
      const sy = Math.min(gridHeight - 1, Math.floor((dy * gridHeight) / clip.height))
      const row = tokenized[sy]!
      for (let dx = 0; dx < clip.width; dx++) {
        const sx = Math.min(gridWidth - 1, Math.floor((dx * gridWidth) / clip.width))
        const sym = row[sx]
        if (sym === undefined) continue
        const entry = resolvedPalette.get(sym)
        if (entry === undefined) {
          throw new Error(`Unknown palette symbol "${sym}" at row ${sy}, col ${sx}`)
        }
        if (entry === 'keep') continue
        const px = clip.x + dx
        const py = clip.y + dy
        if (px >= 0 && py >= 0 && px < tex.width && py < tex.height) {
          setPixel(tex, px, py, entry, blend)
          paintedPixels++
        }
      }
    }
    return { paintedPixels, gridWidth, gridHeight }
  }

  for (let sy = 0; sy < gridHeight; sy++) {
    const row = tokenized[sy]!
    for (let sx = 0; sx < row.length; sx++) {
      const sym = row[sx]!
      const entry = resolvedPalette.get(sym)
      if (entry === undefined) {
        throw new Error(`Unknown palette symbol "${sym}" at row ${sy}, col ${sx}`)
      }
      if (entry === 'keep') continue
      const px = baseX + sx
      const py = baseY + sy
      if (px < clipMinX || py < clipMinY || px >= clipMaxX || py >= clipMaxY) continue
      if (px < 0 || py < 0 || px >= tex.width || py >= tex.height) continue
      setPixel(tex, px, py, entry, blend)
      paintedPixels++
    }
  }

  return { paintedPixels, gridWidth, gridHeight }
}

export type PixelOp =
  | { op: 'fill'; color: string; x?: number; y?: number; width?: number; height?: number; blend?: boolean }
  | { op: 'rect_outline'; color: string; x: number; y: number; width: number; height: number; thickness?: number; blend?: boolean }
  | { op: 'line'; color: string; x0: number; y0: number; x1: number; y1: number; blend?: boolean }
  | { op: 'gradient'; from: string; to: string; direction: 'horizontal' | 'vertical' | 'diagonal'; x?: number; y?: number; width?: number; height?: number; blend?: boolean }
  | { op: 'noise'; amount: number; seed?: number; x?: number; y?: number; width?: number; height?: number; monochrome?: boolean }
  | { op: 'hsv_shift'; hue?: number; saturation?: number; value?: number; x?: number; y?: number; width?: number; height?: number }
  | { op: 'replace_color'; from: string; to: string; tolerance?: number; x?: number; y?: number; width?: number; height?: number }
  | { op: 'mirror'; axis: 'x' | 'y'; x?: number; y?: number; width?: number; height?: number }
  | { op: 'grid'; palette: Record<string, string>; rows: string[]; x?: number; y?: number; blend?: boolean; fitToClip?: boolean }

function resolveRect(tex: StudioTexture, op: { x?: number; y?: number; width?: number; height?: number }, clip?: { x: number; y: number; width: number; height: number }) {
  const rx = op.x ?? clip?.x ?? 0
  const ry = op.y ?? clip?.y ?? 0
  const rw = op.width ?? (clip ? clip.width - (rx - clip.x) : tex.width - rx)
  const rh = op.height ?? (clip ? clip.height - (ry - clip.y) : tex.height - ry)
  const x0 = Math.max(0, clip ? Math.max(clip.x, rx) : rx)
  const y0 = Math.max(0, clip ? Math.max(clip.y, ry) : ry)
  const x1 = Math.min(tex.width, clip ? Math.min(clip.x + clip.width, rx + rw) : rx + rw)
  const y1 = Math.min(tex.height, clip ? Math.min(clip.y + clip.height, ry + rh) : ry + rh)
  return { x0, y0, x1, y1, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) }
}

function deterministicRand(seed: number): () => number {
  let state = (seed | 0) || 0x12345678
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const d = max - min
  let h = 0
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6
    else if (max === gn) h = (bn - rn) / d + 2
    else h = (rn - gn) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  const s = max === 0 ? 0 : d / max
  return [h, s, max]
}

function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hn = ((h % 360) + 360) % 360
  const c = v * s
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1))
  const m = v - c
  let r = 0
  let g = 0
  let b = 0
  if (hn < 60) [r, g, b] = [c, x, 0]
  else if (hn < 120) [r, g, b] = [x, c, 0]
  else if (hn < 180) [r, g, b] = [0, c, x]
  else if (hn < 240) [r, g, b] = [0, x, c]
  else if (hn < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  return [clampByte((r + m) * 255), clampByte((g + m) * 255), clampByte((b + m) * 255)]
}

/**
 * Apply a batch of pixel operations to a texture, optionally constrained to a clip rectangle.
 */
export function applyPixelOps(
  tex: StudioTexture,
  ops: PixelOp[],
  clip?: { x: number; y: number; width: number; height: number },
): void {
  for (const op of ops) {
    switch (op.op) {
      case 'fill': {
        const c = parseColor(op.color)
        const r = resolveRect(tex, op, clip)
        for (let y = r.y0; y < r.y1; y++) {
          for (let x = r.x0; x < r.x1; x++) {
            setPixel(tex, x, y, c, op.blend)
          }
        }
        break
      }
      case 'rect_outline': {
        const c = parseColor(op.color)
        const t = Math.max(1, op.thickness ?? 1)
        const bx = (clip ? clip.x : 0) + op.x
        const by = (clip ? clip.y : 0) + op.y
        for (let y = by; y < by + op.height; y++) {
          for (let x = bx; x < bx + op.width; x++) {
            if (x < bx + t || x >= bx + op.width - t || y < by + t || y >= by + op.height - t) {
              if (!clip || (x >= clip.x && y >= clip.y && x < clip.x + clip.width && y < clip.y + clip.height)) {
                setPixel(tex, x, y, c, op.blend)
              }
            }
          }
        }
        break
      }
      case 'line': {
        const c = parseColor(op.color)
        const ox = clip ? clip.x : 0
        const oy = clip ? clip.y : 0
        let x0 = Math.round(ox + op.x0)
        let y0 = Math.round(oy + op.y0)
        const x1 = Math.round(ox + op.x1)
        const y1 = Math.round(oy + op.y1)
        const dx = Math.abs(x1 - x0)
        const dy = -Math.abs(y1 - y0)
        const sx = x0 < x1 ? 1 : -1
        const sy = y0 < y1 ? 1 : -1
        let err = dx + dy
        for (;;) {
          if (!clip || (x0 >= clip.x && y0 >= clip.y && x0 < clip.x + clip.width && y0 < clip.y + clip.height)) {
            setPixel(tex, x0, y0, c, op.blend)
          }
          if (x0 === x1 && y0 === y1) break
          const e2 = 2 * err
          if (e2 >= dy) { err += dy; x0 += sx }
          if (e2 <= dx) { err += dx; y0 += sy }
        }
        break
      }
      case 'gradient': {
        const from = parseColor(op.from)
        const to = parseColor(op.to)
        const r = resolveRect(tex, op, clip)
        for (let y = r.y0; y < r.y1; y++) {
          for (let x = r.x0; x < r.x1; x++) {
            const tx = r.w > 1 ? (x - r.x0) / (r.w - 1) : 0
            const ty = r.h > 1 ? (y - r.y0) / (r.h - 1) : 0
            const t = op.direction === 'horizontal' ? tx : op.direction === 'vertical' ? ty : (tx + ty) / 2
            const c: RgbaColor = [
              clampByte(from[0] + (to[0] - from[0]) * t),
              clampByte(from[1] + (to[1] - from[1]) * t),
              clampByte(from[2] + (to[2] - from[2]) * t),
              clampByte(from[3] + (to[3] - from[3]) * t),
            ]
            setPixel(tex, x, y, c, op.blend)
          }
        }
        break
      }
      case 'noise': {
        const rand = deterministicRand(op.seed ?? 42)
        const r = resolveRect(tex, op, clip)
        const amount = Math.max(0, Math.min(255, op.amount))
        const mono = op.monochrome !== false
        for (let y = r.y0; y < r.y1; y++) {
          for (let x = r.x0; x < r.x1; x++) {
            const p = getPixel(tex, x, y)
            if (p[3] === 0) continue
            if (mono) {
              const delta = (rand() * 2 - 1) * amount
              setPixel(tex, x, y, [clampByte(p[0] + delta), clampByte(p[1] + delta), clampByte(p[2] + delta), p[3]])
            } else {
              setPixel(tex, x, y, [
                clampByte(p[0] + (rand() * 2 - 1) * amount),
                clampByte(p[1] + (rand() * 2 - 1) * amount),
                clampByte(p[2] + (rand() * 2 - 1) * amount),
                p[3],
              ])
            }
          }
        }
        break
      }
      case 'hsv_shift': {
        const r = resolveRect(tex, op, clip)
        const dh = op.hue ?? 0
        const ds = op.saturation ?? 0
        const dv = op.value ?? 0
        for (let y = r.y0; y < r.y1; y++) {
          for (let x = r.x0; x < r.x1; x++) {
            const p = getPixel(tex, x, y)
            if (p[3] === 0) continue
            const [h, s, v] = rgbToHsv(p[0], p[1], p[2])
            const [nr, ng, nb] = hsvToRgb(h + dh, Math.max(0, Math.min(1, s + ds)), Math.max(0, Math.min(1, v + dv)))
            setPixel(tex, x, y, [nr, ng, nb, p[3]])
          }
        }
        break
      }
      case 'replace_color': {
        const from = parseColor(op.from)
        const to = parseColor(op.to)
        const tol = op.tolerance ?? 0
        const r = resolveRect(tex, op, clip)
        for (let y = r.y0; y < r.y1; y++) {
          for (let x = r.x0; x < r.x1; x++) {
            const p = getPixel(tex, x, y)
            const diff = Math.abs(p[0] - from[0]) + Math.abs(p[1] - from[1]) + Math.abs(p[2] - from[2]) + Math.abs(p[3] - from[3])
            if (diff <= tol * 4) {
              setPixel(tex, x, y, to)
            }
          }
        }
        break
      }
      case 'mirror': {
        const r = resolveRect(tex, op, clip)
        const snap = new Uint8Array(r.w * r.h * 4)
        for (let dy = 0; dy < r.h; dy++) {
          for (let dx = 0; dx < r.w; dx++) {
            const p = getPixel(tex, r.x0 + dx, r.y0 + dy)
            const idx = (dy * r.w + dx) * 4
            snap[idx] = p[0]; snap[idx + 1] = p[1]; snap[idx + 2] = p[2]; snap[idx + 3] = p[3]
          }
        }
        for (let dy = 0; dy < r.h; dy++) {
          for (let dx = 0; dx < r.w; dx++) {
            const sx = op.axis === 'x' ? r.w - 1 - dx : dx
            const sy = op.axis === 'y' ? r.h - 1 - dy : dy
            const idx = (sy * r.w + sx) * 4
            setPixel(tex, r.x0 + dx, r.y0 + dy, [snap[idx]!, snap[idx + 1]!, snap[idx + 2]!, snap[idx + 3]!])
          }
        }
        break
      }
      case 'grid': {
        paintSymbolGrid(tex, {
          palette: op.palette,
          rows: op.rows,
          x: op.x !== undefined ? (clip ? clip.x + op.x : op.x) : clip?.x,
          y: op.y !== undefined ? (clip ? clip.y + op.y : op.y) : clip?.y,
          clip,
          blend: op.blend,
          fitToClip: op.fitToClip,
        })
        break
      }
    }
  }
}

const ASCII_SYMBOLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789@#$%&*+=-~^:;!?'

/**
 * Inspect a texture (or sub-region) as a compact LLM-readable symbol grid + palette!
 * Useful when AI imports a vanilla/mod texture and wants to read its exact pixel layout.
 */
export function textureToSymbolGrid(
  tex: StudioTexture,
  region?: { x: number; y: number; width: number; height: number },
): { palette: Record<string, string>; rows: string[]; truncatedColors: boolean } {
  const x0 = Math.max(0, region?.x ?? 0)
  const y0 = Math.max(0, region?.y ?? 0)
  const x1 = Math.min(tex.width, x0 + (region?.width ?? tex.width))
  const y1 = Math.min(tex.height, y0 + (region?.height ?? tex.height))

  const colorToSym = new Map<string, string>()
  const palette: Record<string, string> = {}
  let nextIdx = 0
  let truncatedColors = false

  const getSym = (hex: string): string => {
    if (hex === 'transparent') {
      palette['.'] = 'transparent'
      return '.'
    }
    const existing = colorToSym.get(hex)
    if (existing) return existing
    let sym: string
    if (nextIdx < ASCII_SYMBOLS.length) {
      sym = ASCII_SYMBOLS[nextIdx++]!
    } else {
      sym = `c${nextIdx++}`
      truncatedColors = true
    }
    colorToSym.set(hex, sym)
    palette[sym] = hex
    return sym
  }

  const rawRows: string[][] = []
  for (let y = y0; y < y1; y++) {
    const row: string[] = []
    for (let x = x0; x < x1; x++) {
      row.push(getSym(formatHexColor(getPixel(tex, x, y))))
    }
    rawRows.push(row)
  }

  const sep = truncatedColors ? ' ' : ''
  return {
    palette,
    rows: rawRows.map(r => r.join(sep)),
    truncatedColors,
  }
}
