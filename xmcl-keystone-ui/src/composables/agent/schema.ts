export type JsonSchema = Record<string, unknown>
export type TSchema = JsonSchema

const kOptional = Symbol('xmcl.agent.schema.optional')

type TaggedSchema = JsonSchema & { [kOptional]?: true }

function isOptional(schema: unknown): boolean {
  return !!schema && typeof schema === 'object' && (schema as TaggedSchema)[kOptional] === true
}

function stripOptional(schema: JsonSchema): JsonSchema {
  if (!isOptional(schema)) return schema
  const copy: TaggedSchema = { ...schema }
  delete copy[kOptional]
  return copy
}

export interface SchemaObjectOptions {
  description?: string
  additionalProperties?: boolean | JsonSchema
  [key: string]: unknown
}

export const Schema = {
  Object(properties: Record<string, JsonSchema>, options?: SchemaObjectOptions): JsonSchema {
    const cleanProperties: Record<string, JsonSchema> = {}
    const required: string[] = []
    for (const [key, prop] of Object.entries(properties)) {
      if (!isOptional(prop)) {
        required.push(key)
      }
      cleanProperties[key] = stripOptional(prop)
    }
    const result: JsonSchema = {
      type: 'object',
      properties: cleanProperties,
      ...options,
    }
    if (required.length > 0) {
      result.required = required
    }
    return result
  },

  Optional<T extends JsonSchema>(schema: T): T {
    const copy: TaggedSchema = { ...schema }
    copy[kOptional] = true
    return copy as T
  },

  String(options?: Record<string, unknown>): JsonSchema {
    return { type: 'string', ...options }
  },

  Number(options?: Record<string, unknown>): JsonSchema {
    return { type: 'number', ...options }
  },

  Integer(options?: Record<string, unknown>): JsonSchema {
    return { type: 'integer', ...options }
  },

  Boolean(options?: Record<string, unknown>): JsonSchema {
    return { type: 'boolean', ...options }
  },

  Null(options?: Record<string, unknown>): JsonSchema {
    return { type: 'null', ...options }
  },

  Array(items: JsonSchema, options?: Record<string, unknown>): JsonSchema {
    return { type: 'array', items: stripOptional(items), ...options }
  },

  Literal(value: string | number | boolean, options?: Record<string, unknown>): JsonSchema {
    return { const: value, ...options }
  },

  Union(anyOf: JsonSchema[], options?: Record<string, unknown>): JsonSchema {
    return { anyOf: anyOf.map(stripOptional), ...options }
  },

  Record(_keySchema: JsonSchema, valueSchema: JsonSchema, options?: Record<string, unknown>): JsonSchema {
    return { type: 'object', additionalProperties: stripOptional(valueSchema), ...options }
  },

  Unknown(options?: Record<string, unknown>): JsonSchema {
    return { ...options }
  },

  Unsafe(schema: JsonSchema): JsonSchema {
    return { ...schema }
  },
}
