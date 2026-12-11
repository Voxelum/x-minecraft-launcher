import { ALL_FACES } from './uv'
import type {
  McAxis,
  McDisplaySlot,
  McFaceDirection,
  McJavaModel,
  McModelDisplay,
  McModelElement,
  McModelFace,
  McVec3,
  ModelValidationIssue,
  ModelValidationResult,
} from './types'

export type DisplayPresetName =
  | 'block'
  | 'item_generated'
  | 'item_handheld'
  | 'item_sword'
  | 'head_hat'

export const DISPLAY_PRESETS: Record<DisplayPresetName, McModelDisplay> = {
  block: {
    gui: { rotation: [30, 225, 0], translation: [0, 0, 0], scale: [0.625, 0.625, 0.625] },
    ground: { rotation: [0, 0, 0], translation: [0, 3, 0], scale: [0.25, 0.25, 0.25] },
    fixed: { rotation: [0, 0, 0], translation: [0, 0, 0], scale: [0.5, 0.5, 0.5] },
    thirdperson_righthand: { rotation: [75, 45, 0], translation: [0, 2.5, 0], scale: [0.375, 0.375, 0.375] },
    thirdperson_lefthand: { rotation: [75, 45, 0], translation: [0, 2.5, 0], scale: [0.375, 0.375, 0.375] },
    firstperson_righthand: { rotation: [0, 45, 0], translation: [0, 0, 0], scale: [0.4, 0.4, 0.4] },
    firstperson_lefthand: { rotation: [0, 225, 0], translation: [0, 0, 0], scale: [0.4, 0.4, 0.4] },
  },
  item_generated: {
    ground: { rotation: [0, 0, 0], translation: [0, 2, 0], scale: [0.5, 0.5, 0.5] },
    head: { rotation: [0, 180, 0], translation: [0, 13, 7], scale: [1, 1, 1] },
    thirdperson_righthand: { rotation: [0, 0, 0], translation: [0, 3, 1], scale: [0.55, 0.55, 0.55] },
    thirdperson_lefthand: { rotation: [0, 0, 0], translation: [0, 3, 1], scale: [0.55, 0.55, 0.55] },
    firstperson_righthand: { rotation: [0, -90, 25], translation: [1.13, 3.2, 1.13], scale: [0.68, 0.68, 0.68] },
    firstperson_lefthand: { rotation: [0, 90, -25], translation: [1.13, 3.2, 1.13], scale: [0.68, 0.68, 0.68] },
    fixed: { rotation: [0, 180, 0], translation: [0, 0, 0], scale: [1, 1, 1] },
  },
  item_handheld: {
    thirdperson_righthand: { rotation: [0, -90, 55], translation: [0, 4, 0.5], scale: [0.85, 0.85, 0.85] },
    thirdperson_lefthand: { rotation: [0, 90, -55], translation: [0, 4, 0.5], scale: [0.85, 0.85, 0.85] },
    firstperson_righthand: { rotation: [0, -90, 25], translation: [1.13, 3.2, 1.13], scale: [0.68, 0.68, 0.68] },
    firstperson_lefthand: { rotation: [0, 90, -25], translation: [1.13, 3.2, 1.13], scale: [0.68, 0.68, 0.68] },
    gui: { rotation: [30, 225, 0], translation: [0, 0, 0], scale: [0.625, 0.625, 0.625] },
    ground: { rotation: [0, 0, 0], translation: [0, 3, 0], scale: [0.35, 0.35, 0.35] },
    fixed: { rotation: [0, 0, 0], translation: [0, 0, 0], scale: [0.65, 0.65, 0.65] },
  },
  item_sword: {
    thirdperson_righthand: { rotation: [0, 0, 0], translation: [0, 3, 1], scale: [0.85, 0.85, 0.85] },
    thirdperson_lefthand: { rotation: [0, 0, 0], translation: [0, 3, 1], scale: [0.85, 0.85, 0.85] },
    firstperson_righthand: { rotation: [-10, -15, 0], translation: [1.5, 3, 0], scale: [0.7, 0.7, 0.7] },
    firstperson_lefthand: { rotation: [-10, 15, 0], translation: [1.5, 3, 0], scale: [0.7, 0.7, 0.7] },
    gui: { rotation: [0, 0, -45], translation: [0, 0, 0], scale: [0.75, 0.75, 0.75] },
    ground: { rotation: [0, 0, 45], translation: [0, 4, 0], scale: [0.4, 0.4, 0.4] },
    fixed: { rotation: [0, 0, 45], translation: [0, 0, 0], scale: [0.75, 0.75, 0.75] },
  },
  head_hat: {
    head: { rotation: [0, 0, 0], translation: [0, 14, 0], scale: [1.05, 1.05, 1.05] },
    gui: { rotation: [30, 225, 0], translation: [0, 0, 0], scale: [0.65, 0.65, 0.65] },
    ground: { rotation: [0, 0, 0], translation: [0, 3, 0], scale: [0.35, 0.35, 0.35] },
    thirdperson_righthand: { rotation: [75, 45, 0], translation: [0, 2.5, 0], scale: [0.4, 0.4, 0.4] },
    firstperson_righthand: { rotation: [0, 45, 0], translation: [0, 0, 0], scale: [0.45, 0.45, 0.45] },
  },
}

export type ModelEditOp =
  | {
      op: 'add_elements'
      elements: Array<{
        name?: string
        group?: string
        from: McVec3
        to: McVec3
        rotation?: McModelElement['rotation']
        shade?: boolean
        light_emission?: number
        /** Shorthand: fill all 6 faces with this texture key (e.g. `"#0"`) if `faces` not provided */
        texture?: string
        faces?: Partial<Record<McFaceDirection, McModelFace>>
      }>
    }
  | {
      op: 'update_element'
      /** Match by element name or 0-based index */
      target: string | number
      patch: Partial<Omit<McModelElement, 'faces'>> & {
        faces?: Partial<Record<McFaceDirection, McModelFace | null>>
      }
    }
  | {
      op: 'remove_elements'
      /** Element names, group tags (prefixed with `group:`), or 0-based indices */
      targets: Array<string | number>
    }
  | {
      op: 'translate'
      /** Optional element name, `group:<name>`, or omit to move entire model */
      target?: string
      delta: McVec3
    }
  | {
      op: 'scale'
      target?: string
      factor: number | McVec3
      origin?: McVec3
    }
  | {
      op: 'mirror'
      /** Element name, `group:<name>`, or omit for entire model */
      target?: string
      axis: McAxis
      /** Mirror plane coordinate along `axis` (default `8`, center of a Minecraft block) */
      plane?: number
      /** If true, duplicates mirrored elements instead of replacing in-place */
      duplicate?: boolean
      /** Optional suffix or replacement group name for duplicated elements */
      newGroup?: string
      nameSuffix?: string
    }
  | {
      op: 'set_textures'
      textures: Record<string, string | null>
    }
  | {
      op: 'set_display'
      preset?: DisplayPresetName
      slots?: Partial<Record<McDisplaySlot, McModelDisplay[McDisplaySlot] | null>>
    }
  | {
      op: 'set_meta'
      parent?: string | null
      ambientocclusion?: boolean
      gui_light?: 'front' | 'side' | null
    }

function matchElements(elements: McModelElement[], target?: string): number[] {
  if (!target) return elements.map((_, i) => i)
  if (target.startsWith('group:')) {
    const groupName = target.slice('group:'.length)
    return elements.reduce<number[]>((acc, el, i) => {
      if (el.group === groupName) acc.push(i)
      return acc
    }, [])
  }
  const byName = elements.findIndex(el => el.name === target)
  if (byName >= 0) return [byName]
  const byGroup = elements.reduce<number[]>((acc, el, i) => {
    if (el.group === target) acc.push(i)
    return acc
  }, [])
  return byGroup
}

function findElementIndex(elements: McModelElement[], target: string | number): number {
  if (typeof target === 'number') {
    return target >= 0 && target < elements.length ? target : -1
  }
  return elements.findIndex(el => el.name === target)
}

function flipFaceDirection(dir: McFaceDirection, axis: McAxis): McFaceDirection {
  if (axis === 'x') {
    if (dir === 'east') return 'west'
    if (dir === 'west') return 'east'
  } else if (axis === 'y') {
    if (dir === 'up') return 'down'
    if (dir === 'down') return 'up'
  } else if (axis === 'z') {
    if (dir === 'north') return 'south'
    if (dir === 'south') return 'north'
  }
  return dir
}

function mirrorElement(el: McModelElement, axis: McAxis, plane: number): McModelElement {
  const axisIdx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2
  const next: McModelElement = structuredClone(el)
  const a = 2 * plane - el.to[axisIdx]
  const b = 2 * plane - el.from[axisIdx]
  next.from[axisIdx] = Math.min(a, b)
  next.to[axisIdx] = Math.max(a, b)
  if (next.rotation) {
    next.rotation.origin[axisIdx] = 2 * plane - next.rotation.origin[axisIdx]
    if (next.rotation.axis !== axis) {
      next.rotation.angle = -next.rotation.angle
    }
  }
  const newFaces: Partial<Record<McFaceDirection, McModelFace>> = {}
  for (const [rawDir, face] of Object.entries(el.faces)) {
    if (!face) continue
    const dir = rawDir as McFaceDirection
    const mappedDir = flipFaceDirection(dir, axis)
    const cloned = structuredClone(face)
    if (cloned.cullface) {
      cloned.cullface = flipFaceDirection(cloned.cullface, axis)
    }
    newFaces[mappedDir] = cloned
  }
  next.faces = newFaces
  return next
}

function normalizeBox(from: McVec3, to: McVec3): [McVec3, McVec3] {
  return [
    [Math.min(from[0], to[0]), Math.min(from[1], to[1]), Math.min(from[2], to[2])],
    [Math.max(from[0], to[0]), Math.max(from[1], to[1]), Math.max(from[2], to[2])],
  ]
}

/**
 * Apply a batch of atomic edit operations to a native `McJavaModel`.
 */
export function applyModelEditOps(model: McJavaModel, ops: ModelEditOp[]): { applied: number } {
  if (!model.elements) model.elements = []
  let applied = 0

  for (const op of ops) {
    switch (op.op) {
      case 'add_elements': {
        for (const spec of op.elements) {
          const [from, to] = normalizeBox(spec.from, spec.to)
          const faces: Partial<Record<McFaceDirection, McModelFace>> = {}
          if (spec.faces) {
            for (const [k, v] of Object.entries(spec.faces)) {
              if (v) faces[k as McFaceDirection] = structuredClone(v)
            }
          } else {
            const defaultTex = spec.texture ?? '#0'
            for (const dir of ALL_FACES) {
              faces[dir] = { texture: defaultTex }
            }
          }
          const element: McModelElement = {
            ...(spec.name ? { name: spec.name } : {}),
            ...(spec.group ? { group: spec.group } : {}),
            from,
            to,
            ...(spec.rotation ? { rotation: structuredClone(spec.rotation) } : {}),
            ...(spec.shade !== undefined ? { shade: spec.shade } : {}),
            ...(spec.light_emission !== undefined ? { light_emission: spec.light_emission } : {}),
            faces,
          }
          model.elements.push(element)
        }
        applied++
        break
      }
      case 'update_element': {
        const idx = findElementIndex(model.elements, op.target)
        if (idx < 0) throw new Error(`Element not found: ${String(op.target)}`)
        const el = model.elements[idx]!
        if (op.patch.name !== undefined) el.name = op.patch.name
        if (op.patch.group !== undefined) el.group = op.patch.group
        if (op.patch.from || op.patch.to) {
          const [from, to] = normalizeBox(op.patch.from ?? el.from, op.patch.to ?? el.to)
          el.from = from
          el.to = to
        }
        if ('rotation' in op.patch) el.rotation = op.patch.rotation ? structuredClone(op.patch.rotation) : undefined
        if (op.patch.shade !== undefined) el.shade = op.patch.shade
        if (op.patch.light_emission !== undefined) el.light_emission = op.patch.light_emission
        if (op.patch.faces) {
          for (const [dir, val] of Object.entries(op.patch.faces)) {
            if (val === null) {
              delete el.faces[dir as McFaceDirection]
            } else if (val) {
              el.faces[dir as McFaceDirection] = structuredClone(val)
            }
          }
        }
        applied++
        break
      }
      case 'remove_elements': {
        const toRemove = new Set<number>()
        for (const target of op.targets) {
          if (typeof target === 'number') {
            if (target >= 0 && target < model.elements.length) toRemove.add(target)
          } else {
            for (const i of matchElements(model.elements, target)) toRemove.add(i)
          }
        }
        model.elements = model.elements.filter((_, i) => !toRemove.has(i))
        applied++
        break
      }
      case 'translate': {
        const indices = matchElements(model.elements, op.target)
        for (const i of indices) {
          const el = model.elements[i]!
          el.from = [el.from[0] + op.delta[0], el.from[1] + op.delta[1], el.from[2] + op.delta[2]]
          el.to = [el.to[0] + op.delta[0], el.to[1] + op.delta[1], el.to[2] + op.delta[2]]
          if (el.rotation) {
            el.rotation.origin = [
              el.rotation.origin[0] + op.delta[0],
              el.rotation.origin[1] + op.delta[1],
              el.rotation.origin[2] + op.delta[2],
            ]
          }
        }
        applied++
        break
      }
      case 'scale': {
        const indices = matchElements(model.elements, op.target)
        const factor: McVec3 = typeof op.factor === 'number' ? [op.factor, op.factor, op.factor] : op.factor
        const origin: McVec3 = op.origin ?? [8, 0, 8]
        for (const i of indices) {
          const el = model.elements[i]!
          const sFrom: McVec3 = [
            origin[0] + (el.from[0] - origin[0]) * factor[0],
            origin[1] + (el.from[1] - origin[1]) * factor[1],
            origin[2] + (el.from[2] - origin[2]) * factor[2],
          ]
          const sTo: McVec3 = [
            origin[0] + (el.to[0] - origin[0]) * factor[0],
            origin[1] + (el.to[1] - origin[1]) * factor[1],
            origin[2] + (el.to[2] - origin[2]) * factor[2],
          ]
          ;[el.from, el.to] = normalizeBox(sFrom, sTo)
          if (el.rotation) {
            el.rotation.origin = [
              origin[0] + (el.rotation.origin[0] - origin[0]) * factor[0],
              origin[1] + (el.rotation.origin[1] - origin[1]) * factor[1],
              origin[2] + (el.rotation.origin[2] - origin[2]) * factor[2],
            ]
          }
        }
        applied++
        break
      }
      case 'mirror': {
        const plane = op.plane ?? 8
        const indices = matchElements(model.elements, op.target)
        if (op.duplicate) {
          const additions: McModelElement[] = []
          for (const i of indices) {
            const mirrored = mirrorElement(model.elements[i]!, op.axis, plane)
            if (op.newGroup) mirrored.group = op.newGroup
            if (mirrored.name) {
              mirrored.name = `${mirrored.name}${op.nameSuffix ?? '_mirrored'}`
            }
            additions.push(mirrored)
          }
          model.elements.push(...additions)
        } else {
          for (const i of indices) {
            model.elements[i] = mirrorElement(model.elements[i]!, op.axis, plane)
          }
        }
        applied++
        break
      }
      case 'set_textures': {
        if (!model.textures) model.textures = {}
        for (const [k, v] of Object.entries(op.textures)) {
          if (v === null) {
            delete model.textures[k]
          } else {
            model.textures[k] = v
          }
        }
        applied++
        break
      }
      case 'set_display': {
        if (!model.display) model.display = {}
        if (op.preset) {
          const preset = DISPLAY_PRESETS[op.preset]
          if (!preset) throw new Error(`Unknown display preset: ${op.preset}`)
          model.display = { ...structuredClone(preset), ...model.display }
          // Override with preset slots
          for (const [slot, val] of Object.entries(preset)) {
            model.display[slot as McDisplaySlot] = structuredClone(val)
          }
        }
        if (op.slots) {
          for (const [slot, val] of Object.entries(op.slots)) {
            if (val === null) {
              delete model.display[slot as McDisplaySlot]
            } else if (val) {
              model.display[slot as McDisplaySlot] = structuredClone(val)
            }
          }
        }
        applied++
        break
      }
      case 'set_meta': {
        if (op.parent === null) delete model.parent
        else if (op.parent !== undefined) model.parent = op.parent
        if (op.ambientocclusion !== undefined) model.ambientocclusion = op.ambientocclusion
        if (op.gui_light === null) delete model.gui_light
        else if (op.gui_light !== undefined) model.gui_light = op.gui_light
        applied++
        break
      }
    }
  }

  return { applied }
}

const CLASSIC_ROTATION_ANGLES = new Set([-45, -22.5, 0, 22.5, 45])

/**
 * Resolve a texture reference (`#key` chains -> concrete resource path) against `model.textures`.
 */
export function resolveTextureVariable(model: McJavaModel, ref: string): string | undefined {
  let current = ref
  const visited = new Set<string>()
  while (current.startsWith('#')) {
    const key = current.slice(1)
    if (visited.has(key)) return undefined
    visited.add(key)
    const next = model.textures?.[key]
    if (!next) return undefined
    current = next
  }
  return current
}

/**
 * Validate a `McJavaModel` against Minecraft Java resource pack constraints.
 */
export function validateMcJavaModel(
  model: McJavaModel,
  options: { allowArbitraryAngles?: boolean; knownTextures?: Set<string> } = {},
): ModelValidationResult {
  const issues: ModelValidationIssue[] = []
  const elements = model.elements ?? []
  let faceCount = 0
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity

  if (elements.length === 0 && !model.parent) {
    issues.push({
      severity: 'warning',
      code: 'empty_model',
      message: 'Model has no elements and no parent model.',
    })
  }

  elements.forEach((el, idx) => {
    for (let axis = 0; axis < 3; axis++) {
      const f = el.from[axis]!
      const t = el.to[axis]!
      if (f < -16 || f > 32 || t < -16 || t > 32) {
        issues.push({
          severity: 'error',
          code: 'coord_out_of_bounds',
          message: `Element "${el.name ?? idx}" has coordinate outside Minecraft [-16, 32] range: from=${JSON.stringify(el.from)}, to=${JSON.stringify(el.to)}`,
          elementIndex: idx,
          elementName: el.name,
        })
        break
      }
    }

    minX = Math.min(minX, el.from[0], el.to[0])
    minY = Math.min(minY, el.from[1], el.to[1])
    minZ = Math.min(minZ, el.from[2], el.to[2])
    maxX = Math.max(maxX, el.from[0], el.to[0])
    maxY = Math.max(maxY, el.from[1], el.to[1])
    maxZ = Math.max(maxZ, el.from[2], el.to[2])

    if (el.rotation) {
      if (el.rotation.angle < -45 || el.rotation.angle > 45) {
        issues.push({
          severity: 'error',
          code: 'rotation_angle_range',
          message: `Element "${el.name ?? idx}" rotation angle ${el.rotation.angle} is outside [-45, 45].`,
          elementIndex: idx,
          elementName: el.name,
        })
      } else if (!options.allowArbitraryAngles && !CLASSIC_ROTATION_ANGLES.has(el.rotation.angle)) {
        issues.push({
          severity: 'warning',
          code: 'non_standard_angle',
          message: `Element "${el.name ?? idx}" rotation angle ${el.rotation.angle} is not one of -45, -22.5, 0, 22.5, 45 (required by MC < 1.21.11).`,
          elementIndex: idx,
          elementName: el.name,
        })
      }
    }

    const faceEntries = Object.entries(el.faces)
    if (faceEntries.length === 0) {
      issues.push({
        severity: 'warning',
        code: 'element_no_faces',
        message: `Element "${el.name ?? idx}" has no faces defined.`,
        elementIndex: idx,
        elementName: el.name,
      })
    }

    for (const [dir, face] of faceEntries) {
      if (!face) continue
      faceCount++
      const resolved = resolveTextureVariable(model, face.texture)
      if (!resolved) {
        issues.push({
          severity: 'error',
          code: 'unresolved_texture_var',
          message: `Element "${el.name ?? idx}" face "${dir}" references unresolved texture variable "${face.texture}".`,
          elementIndex: idx,
          elementName: el.name,
          face: dir as McFaceDirection,
        })
      } else if (options.knownTextures && !resolved.startsWith('minecraft:') && !options.knownTextures.has(resolved)) {
        issues.push({
          severity: 'warning',
          code: 'missing_local_texture',
          message: `Texture "${resolved}" referenced by "${el.name ?? idx}.${dir}" is not in project textures (may rely on vanilla/mod assets).`,
          elementIndex: idx,
          elementName: el.name,
          face: dir as McFaceDirection,
        })
      }
      if (face.uv) {
        for (const v of face.uv) {
          if (v < 0 || v > 16) {
            issues.push({
              severity: 'error',
              code: 'uv_out_of_bounds',
              message: `Element "${el.name ?? idx}" face "${dir}" UV ${JSON.stringify(face.uv)} is outside [0, 16].`,
              elementIndex: idx,
              elementName: el.name,
              face: dir as McFaceDirection,
            })
            break
          }
        }
      }
    }
  })

  return {
    valid: !issues.some(i => i.severity === 'error'),
    issues,
    stats: {
      elementCount: elements.length,
      faceCount,
      textureCount: Object.keys(model.textures ?? {}).length,
      bounds: elements.length > 0 ? { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] } : null,
    },
  }
}

/**
 * Strip studio-only helper properties (like `group`) to emit clean Minecraft Java model JSON.
 */
export function exportCleanMcJavaModel(model: McJavaModel, options: { keepElementNames?: boolean } = {}): McJavaModel {
  const out: McJavaModel = {}
  if (model.parent !== undefined) out.parent = model.parent
  if (model.ambientocclusion !== undefined) out.ambientocclusion = model.ambientocclusion
  if (model.gui_light !== undefined) out.gui_light = model.gui_light
  if (model.textures && Object.keys(model.textures).length > 0) {
    out.textures = { ...model.textures }
  }
  if (model.display && Object.keys(model.display).length > 0) {
    out.display = structuredClone(model.display)
  }
  if (model.elements && model.elements.length > 0) {
    out.elements = model.elements.map((el) => {
      const clean: McModelElement = {
        ...(options.keepElementNames && el.name ? { name: el.name } : {}),
        from: [...el.from] as McVec3,
        to: [...el.to] as McVec3,
        ...(el.rotation ? { rotation: structuredClone(el.rotation) } : {}),
        ...(el.shade !== undefined ? { shade: el.shade } : {}),
        ...(el.light_emission !== undefined ? { light_emission: el.light_emission } : {}),
        faces: structuredClone(el.faces),
      }
      return clean
    })
  }
  if (model.overrides && model.overrides.length > 0) {
    out.overrides = structuredClone(model.overrides)
  }
  return out
}
