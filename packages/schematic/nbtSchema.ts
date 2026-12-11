import { getPrototypeOf, TagType } from '@xmcl/nbt'
import type { CompoundSchema, Schema } from '@xmcl/nbt'

/**
 * Best-effort inference of an `@xmcl/nbt` schema from a runtime value.
 *
 * Objects that originate from `deserialize` already carry an exact NBT
 * prototype (which disambiguates byte/short/int, list vs. typed array, etc.) —
 * those are reused verbatim. Freshly constructed objects fall back to a
 * heuristic mapping; callers that need precise typing for known fields should
 * override them explicitly instead of relying on inference.
 */
function clonePlainSchema(schema: any): any {
  if (typeof schema === 'number') return schema
  if (Array.isArray(schema)) return schema.map(clonePlainSchema)
  if (schema && typeof schema === 'object') {
    const out: CompoundSchema = {}
    for (const [k, v] of Object.entries(schema)) {
      if (v !== undefined) out[k] = clonePlainSchema(v)
    }
    return out
  }
  return undefined
}

export function inspectSchema(value: any): Schema | TagType | undefined {
  if (typeof value === 'bigint') return TagType.Long
  if (typeof value === 'boolean') return TagType.Byte
  if (typeof value === 'number') return Number.isInteger(value) ? TagType.Int : TagType.Double
  if (typeof value === 'string') return TagType.String
  if (Array.isArray(value)) {
    return [mergeArraySchema(value)] as Schema
  }
  if (value && typeof value === 'object') {
    const proto = getPrototypeOf(value)
    if (proto) {
      // Merge existing NBT prototype with any newly added own properties so plain
      // compound schemas stay clean (without symbol/prototype pollution) and
      // don't drop keys added after deserialize.
      const merged: CompoundSchema = clonePlainSchema(proto) ?? {}
      for (const [k, v] of Object.entries(value)) {
        if (merged[k] === undefined) {
          const s = inspectSchema(v)
          if (s !== undefined) merged[k] = s as any
        }
      }
      return merged
    }
    const schema: CompoundSchema = {}
    for (const [k, v] of Object.entries(value)) {
      const s = inspectSchema(v)
      if (s !== undefined) schema[k] = s as any
    }
    return schema
  }
  return undefined
}

function mergeArraySchema(arr: any[]): Schema | TagType {
  const schemas = arr.map(inspectSchema).filter((s): s is Schema | TagType => s !== undefined)
  // An empty list must still carry a (compound) element schema; a bare
  // `TagType.Compound` makes the serializer throw on `fork`, so use an empty
  // compound schema object instead.
  if (schemas.length === 0) return {}
  if (schemas.every((s) => typeof s === 'number')) {
    // Promote numeric list to Double if any element is Double (e.g. [0, 1.5, 0] -> Double)
    if (schemas.includes(TagType.Double)) return TagType.Double
    if (schemas.includes(TagType.Float)) return TagType.Float
    if (schemas.includes(TagType.Long)) return TagType.Long
    return schemas[0] as TagType
  }
  // Deep merge two compound schemas; promote mixed Int/Double to Double
  const mergeSchemaValues = (a: any, b: any): any => {
    if (a === undefined) return b
    if (b === undefined) return a
    if (typeof a === 'number' && typeof b === 'number') {
      if (a === TagType.Double || b === TagType.Double) return TagType.Double
      if (a === TagType.Float || b === TagType.Float) return TagType.Float
      if (a === TagType.Long || b === TagType.Long) return TagType.Long
      return b
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      return [mergeSchemaValues(a[0], b[0])]
    }
    if (a && typeof a === 'object' && !Array.isArray(a) && b && typeof b === 'object' && !Array.isArray(b)) {
      const out: CompoundSchema = { ...a }
      for (const [k, v] of Object.entries(b)) {
        out[k] = mergeSchemaValues(out[k], v)
      }
      return out
    }
    return b
  }

  const merged: CompoundSchema = {}
  for (const s of schemas) {
    if (s && typeof s === 'object' && !Array.isArray(s)) {
      for (const [k, v] of Object.entries(s)) {
        merged[k] = mergeSchemaValues(merged[k], v)
      }
    }
  }
  return merged
}

/**
 * Build a list schema `[elementSchema]` from an array of compounds, merging the
 * keys of every element so heterogeneous lists (e.g. mixed block entities)
 * round-trip.
 */
export function compoundListSchema(arr: any[]): Schema {
  return [mergeArraySchema(arr)] as Schema
}
