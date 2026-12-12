import { DISPLAY_PRESETS, exportCleanMcJavaModel, resolveTextureVariable, validateMcJavaModel, type DisplayPresetName } from './model'
import { createBlankTexture } from './pixel'
import { decodePng, encodePng, pngToDataUrl } from './png'
import type {
  McJavaModel,
  ModelProject,
  SerializedModelProject,
  SerializedStudioTexture,
  StudioTexture,
} from './types'

export interface CreateModelProjectOptions {
  id: string
  namespace?: string
  /** Resource path under `models/`, e.g. `item/laser_sword` or `block/lantern` */
  modelPath: string
  description?: string
  displayPreset?: DisplayPresetName
  /** Initial blank texture size (default 16). Set to 0 to skip creating an initial `#0` texture. */
  textureSize?: number
  model?: McJavaModel
}

export function normalizeResourceId(namespace: string, path: string): string {
  const cleanNs = namespace.toLowerCase().replace(/[^a-z0-9_.-]/g, '_') || 'custom'
  const cleanPath = path.toLowerCase().replace(/^\/+/, '').replace(/\.json$/i, '').replace(/\.png$/i, '')
  return `${cleanNs}:${cleanPath}`
}

export function createModelProject(options: CreateModelProjectOptions): ModelProject {
  const namespace = (options.namespace || 'custom').toLowerCase().replace(/[^a-z0-9_.-]/g, '_') || 'custom'
  const modelPath = options.modelPath.replace(/^\/+/, '').replace(/\.json$/i, '')
  const defaultTexRef = normalizeResourceId(namespace, modelPath)
  const textures: Record<string, StudioTexture> = {}
  const textureSize = options.textureSize ?? 16

  const model: McJavaModel = options.model
    ? structuredClone(options.model)
    : {
        textures: textureSize > 0
          ? { '0': defaultTexRef, particle: '#0' }
          : {},
        elements: [],
      }

  if (options.displayPreset && !model.display) {
    model.display = structuredClone(DISPLAY_PRESETS[options.displayPreset])
  }

  if (textureSize > 0 && !textures[defaultTexRef]) {
    textures[defaultTexRef] = createBlankTexture(textureSize, textureSize)
  }

  return {
    id: options.id,
    namespace,
    modelPath,
    model,
    textures,
    description: options.description,
    updatedAt: Date.now(),
  }
}

export function serializeModelProject(project: ModelProject): SerializedModelProject {
  const textures: Record<string, SerializedStudioTexture> = {}
  for (const [key, tex] of Object.entries(project.textures)) {
    textures[key] = {
      width: tex.width,
      height: tex.height,
      pngBase64: Buffer.from(encodePng(tex.width, tex.height, tex.rgba)).toString('base64'),
      ...(tex.mcmeta ? { mcmeta: tex.mcmeta } : {}),
    }
  }
  return {
    id: project.id,
    namespace: project.namespace,
    modelPath: project.modelPath,
    model: structuredClone(project.model),
    textures,
    description: project.description,
    updatedAt: project.updatedAt,
  }
}

export function deserializeModelProject(serialized: SerializedModelProject): ModelProject {
  const textures: Record<string, StudioTexture> = {}
  for (const [key, entry] of Object.entries(serialized.textures ?? {})) {
    const decoded = decodePng(new Uint8Array(Buffer.from(entry.pngBase64, 'base64')))
    textures[key] = {
      width: decoded.width,
      height: decoded.height,
      rgba: decoded.rgba,
      mcmeta: entry.mcmeta,
    }
  }
  return {
    id: serialized.id,
    namespace: serialized.namespace,
    modelPath: serialized.modelPath,
    model: structuredClone(serialized.model),
    textures,
    description: serialized.description,
    updatedAt: serialized.updatedAt,
  }
}

/**
 * Convert project textures into a `textureRef -> data:image/png;base64,...` map suitable for Three.js rendering.
 */
export function buildProjectTextureDataUrls(project: ModelProject): Record<string, string> {
  const map: Record<string, string> = {}
  for (const [key, tex] of Object.entries(project.textures)) {
    map[key] = pngToDataUrl(encodePng(tex.width, tex.height, tex.rgba))
  }
  // Also index by `#var` aliases so the renderer can look up either variable or resolved resource path
  for (const [varName] of Object.entries(project.model.textures ?? {})) {
    const resolved = resolveTextureVariable(project.model, `#${varName}`)
    if (resolved && map[resolved]) {
      map[`#${varName}`] = map[resolved]!
    }
  }
  return map
}

export interface ResourcePackFileEntry {
  /** Relative path inside the resource pack root, e.g. `assets/custom/models/item/sword.json` */
  path: string
  content: string | Uint8Array
}

/**
 * Determine the Minecraft Java resource pack `pack_format` for a given version string.
 */
export function resolveResourcePackFormat(minecraftVersion?: string): number {
  if (!minecraftVersion) return 46 // 1.21.4 default
  const match = /^1\.(\d+)(?:\.(\d+))?/.exec(minecraftVersion.trim())
  if (!match) return 46
  const minor = Number(match[1])
  const patch = Number(match[2] ?? 0)
  if (minor >= 21) {
    if (patch >= 11) return 75
    if (patch >= 9) return 69
    if (patch >= 6) return 63
    if (patch >= 5) return 55
    if (patch >= 4) return 46
    if (patch >= 2) return 42
    return 34
  }
  if (minor === 20) {
    if (patch >= 5) return 32
    if (patch >= 3) return 22
    if (patch >= 2) return 18
    return 15
  }
  if (minor === 19) {
    if (patch >= 4) return 13
    if (patch >= 3) return 12
    return 9
  }
  if (minor === 18) return 8
  if (minor === 17) return 7
  if (minor === 16) return 6
  return 46
}

export interface CompileResourcePackFilesOptions {
  minecraftVersion?: string
  packDescription?: string
  /**
   * Optional item model definition target (for MC 1.21.4+ `assets/<ns>/items/<itemId>.json`).
   * Example: `minecraft:diamond_sword` or `custom:laser_sword`.
   */
  itemDefinitionId?: string
  /** Optional custom_model_data override integer (for MC < 1.21.4 or conditional overrides). */
  customModelData?: number
  keepElementNames?: boolean
}

/**
 * Compile a `ModelProject` into ready-to-write Minecraft Resource Pack files:
 * - `pack.mcmeta`
 * - `assets/<ns>/models/<modelPath>.json`
 * - `assets/<ns>/textures/<texPath>.png` (+ `.png.mcmeta` if animated)
 * - Optional `assets/<ns>/items/<name>.json` (1.21.4+ item model definition)
 */
export function compileModelResourcePackFiles(
  project: ModelProject,
  options: CompileResourcePackFilesOptions = {},
): {
  files: ResourcePackFileEntry[]
  validation: ReturnType<typeof validateMcJavaModel>
  modelResourceId: string
  giveCommand?: string
} {
  const validation = validateMcJavaModel(project.model, {
    knownTextures: new Set(Object.keys(project.textures)),
  })
  const packFormat = resolveResourcePackFormat(options.minecraftVersion)
  const files: ResourcePackFileEntry[] = []

  const packMcmeta: Record<string, unknown> = {
    pack: {
      pack_format: packFormat,
      description: options.packDescription ?? project.description ?? `Created with XMCL Model Studio (${project.id})`,
    },
  }
  files.push({
    path: 'pack.mcmeta',
    content: `${JSON.stringify(packMcmeta, null, 2)}\n`,
  })

  const cleanModel = exportCleanMcJavaModel(project.model, { keepElementNames: options.keepElementNames })
  const modelResourceId = `${project.namespace}:${project.modelPath}`
  files.push({
    path: `assets/${project.namespace}/models/${project.modelPath}.json`,
    content: `${JSON.stringify(cleanModel, null, 2)}\n`,
  })

  for (const [texRef, tex] of Object.entries(project.textures)) {
    const colon = texRef.indexOf(':')
    const ns = colon >= 0 ? texRef.slice(0, colon) : project.namespace
    const rel = (colon >= 0 ? texRef.slice(colon + 1) : texRef).replace(/\.png$/i, '')
    const pngPath = `assets/${ns}/textures/${rel}.png`
    files.push({
      path: pngPath,
      content: encodePng(tex.width, tex.height, tex.rgba),
    })
    if (tex.mcmeta) {
      files.push({
        path: `${pngPath}.mcmeta`,
        content: `${JSON.stringify(tex.mcmeta, null, 2)}\n`,
      })
    }
  }

  let giveCommand: string | undefined
  if (options.itemDefinitionId) {
    const colon = options.itemDefinitionId.indexOf(':')
    const itemNs = colon >= 0 ? options.itemDefinitionId.slice(0, colon) : project.namespace
    const itemName = colon >= 0 ? options.itemDefinitionId.slice(colon + 1) : options.itemDefinitionId
    const itemDef = {
      model: {
        type: 'minecraft:model',
        model: modelResourceId,
      },
    }
    files.push({
      path: `assets/${itemNs}/items/${itemName}.json`,
      content: `${JSON.stringify(itemDef, null, 2)}\n`,
    })
    giveCommand = `/give @s minecraft:stick[minecraft:item_model="${itemNs}:${itemName}"]`
  } else if (packFormat >= 42) {
    // Emit a standalone item model definition at `<ns>:<leafName>` for easy `/give @s ...[item_model="..."]`
    const leaf = project.modelPath.replace(/^(?:item|block)\//, '')
    const itemDef = {
      model: {
        type: 'minecraft:model',
        model: modelResourceId,
      },
    }
    files.push({
      path: `assets/${project.namespace}/items/${leaf}.json`,
      content: `${JSON.stringify(itemDef, null, 2)}\n`,
    })
    giveCommand = `/give @s minecraft:stick[minecraft:item_model="${project.namespace}:${leaf}"]`
  }

  return {
    files,
    validation,
    modelResourceId,
    giveCommand,
  }
}
