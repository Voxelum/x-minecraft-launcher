export interface McModelFace {
  uv?: [number, number, number, number]
  texture: string
  cullface?: McFaceDirection
  rotation?: 0 | 90 | 180 | 270
  tintindex?: number
}

export type McFaceDirection = 'down' | 'up' | 'north' | 'south' | 'west' | 'east'

export type McAxis = 'x' | 'y' | 'z'

export type McVec3 = [number, number, number]

export interface McModelElementRotation {
  origin: McVec3
  axis: McAxis
  angle: number
  rescale?: boolean
}

export interface McModelElement {
  /** Optional semantic name (standard MC ignores unknown keys; kept for AI editing & stripped on strict export if desired) */
  name?: string
  /** Optional lightweight group tag for batch transform/mirror operations (not exported into vanilla MC JSON) */
  group?: string
  from: McVec3
  to: McVec3
  rotation?: McModelElementRotation
  shade?: boolean
  light_emission?: number
  faces: Partial<Record<McFaceDirection, McModelFace>>
}

export interface McModelTransform {
  rotation?: McVec3
  translation?: McVec3
  scale?: McVec3
}

export type McDisplaySlot =
  | 'thirdperson_righthand'
  | 'thirdperson_lefthand'
  | 'firstperson_righthand'
  | 'firstperson_lefthand'
  | 'gui'
  | 'head'
  | 'ground'
  | 'fixed'

export type McModelDisplay = Partial<Record<McDisplaySlot, McModelTransform>>

/**
 * Native Minecraft Java model JSON shape (`assets/<ns>/models/<kind>/<name>.json`).
 */
export interface McJavaModel {
  parent?: string
  ambientocclusion?: boolean
  gui_light?: 'front' | 'side'
  display?: McModelDisplay
  textures?: Record<string, string>
  elements?: McModelElement[]
  overrides?: Array<{
    predicate: Record<string, number>
    model: string
  }>
}

export interface McTextureAnimationFrame {
  index: number
  time?: number
}

export interface McTextureMcmeta {
  animation?: {
    interpolate?: boolean
    width?: number
    height?: number
    frametime?: number
    frames?: Array<number | McTextureAnimationFrame>
  }
  texture?: {
    blur?: boolean
    clamp?: boolean
  }
}

export interface StudioTexture {
  width: number
  height: number
  /** RGBA byte buffer of length `width * height * 4` */
  rgba: Uint8Array
  mcmeta?: McTextureMcmeta
}

/**
 * Serialized form of `StudioTexture` for JSON persistence (base64 PNG).
 */
export interface SerializedStudioTexture {
  width: number
  height: number
  pngBase64: string
  mcmeta?: McTextureMcmeta
}

/**
 * A single Minecraft model workspace project:
 * native `McJavaModel` + in-memory textures + minimal metadata.
 */
export interface ModelProject {
  id: string
  namespace: string
  /** Resource path under `models/`, e.g. `item/cyber_sword` or `block/lantern` */
  modelPath: string
  /** Native Minecraft Java model */
  model: McJavaModel
  /**
   * Project-local textures keyed by Minecraft texture resource path
   * (e.g. `mynamespace:item/cyber_sword` or `item/cyber_sword`).
   */
  textures: Record<string, StudioTexture>
  /** Optional pack description / metadata */
  description?: string
  updatedAt: number
}

export interface SerializedModelProject {
  id: string
  namespace: string
  modelPath: string
  model: McJavaModel
  textures: Record<string, SerializedStudioTexture>
  description?: string
  updatedAt: number
}

export interface ModelValidationIssue {
  severity: 'error' | 'warning'
  code: string
  message: string
  elementIndex?: number
  elementName?: string
  face?: McFaceDirection
}

export interface ModelValidationResult {
  valid: boolean
  issues: ModelValidationIssue[]
  stats: {
    elementCount: number
    faceCount: number
    textureCount: number
    bounds: { min: McVec3; max: McVec3 } | null
  }
}
