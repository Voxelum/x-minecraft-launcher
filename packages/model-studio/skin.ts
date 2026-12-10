import { decodePng, encodePng } from './png'
import {
  applyPixelOps,
  createBlankTexture,
  paintSymbolGrid,
  setPixel,
  textureToSymbolGrid,
  type PixelOp,
  type RgbaColor,
} from './pixel'
import { renderTexturePreviewPng } from './uv'
import type { StudioTexture } from './types'

export type SkinModelVariant = 'classic' | 'slim'
export type SkinBodyPart = 'head' | 'body' | 'right_arm' | 'left_arm' | 'right_leg' | 'left_leg'
export type SkinPartLayer = 'base' | 'overlay'
export type SkinFaceName = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom'

export interface SkinRect {
  x: number
  y: number
  width: number
  height: number
}

export interface SkinCanvasLayer {
  id: string
  name: string
  visible: boolean
  /** Layer opacity in `[0, 1]` (default `1`). */
  opacity: number
  /** 64x64 RGBA pixel buffer */
  rgba: Uint8Array
}

export interface SkinProject {
  id: string
  name: string
  /** `'classic'` (Steve 4px arms) or `'slim'` (Alex 3px arms) */
  variant: SkinModelVariant
  description?: string
  /** Ordered bottom-to-top composite layers (e.g. `body`, `clothing`, `accessories`). */
  layers: SkinCanvasLayer[]
  updatedAt: number
}

export interface SerializedSkinLayer {
  id: string
  name: string
  visible: boolean
  opacity: number
  pngBase64: string
}

export interface SerializedSkinProject {
  version: 1
  id: string
  name: string
  variant: SkinModelVariant
  description?: string
  layers: SerializedSkinLayer[]
  updatedAt: number
}

export const SKIN_WIDTH = 64
export const SKIN_HEIGHT = 64

export const ALL_SKIN_PARTS: readonly SkinBodyPart[] = [
  'head',
  'body',
  'right_arm',
  'left_arm',
  'right_leg',
  'left_leg',
] as const

export const ALL_SKIN_FACES: readonly SkinFaceName[] = [
  'front',
  'back',
  'left',
  'right',
  'top',
  'bottom',
] as const

interface BoxUvOrigin {
  u: number
  v: number
  w: number
  h: number
  d: number
}

/**
 * Standard Minecraft 64×64 skin UV origins (`u, v, w, h, d`) for every body part
 * on both `base` (inner skin) and `overlay` (hat / jacket / sleeves / pants),
 * supporting both `'classic'` (4px arm width) and `'slim'` (3px arm width).
 */
export function getSkinPartBox(
  part: SkinBodyPart,
  layer: SkinPartLayer,
  variant: SkinModelVariant,
): BoxUvOrigin {
  const armW = variant === 'slim' ? 3 : 4
  switch (part) {
    case 'head':
      return layer === 'base'
        ? { u: 0, v: 0, w: 8, h: 8, d: 8 }
        : { u: 32, v: 0, w: 8, h: 8, d: 8 }
    case 'body':
      return layer === 'base'
        ? { u: 16, v: 16, w: 8, h: 12, d: 4 }
        : { u: 16, v: 32, w: 8, h: 12, d: 4 }
    case 'right_arm':
      return layer === 'base'
        ? { u: 40, v: 16, w: armW, h: 12, d: 4 }
        : { u: 40, v: 32, w: armW, h: 12, d: 4 }
    case 'left_arm':
      return layer === 'base'
        ? { u: 32, v: 48, w: armW, h: 12, d: 4 }
        : { u: 48, v: 48, w: armW, h: 12, d: 4 }
    case 'right_leg':
      return layer === 'base'
        ? { u: 0, v: 16, w: 4, h: 12, d: 4 }
        : { u: 0, v: 32, w: 4, h: 12, d: 4 }
    case 'left_leg':
      return layer === 'base'
        ? { u: 16, v: 48, w: 4, h: 12, d: 4 }
        : { u: 0, v: 48, w: 4, h: 12, d: 4 }
  }
}

/**
 * Resolve the exact pixel rectangle on the 64×64 Minecraft skin texture for a given
 * `(part, partLayer, face, variant)`.
 *
 * Minecraft skin box UV layout:
 * - top:    `(u + d,           v,     w, d)`
 * - bottom: `(u + d + w,       v,     w, d)`
 * - right:  `(u,               v + d, d, h)` (character's right side)
 * - front:  `(u + d,           v + d, w, h)`
 * - left:   `(u + d + w,       v + d, d, h)` (character's left side)
 * - back:   `(u + d + w + d,   v + d, w, h)`
 */
export function resolveSkinFaceRect(
  part: SkinBodyPart,
  partLayer: SkinPartLayer,
  face: SkinFaceName,
  variant: SkinModelVariant,
): SkinRect {
  const { u, v, w, h, d } = getSkinPartBox(part, partLayer, variant)
  switch (face) {
    case 'top':
      return { x: u + d, y: v, width: w, height: d }
    case 'bottom':
      return { x: u + d + w, y: v, width: w, height: d }
    case 'right':
      return { x: u, y: v + d, width: d, height: h }
    case 'front':
      return { x: u + d, y: v + d, width: w, height: h }
    case 'left':
      return { x: u + d + w, y: v + d, width: d, height: h }
    case 'back':
      return { x: u + d + w + d, y: v + d, width: w, height: h }
  }
}

export function listSkinPartUvMap(variant: SkinModelVariant): Array<{
  part: SkinBodyPart
  partLayer: SkinPartLayer
  faces: Record<SkinFaceName, SkinRect>
}> {
  const out: Array<{
    part: SkinBodyPart
    partLayer: SkinPartLayer
    faces: Record<SkinFaceName, SkinRect>
  }> = []
  for (const part of ALL_SKIN_PARTS) {
    for (const partLayer of ['base', 'overlay'] as const) {
      const faces = {} as Record<SkinFaceName, SkinRect>
      for (const face of ALL_SKIN_FACES) {
        faces[face] = resolveSkinFaceRect(part, partLayer, face, variant)
      }
      out.push({ part, partLayer, faces })
    }
  }
  return out
}

export function createBlankSkinLayer(id: string, name?: string, opacity = 1): SkinCanvasLayer {
  return {
    id,
    name: name || id,
    visible: true,
    opacity: Math.max(0, Math.min(1, opacity)),
    rgba: new Uint8Array(SKIN_WIDTH * SKIN_HEIGHT * 4),
  }
}

/**
 * Upgrade a legacy 64×32 Minecraft skin PNG to modern 64×64 format by copying right_arm -> left_arm
 * and right_leg -> left_leg (preserving horizontal flip as Minecraft does).
 */
export function normalizeSkinImageTo64x64(decoded: { width: number; height: number; rgba: Uint8Array }): Uint8Array {
  if (decoded.width === SKIN_WIDTH && decoded.height === SKIN_HEIGHT) {
    return new Uint8Array(decoded.rgba)
  }
  if (decoded.width === 64 && decoded.height === 32) {
    const out = new Uint8Array(SKIN_WIDTH * SKIN_HEIGHT * 4)
    out.set(decoded.rgba.subarray(0, 64 * 32 * 4), 0)
    // Copy right_leg (0,16 16x16) -> left_leg (16,48 16x16) and right_arm (40,16 16x16) -> left_arm (32,48 16x16)
    const copyBlock = (sx: number, sy: number, dx: number, dy: number, w: number, h: number) => {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const si = ((sy + y) * 64 + (sx + x)) * 4
          const di = ((dy + y) * 64 + (dx + x)) * 4
          out[di] = decoded.rgba[si]!
          out[di + 1] = decoded.rgba[si + 1]!
          out[di + 2] = decoded.rgba[si + 2]!
          out[di + 3] = decoded.rgba[si + 3]!
        }
      }
    }
    copyBlock(0, 16, 16, 48, 16, 16)
    copyBlock(40, 16, 32, 48, 16, 16)
    return out
  }
  throw new Error(`Unsupported Minecraft skin dimensions: ${decoded.width}x${decoded.height} (expected 64x64 or legacy 64x32)`)
}

export function createSkinProject(options: {
  id: string
  name?: string
  variant?: SkinModelVariant
  description?: string
  initialPng?: Uint8Array
  layers?: Array<{ id: string; name?: string }>
}): SkinProject {
  const variant: SkinModelVariant = options.variant === 'slim' ? 'slim' : 'classic'
  let layers: SkinCanvasLayer[]

  if (options.initialPng) {
    const decoded = decodePng(options.initialPng)
    const baseRgba = normalizeSkinImageTo64x64(decoded)
    const baseLayer = createBlankSkinLayer('base', 'Base Skin')
    baseLayer.rgba = baseRgba
    layers = [
      baseLayer,
      createBlankSkinLayer('overlay', 'Clothing & Accessories'),
    ]
  } else if (options.layers && options.layers.length > 0) {
    layers = options.layers.map(l => createBlankSkinLayer(l.id, l.name ?? l.id))
  } else {
    layers = [
      createBlankSkinLayer('base', 'Base Skin'),
      createBlankSkinLayer('clothing', 'Clothing & Armor'),
      createBlankSkinLayer('accessories', 'Hair & Accessories'),
    ]
  }

  return {
    id: options.id,
    name: options.name?.trim() || options.id,
    variant,
    description: options.description,
    layers,
    updatedAt: Date.now(),
  }
}

/**
 * Flatten all visible layers of a `SkinProject` bottom-to-top using Porter-Duff `source-over`
 * alpha compositing (with per-layer opacity) into a single 64×64 RGBA `StudioTexture`.
 */
export function flattenSkinProject(project: SkinProject): StudioTexture {
  const out = createBlankTexture(SKIN_WIDTH, SKIN_HEIGHT)
  const dst = out.rgba

  for (const layer of project.layers) {
    if (!layer.visible || layer.opacity <= 0) continue
    const src = layer.rgba
    const layerAlpha = Math.max(0, Math.min(1, layer.opacity))

    for (let i = 0; i < dst.length; i += 4) {
      const sa = (src[i + 3]! / 255) * layerAlpha
      if (sa <= 0) continue
      const da = dst[i + 3]! / 255
      const outA = sa + da * (1 - sa)
      if (outA <= 0) continue
      dst[i] = Math.round((src[i]! * sa + dst[i]! * da * (1 - sa)) / outA)
      dst[i + 1] = Math.round((src[i + 1]! * sa + dst[i + 1]! * da * (1 - sa)) / outA)
      dst[i + 2] = Math.round((src[i + 2]! * sa + dst[i + 2]! * da * (1 - sa)) / outA)
      dst[i + 3] = Math.round(outA * 255)
    }
  }
  return out
}

export function encodeSkinProjectPng(project: SkinProject): Uint8Array {
  const flat = flattenSkinProject(project)
  return encodePng(SKIN_WIDTH, SKIN_HEIGHT, flat.rgba)
}

export interface SkinPaintTarget {
  part: SkinBodyPart
  /** `'base'` (inner skin) or `'overlay'` (hat/jacket/sleeves/pants 2nd layer). Default `'base'`. */
  partLayer?: SkinPartLayer
  /** Face directions to paint (`'all'` = all 6, `'sides'` = front/back/left/right). Default `['all']`. */
  faces?: Array<SkinFaceName | 'sides' | 'all'>
  grid?: {
    palette: Record<string, string>
    rows: string[]
    x?: number
    y?: number
    blend?: boolean
    fitToClip?: boolean
  }
  ops?: PixelOp[]
}

export function findSkinLayer(project: SkinProject, layerId?: string): SkinCanvasLayer {
  if (!layerId) {
    const firstVisible = project.layers.find(l => l.visible) ?? project.layers[0]
    if (!firstVisible) throw new Error(`Skin project "${project.id}" has no layers`)
    return firstVisible
  }
  const found = project.layers.find(l => l.id === layerId || l.name === layerId)
  if (!found) {
    throw new Error(`Skin layer "${layerId}" not found. Available layers: ${project.layers.map(l => l.id).join(', ')}`)
  }
  return found
}

function expandSkinFaces(raw?: Array<SkinFaceName | 'sides' | 'all'>): SkinFaceName[] {
  if (!raw || raw.length === 0) return [...ALL_SKIN_FACES]
  const set = new Set<SkinFaceName>()
  for (const f of raw) {
    if (f === 'all') ALL_SKIN_FACES.forEach(d => set.add(d))
    else if (f === 'sides') (['front', 'back', 'left', 'right'] as const).forEach(d => set.add(d))
    else set.add(f)
  }
  return [...set]
}

/**
 * Paint targeted body parts / faces (base or overlay) onto a specific canvas layer of a `SkinProject`.
 */
export function paintSkinParts(
  project: SkinProject,
  layerId: string | undefined,
  targets: SkinPaintTarget[],
): { layerId: string; paintedPixels: number; paintedFaceCount: number } {
  const layer = findSkinLayer(project, layerId)
  const tex: StudioTexture = { width: SKIN_WIDTH, height: SKIN_HEIGHT, rgba: layer.rgba }
  let paintedPixels = 0
  let paintedFaceCount = 0

  for (const t of targets) {
    const partLayer: SkinPartLayer = t.partLayer ?? 'base'
    const faces = expandSkinFaces(t.faces)
    for (const face of faces) {
      const rect = resolveSkinFaceRect(t.part, partLayer, face, project.variant)
      if (t.grid) {
        const res = paintSymbolGrid(tex, {
          palette: t.grid.palette,
          rows: t.grid.rows,
          x: t.grid.x,
          y: t.grid.y,
          clip: rect,
          fitToClip: t.grid.fitToClip ?? true,
          blend: t.grid.blend,
        })
        paintedPixels += res.paintedPixels
      }
      if (t.ops && t.ops.length > 0) {
        const localOps = t.ops.map((op) => {
          const clone: Record<string, unknown> = { ...op }
          if (typeof clone.x === 'number') clone.x = rect.x + clone.x
          if (typeof clone.y === 'number') clone.y = rect.y + clone.y
          if (typeof clone.x0 === 'number') clone.x0 = rect.x + clone.x0
          if (typeof clone.y0 === 'number') clone.y0 = rect.y + clone.y0
          if (typeof clone.x1 === 'number') clone.x1 = rect.x + clone.x1
          if (typeof clone.y1 === 'number') clone.y1 = rect.y + clone.y1
          return clone as PixelOp
        })
        applyPixelOps(tex, localOps, rect)
      }
      paintedFaceCount++
    }
  }
  return { layerId: layer.id, paintedPixels, paintedFaceCount }
}

/**
 * Copy a limb's painted pixels from right -> left (or left -> right) across a layer,
 * automatically mirroring front/back/top/bottom horizontally and swapping left/right outer faces.
 */
export function mirrorSkinLimb(
  project: SkinProject,
  options: {
    layerId?: string
    limb: 'arm' | 'leg'
    from?: 'right' | 'left'
    partLayers?: SkinPartLayer[]
  },
): { layerId: string; copiedPixels: number } {
  const layer = findSkinLayer(project, options.layerId)
  const fromSide = options.from ?? 'right'
  const toSide = fromSide === 'right' ? 'left' : 'right'
  const srcPart: SkinBodyPart = `${fromSide}_${options.limb}`
  const dstPart: SkinBodyPart = `${toSide}_${options.limb}`
  const partLayers = options.partLayers && options.partLayers.length > 0
    ? options.partLayers
    : (['base', 'overlay'] as const)

  const facePairs: Array<[SkinFaceName, SkinFaceName, boolean]> = [
    ['front', 'front', true],
    ['back', 'back', true],
    ['top', 'top', true],
    ['bottom', 'bottom', true],
    ['left', 'right', true],
    ['right', 'left', true],
  ]

  const srcCopy = new Uint8Array(layer.rgba)
  let copiedPixels = 0

  for (const pl of partLayers) {
    for (const [sf, df, flipX] of facePairs) {
      const sr = resolveSkinFaceRect(srcPart, pl, sf, project.variant)
      const dr = resolveSkinFaceRect(dstPart, pl, df, project.variant)
      const w = Math.min(sr.width, dr.width)
      const h = Math.min(sr.height, dr.height)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const sx = sr.x + (flipX ? (w - 1 - x) : x)
          const sy = sr.y + y
          const dx = dr.x + x
          const dy = dr.y + y
          const si = (sy * SKIN_WIDTH + sx) * 4
          const di = (dy * SKIN_WIDTH + dx) * 4
          layer.rgba[di] = srcCopy[si]!
          layer.rgba[di + 1] = srcCopy[si + 1]!
          layer.rgba[di + 2] = srcCopy[si + 2]!
          layer.rgba[di + 3] = srcCopy[si + 3]!
          copiedPixels++
        }
      }
    }
  }
  return { layerId: layer.id, copiedPixels }
}

/**
 * Clear a region (or an entire body part's base/overlay faces) to transparent pixels on a canvas layer.
 */
export function convertSkinVariant(
  project: SkinProject,
  targetVariant: SkinModelVariant,
): SkinProject {
  if (project.variant === targetVariant) return project
  const srcVariant = project.variant
  const armParts: readonly SkinBodyPart[] = ['right_arm', 'left_arm']
  const partLayers: readonly SkinPartLayer[] = ['base', 'overlay']

  for (const layer of project.layers) {
    const srcRgba = new Uint8Array(layer.rgba)
    // Clear old arm regions before writing remapped UVs so no stray edge pixels remain
    for (const part of armParts) {
      for (const pl of partLayers) {
        for (const face of ALL_SKIN_FACES) {
          const oldRect = resolveSkinFaceRect(part, pl, face, srcVariant)
          for (let y = oldRect.y; y < oldRect.y + oldRect.height; y++) {
            for (let x = oldRect.x; x < oldRect.x + oldRect.width; x++) {
              const di = (y * SKIN_WIDTH + x) * 4
              layer.rgba[di] = 0
              layer.rgba[di + 1] = 0
              layer.rgba[di + 2] = 0
              layer.rgba[di + 3] = 0
            }
          }
        }
      }
    }
    // Nearest-neighbor resample each arm face from srcVariant UV rect to targetVariant UV rect
    for (const part of armParts) {
      for (const pl of partLayers) {
        for (const face of ALL_SKIN_FACES) {
          const sRect = resolveSkinFaceRect(part, pl, face, srcVariant)
          const dRect = resolveSkinFaceRect(part, pl, face, targetVariant)
          for (let dy = 0; dy < dRect.height; dy++) {
            const sy = Math.min(sRect.height - 1, Math.floor((dy * sRect.height) / dRect.height))
            for (let dx = 0; dx < dRect.width; dx++) {
              const sx = Math.min(sRect.width - 1, Math.floor((dx * sRect.width) / dRect.width))
              const si = ((sRect.y + sy) * SKIN_WIDTH + (sRect.x + sx)) * 4
              const di = ((dRect.y + dy) * SKIN_WIDTH + (dRect.x + dx)) * 4
              layer.rgba[di] = srcRgba[si]!
              layer.rgba[di + 1] = srcRgba[si + 1]!
              layer.rgba[di + 2] = srcRgba[si + 2]!
              layer.rgba[di + 3] = srcRgba[si + 3]!
            }
          }
        }
      }
    }
  }
  project.variant = targetVariant
  return project
}

export function clearSkinRegion(
  project: SkinProject,
  options: {
    layerId?: string
    part?: SkinBodyPart
    partLayer?: SkinPartLayer
    faces?: Array<SkinFaceName | 'sides' | 'all'>
    rect?: SkinRect
  },
): { layerId: string; clearedPixels: number } {
  const layer = findSkinLayer(project, options.layerId)
  const tex: StudioTexture = { width: SKIN_WIDTH, height: SKIN_HEIGHT, rgba: layer.rgba }
  const transparent: RgbaColor = [0, 0, 0, 0]
  let clearedPixels = 0

  const clearRect = (r: SkinRect) => {
    for (let y = r.y; y < r.y + r.height; y++) {
      for (let x = r.x; x < r.x + r.width; x++) {
        setPixel(tex, x, y, transparent, false)
        clearedPixels++
      }
    }
  }

  if (options.rect) {
    clearRect(options.rect)
  } else if (options.part) {
    const partLayer = options.partLayer ?? 'base'
    for (const face of expandSkinFaces(options.faces)) {
      clearRect(resolveSkinFaceRect(options.part, partLayer, face, project.variant))
    }
  } else {
    layer.rgba.fill(0)
    clearedPixels = SKIN_WIDTH * SKIN_HEIGHT
  }
  return { layerId: layer.id, clearedPixels }
}

export function inspectSkinPartGrid(
  project: SkinProject,
  options: {
    part: SkinBodyPart
    partLayer?: SkinPartLayer
    face: SkinFaceName
    layerId?: string
  },
) {
  const rect = resolveSkinFaceRect(options.part, options.partLayer ?? 'base', options.face, project.variant)
  const tex: StudioTexture = options.layerId
    ? { width: SKIN_WIDTH, height: SKIN_HEIGHT, rgba: findSkinLayer(project, options.layerId).rgba }
    : flattenSkinProject(project)
  return {
    rect,
    ...textureToSymbolGrid(tex, rect),
  }
}

export function renderSkinSheetPreviewPng(project: SkinProject, showUvBoxes = true): {
  png: Uint8Array
  width: number
  height: number
} {
  const flat = flattenSkinProject(project)
  const uvRects: SkinRect[] = []
  if (showUvBoxes) {
    for (const part of ALL_SKIN_PARTS) {
      for (const pl of ['base', 'overlay'] as const) {
        for (const face of ALL_SKIN_FACES) {
          uvRects.push(resolveSkinFaceRect(part, pl, face, project.variant))
        }
      }
    }
  }
  return renderTexturePreviewPng(flat, {
    scale: 8,
    uvRects: showUvBoxes ? uvRects : undefined,
    showPixelGrid: true,
  })
}

export function serializeSkinProject(project: SkinProject): SerializedSkinProject {
  return {
    version: 1,
    id: project.id,
    name: project.name,
    variant: project.variant,
    description: project.description,
    layers: project.layers.map(layer => ({
      id: layer.id,
      name: layer.name,
      visible: layer.visible,
      opacity: layer.opacity,
      pngBase64: Buffer.from(encodePng(SKIN_WIDTH, SKIN_HEIGHT, layer.rgba)).toString('base64'),
    })),
    updatedAt: project.updatedAt,
  }
}

export function deserializeSkinProject(data: SerializedSkinProject): SkinProject {
  return {
    id: data.id,
    name: data.name || data.id,
    variant: data.variant === 'slim' ? 'slim' : 'classic',
    description: data.description,
    layers: (data.layers ?? []).map((layer) => {
      const decoded = decodePng(new Uint8Array(Buffer.from(layer.pngBase64, 'base64')))
      return {
        id: layer.id,
        name: layer.name || layer.id,
        visible: layer.visible !== false,
        opacity: typeof layer.opacity === 'number' ? Math.max(0, Math.min(1, layer.opacity)) : 1,
        rgba: normalizeSkinImageTo64x64(decoded),
      }
    }),
    updatedAt: data.updatedAt ?? Date.now(),
  }
}
