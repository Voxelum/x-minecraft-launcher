import { encodePng } from './png'
import { createBlankTexture, setPixel, type RgbaColor } from './pixel'
import type { McFaceDirection, McJavaModel, McModelElement, StudioTexture } from './types'

export const ALL_FACES: readonly McFaceDirection[] = ['north', 'south', 'east', 'west', 'up', 'down'] as const

export interface FaceUvRect {
  elementIndex: number
  elementName?: string
  face: McFaceDirection
  /** Minecraft UV coordinates in 0..16 space `[u1, v1, u2, v2]` */
  uv: [number, number, number, number]
  /** Pixel rectangle inside the target texture atlas */
  pixelRect: { x: number; y: number; width: number; height: number }
}

/**
 * Compute natural pixel dimensions `(w, h)` of a cube's face at a given pixel density (pixels per 16 MC units).
 */
export function faceNaturalPixelSize(element: McModelElement, face: McFaceDirection, pixelsPerBlock = 16): { width: number; height: number } {
  const dx = Math.abs(element.to[0] - element.from[0])
  const dy = Math.abs(element.to[1] - element.from[1])
  const dz = Math.abs(element.to[2] - element.from[2])
  const scale = pixelsPerBlock / 16
  let w: number
  let h: number
  switch (face) {
    case 'north':
    case 'south':
      w = dx * scale
      h = dy * scale
      break
    case 'east':
    case 'west':
      w = dz * scale
      h = dy * scale
      break
    case 'up':
    case 'down':
      w = dx * scale
      h = dz * scale
      break
  }
  return {
    width: Math.max(1, Math.round(w)),
    height: Math.max(1, Math.round(h)),
  }
}

export interface AutoPackUvOptions {
  /** Target texture variable key (without `#`), e.g. `"0"` or `"main"`. Default `"0"`. */
  textureKey?: string
  /** Pixel density per 16 MC units (1 block). Default `16` (1px = 1 MC unit). */
  pixelsPerBlock?: number
  /** Padding between packed face rects in pixels. Default `0` (exact pixel-art packing). */
  padding?: number
  /** Minimum atlas power-of-two size (default 16, max 512). */
  minSize?: number
  /** Only pack faces that currently use `#<textureKey>` or have no UV; if true (default), packs all faces on all elements and assigns `#<textureKey>`. */
  assignAllFaces?: boolean
}

export interface AutoPackUvResult {
  textureKey: string
  atlasWidth: number
  atlasHeight: number
  faces: FaceUvRect[]
}

function nextPowerOfTwo(n: number): number {
  let p = 16
  while (p < n && p < 1024) p <<= 1
  return p
}

interface PackItem {
  elementIndex: number
  elementName?: string
  face: McFaceDirection
  width: number
  height: number
}

function tryShelfPack(items: PackItem[], width: number, height: number, padding: number): Map<PackItem, { x: number; y: number }> | null {
  let cursorX = 0
  let cursorY = 0
  let rowHeight = 0
  const placed = new Map<PackItem, { x: number; y: number }>()

  for (const item of items) {
    const w = item.width + padding
    const h = item.height + padding
    if (w > width || h > height) return null
    if (cursorX + item.width > width) {
      cursorX = 0
      cursorY += rowHeight
      rowHeight = 0
    }
    if (cursorY + item.height > height) return null
    placed.set(item, { x: cursorX, y: cursorY })
    cursorX += w
    if (h > rowHeight) rowHeight = h
  }
  return placed
}

/**
 * Automatically pack all element faces of a `McJavaModel` into a clean power-of-two texture atlas
 * with zero overlap and pixel-aligned Minecraft `[u1, v1, u2, v2]` coordinates (0..16 space).
 */
export function autoPackModelUv(model: McJavaModel, options: AutoPackUvOptions = {}): AutoPackUvResult {
  const textureKey = (options.textureKey ?? '0').replace(/^#/, '')
  const pixelsPerBlock = options.pixelsPerBlock ?? 16
  const padding = Math.max(0, Math.round(options.padding ?? 0))
  const minSize = nextPowerOfTwo(options.minSize ?? 16)
  const assignAll = options.assignAllFaces !== false
  const elements = model.elements ?? []

  const items: PackItem[] = []
  elements.forEach((el, elementIndex) => {
    const faceKeys = assignAll ? ALL_FACES : (Object.keys(el.faces) as McFaceDirection[])
    for (const face of faceKeys) {
      if (!assignAll && !el.faces[face]) continue
      const existing = el.faces[face]
      if (!assignAll && existing && existing.texture !== `#${textureKey}` && existing.uv) continue
      const { width, height } = faceNaturalPixelSize(el, face, pixelsPerBlock)
      items.push({
        elementIndex,
        elementName: el.name,
        face,
        width,
        height,
      })
    }
  })

  // Sort tallest first, then widest first for tight shelf packing
  const sorted = [...items].sort((a, b) => (b.height - a.height) || (b.width - a.width))

  const totalArea = sorted.reduce((acc, it) => acc + (it.width + padding) * (it.height + padding), 0)
  let size = Math.max(minSize, nextPowerOfTwo(Math.ceil(Math.sqrt(totalArea))))
  let placed: Map<PackItem, { x: number; y: number }> | null = null
  while (size <= 1024) {
    placed = tryShelfPack(sorted, size, size, padding)
    if (placed) break
    size <<= 1
  }
  if (!placed) {
    throw new Error('Could not pack model UVs within 1024x1024 atlas')
  }

  const atlasWidth = size
  const atlasHeight = size
  const faces: FaceUvRect[] = []

  for (const item of items) {
    const pos = placed.get(item)!
    const u1 = roundUv((pos.x / atlasWidth) * 16)
    const v1 = roundUv((pos.y / atlasHeight) * 16)
    const u2 = roundUv(((pos.x + item.width) / atlasWidth) * 16)
    const v2 = roundUv(((pos.y + item.height) / atlasHeight) * 16)

    const el = elements[item.elementIndex]!
    const prev = el.faces[item.face]
    el.faces[item.face] = {
      ...prev,
      texture: `#${textureKey}`,
      uv: [u1, v1, u2, v2],
    }

    faces.push({
      elementIndex: item.elementIndex,
      elementName: item.elementName,
      face: item.face,
      uv: [u1, v1, u2, v2],
      pixelRect: {
        x: pos.x,
        y: pos.y,
        width: item.width,
        height: item.height,
      },
    })
  }

  return {
    textureKey,
    atlasWidth,
    atlasHeight,
    faces,
  }
}

function roundUv(val: number): number {
  return Math.round(val * 10000) / 10000
}

/**
 * Convert a Minecraft face's UV `[u1, v1, u2, v2]` (in 0..16 space) into a pixel rectangle on a texture.
 * If `face.uv` is omitted, falls back to Minecraft's default auto-UV projection from `from`/`to`.
 */
export function resolveFacePixelRect(
  element: McModelElement,
  face: McFaceDirection,
  texWidth: number,
  texHeight: number,
): { x: number; y: number; width: number; height: number } {
  const faceDef = element.faces[face]
  const uv = faceDef?.uv ?? defaultMinecraftFaceUv(element, face)
  const uMin = Math.min(uv[0], uv[2])
  const uMax = Math.max(uv[0], uv[2])
  const vMin = Math.min(uv[1], uv[3])
  const vMax = Math.max(uv[1], uv[3])
  const x = Math.max(0, Math.min(texWidth - 1, Math.floor((uMin / 16) * texWidth)))
  const y = Math.max(0, Math.min(texHeight - 1, Math.floor((vMin / 16) * texHeight)))
  const x2 = Math.max(x + 1, Math.min(texWidth, Math.ceil((uMax / 16) * texWidth)))
  const y2 = Math.max(y + 1, Math.min(texHeight, Math.ceil((vMax / 16) * texHeight)))
  return { x, y, width: x2 - x, height: y2 - y }
}

/**
 * Standard Minecraft implicit UV derivation when a face omits `uv`.
 */
export function defaultMinecraftFaceUv(element: McModelElement, face: McFaceDirection): [number, number, number, number] {
  const [x1, y1, z1] = element.from
  const [x2, y2, z2] = element.to
  switch (face) {
    case 'north': return [16 - x2, 16 - y2, 16 - x1, 16 - y1]
    case 'south': return [x1, 16 - y2, x2, 16 - y1]
    case 'west': return [z1, 16 - y2, z2, 16 - y1]
    case 'east': return [16 - z2, 16 - y2, 16 - z1, 16 - y1]
    case 'up': return [x1, z1, x2, z2]
    case 'down': return [x1, 16 - z2, x2, 16 - z1]
  }
}

const UV_OVERLAY_PALETTE: RgbaColor[] = [
  [239, 83, 80, 180],
  [66, 165, 245, 180],
  [102, 187, 106, 180],
  [255, 167, 38, 180],
  [171, 71, 188, 180],
  [38, 198, 218, 180],
  [255, 238, 88, 180],
  [236, 64, 122, 180],
]

/**
 * Render an upscaled PNG visualizing a texture alongside (optional) UV face bounding boxes
 * and a checkerboard background for transparency, so an AI vision model can inspect every pixel cleanly.
 */
export function renderTexturePreviewPng(
  tex: StudioTexture,
  options: {
    scale?: number
    uvRects?: Array<{ x: number; y: number; width: number; height: number }>
    showPixelGrid?: boolean
  } = {},
): { png: Uint8Array; width: number; height: number } {
  const targetMax = 512
  const scale = options.scale ?? Math.max(1, Math.min(24, Math.floor(targetMax / Math.max(tex.width, tex.height))))
  const width = tex.width * scale
  const height = tex.height * scale
  const out = createBlankTexture(width, height)

  // Checkerboard background + upscaled nearest-neighbor pixels
  const checkA: RgbaColor = [48, 52, 60, 255]
  const checkB: RgbaColor = [62, 67, 77, 255]
  for (let py = 0; py < tex.height; py++) {
    for (let px = 0; px < tex.width; px++) {
      const i = (py * tex.width + px) * 4
      const sr = tex.rgba[i]!
      const sg = tex.rgba[i + 1]!
      const sb = tex.rgba[i + 2]!
      const sa = tex.rgba[i + 3]! / 255
      const bg = ((px + py) & 1) === 0 ? checkA : checkB
      const r = Math.round(sr * sa + bg[0] * (1 - sa))
      const g = Math.round(sg * sa + bg[1] * (1 - sa))
      const b = Math.round(sb * sa + bg[2] * (1 - sa))
      const color: RgbaColor = [r, g, b, 255]
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const isGrid = options.showPixelGrid && scale >= 6 && (dx === 0 || dy === 0)
          if (isGrid) {
            setPixel(out, px * scale + dx, py * scale + dy, [Math.max(0, r - 24), Math.max(0, g - 24), Math.max(0, b - 24), 255])
          } else {
            setPixel(out, px * scale + dx, py * scale + dy, color)
          }
        }
      }
    }
  }

  // Draw colored 1-2px borders around UV rectangles
  if (options.uvRects) {
    options.uvRects.forEach((rect, idx) => {
      const color = UV_OVERLAY_PALETTE[idx % UV_OVERLAY_PALETTE.length]!
      const x0 = rect.x * scale
      const y0 = rect.y * scale
      const x1 = Math.min(width - 1, (rect.x + rect.width) * scale - 1)
      const y1 = Math.min(height - 1, (rect.y + rect.height) * scale - 1)
      for (let x = x0; x <= x1; x++) {
        setPixel(out, x, y0, color, true)
        setPixel(out, x, y1, color, true)
      }
      for (let y = y0; y <= y1; y++) {
        setPixel(out, x0, y, color, true)
        setPixel(out, x1, y, color, true)
      }
    })
  }

  return {
    png: encodePng(width, height, out.rgba),
    width,
    height,
  }
}
