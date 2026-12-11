import { BlueprintFormat, writeBlueprint, type Blueprint } from '@xmcl/schematic'

export interface DatapackProject {
  id: string
  namespace: string
  minecraftVersion: string
  description?: string
  /**
   * Native Minecraft data pack files keyed by pack-relative path
   * (e.g. `data/custom/function/tick.mcfunction`, `data/custom/structure/tower.nbt`).
   * `pack.mcmeta` is generated/maintained automatically unless explicitly overridden.
   */
  files: Record<string, string | Uint8Array>
  updatedAt: number
}

export interface DatapackValidationIssue {
  severity: 'error' | 'warning'
  code: string
  path?: string
  message: string
}

export interface DatapackValidationResult {
  valid: boolean
  minecraftVersion: string
  packFormat: number
  usesSingularFolders: boolean
  issues: DatapackValidationIssue[]
  stats: {
    fileCount: number
    functionCount: number
    recipeCount: number
    structureCount: number
    advancementCount: number
    jsonCount: number
  }
}

/**
 * Resolve Minecraft Java data pack `pack_format` for a given version string.
 */
export function resolveDataPackFormat(minecraftVersion?: string): number {
  if (!minecraftVersion) return 61 // 1.21.4 default
  const match = /^1\.(\d+)(?:\.(\d+))?/.exec(minecraftVersion.trim())
  if (!match) return 61
  const minor = Number(match[1])
  const patch = Number(match[2] ?? 0)
  if (minor >= 21) {
    if (patch >= 11) return 94
    if (patch >= 9) return 88
    if (patch >= 6) return 80
    if (patch >= 5) return 71
    if (patch >= 4) return 61
    if (patch >= 2) return 57
    return 48
  }
  if (minor === 20) {
    if (patch >= 5) return 41
    if (patch >= 3) return 26
    if (patch >= 2) return 18
    return 15
  }
  if (minor === 19) {
    if (patch >= 4) return 12
    return 10
  }
  if (minor === 18) return patch >= 2 ? 9 : 8
  if (minor === 17) return 7
  if (minor === 16) return 6
  return 61
}

/**
 * Minecraft 1.21 (pack_format >= 48) renamed plural data folders (`functions`, `recipes`, `structures`,
 * `loot_tables`, `advancements`, `predicates`, `item_modifiers`, `tags/functions`, `tags/blocks`, `tags/items`)
 * to singular (`function`, `recipe`, `structure`, ...).
 */
export function usesSingularDataFolders(minecraftVersion?: string): boolean {
  return resolveDataPackFormat(minecraftVersion) >= 48
}

/**
 * Minecraft 1.20.5+ (pack_format >= 41) replaced legacy NBT `tag` with structured Item Components.
 */
export function usesItemComponents(minecraftVersion?: string): boolean {
  return resolveDataPackFormat(minecraftVersion) >= 41
}

/**
 * Minecraft 1.21.2+ (pack_format >= 57) supports the `minecraft:item_model` item component.
 */
export function usesItemModelComponent(minecraftVersion?: string): boolean {
  return resolveDataPackFormat(minecraftVersion) >= 57
}

export function dataFolderName(
  kind: 'function' | 'recipe' | 'loot_table' | 'structure' | 'advancement' | 'predicate' | 'item_modifier' | 'tags/function' | 'tags/block' | 'tags/item' | 'tags/entity_type',
  minecraftVersion?: string,
): string {
  if (usesSingularDataFolders(minecraftVersion)) return kind
  switch (kind) {
    case 'function': return 'functions'
    case 'recipe': return 'recipes'
    case 'loot_table': return 'loot_tables'
    case 'structure': return 'structures'
    case 'advancement': return 'advancements'
    case 'predicate': return 'predicates'
    case 'item_modifier': return 'item_modifiers'
    case 'tags/function': return 'tags/functions'
    case 'tags/block': return 'tags/blocks'
    case 'tags/item': return 'tags/items'
    case 'tags/entity_type': return 'tags/entity_types'
  }
}

export function sanitizeNamespace(ns: string | undefined): string {
  return (ns || 'custom').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '_') || 'custom'
}

export function sanitizeResourcePath(path: string): string {
  return path.trim().toLowerCase().replace(/^\/+/, '').replace(/[^a-z0-9_./-]/g, '_')
}

export function createDatapackProject(options: {
  id: string
  namespace?: string
  minecraftVersion?: string
  description?: string
}): DatapackProject {
  const namespace = sanitizeNamespace(options.namespace)
  const minecraftVersion = options.minecraftVersion || '1.21.4'
  const packFormat = resolveDataPackFormat(minecraftVersion)
  const packMcmeta = {
    pack: {
      pack_format: packFormat,
      description: options.description ?? `Created with XMCL Data Pack Studio (${options.id})`,
    },
  }
  return {
    id: options.id,
    namespace,
    minecraftVersion,
    description: options.description,
    files: {
      'pack.mcmeta': `${JSON.stringify(packMcmeta, null, 2)}\n`,
    },
    updatedAt: Date.now(),
  }
}

function mergeJsonTagValues(project: DatapackProject, tagPath: string, valueToAdd: string): void {
  let values: string[] = []
  const existing = project.files[tagPath]
  if (typeof existing === 'string') {
    try {
      const parsed = JSON.parse(existing)
      if (Array.isArray(parsed?.values)) {
        values = parsed.values.filter((v: unknown): v is string => typeof v === 'string')
      }
    } catch {
      // Overwrite invalid tag json
    }
  }
  if (!values.includes(valueToAdd)) {
    values.push(valueToAdd)
  }
  project.files[tagPath] = `${JSON.stringify({ values }, null, 2)}\n`
}

function appendMcfunctionLine(project: DatapackProject, fnPath: string, line: string): void {
  const existing = typeof project.files[fnPath] === 'string' ? project.files[fnPath] as string : ''
  const lines = existing ? existing.split(/\r?\n/).filter(Boolean) : []
  if (!lines.includes(line)) {
    lines.push(line)
  }
  project.files[fnPath] = `${lines.join('\n')}\n`
}

function escapeSnbtString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function formatTextComponentSnbt(text: string, color?: string, italic = false): string {
  const parts = [`"text":"${escapeSnbtString(text)}"`, `"italic":${italic ? 'true' : 'false'}`]
  if (color) parts.push(`"color":"${escapeSnbtString(color)}"`)
  return `'{${parts.join(',')}}'`
}

export interface CustomItemRecipeSpec {
  type: 'shaped' | 'shapeless'
  /** For shaped: 1-3 row strings like `[" D ", " D ", " S "]` */
  pattern?: string[]
  /** For shaped: symbol -> item id or `#tag` */
  key?: Record<string, string>
  /** For shapeless: list of item ids or `#tags` */
  ingredients?: string[]
  count?: number
}

export interface ScaffoldCustomItemOptions {
  itemId: string
  displayName: string
  nameColor?: string
  lore?: string[]
  /** Underlying vanilla carrier item (default `minecraft:stick` or e.g. `minecraft:diamond_sword`, `minecraft:apple`) */
  baseItem?: string
  /** Resource pack `item_model` id (1.21.2+), e.g. `cyber:cyber_sword`. Defaults to `<namespace>:<itemId>`. */
  itemModel?: string
  /** Optional legacy `custom_model_data` integer (for MC < 1.21.2 or override packs). */
  customModelData?: number
  /** Optional extra MC 1.20.5+ item components JSON (e.g. `max_stack_size`, `food`, `consumable`, `tool`, `attribute_modifiers`, `enchantment_glint_override`). */
  components?: Record<string, unknown>
  recipe?: CustomItemRecipeSpec
}

function buildRecipeIngredient(itemOrTag: string, packFormat: number): unknown {
  // 1.21.2+ (pack_format >= 57) accepts plain string `"minecraft:diamond"` or `"#minecraft:planks"` in recipes
  if (packFormat >= 57) return itemOrTag
  if (itemOrTag.startsWith('#')) return { tag: itemOrTag.slice(1) }
  return { item: itemOrTag }
}

/**
 * Scaffold a complete native Minecraft custom item (give function + optional crafting recipe with components).
 */
export function scaffoldCustomItem(
  project: DatapackProject,
  options: ScaffoldCustomItemOptions,
): { filesAdded: string[]; giveCommand: string; giveFunction: string } {
  const ns = project.namespace
  const itemId = sanitizeResourcePath(options.itemId)
  const baseItem = options.baseItem || 'minecraft:stick'
  const itemModel = options.itemModel || `${ns}:${itemId}`
  const packFormat = resolveDataPackFormat(project.minecraftVersion)
  const fnFolder = dataFolderName('function', project.minecraftVersion)
  const recipeFolder = dataFolderName('recipe', project.minecraftVersion)
  const filesAdded: string[] = []

  const componentsObj: Record<string, unknown> = {
    ...options.components,
    'minecraft:custom_name': JSON.stringify({
      text: options.displayName,
      italic: false,
      ...(options.nameColor ? { color: options.nameColor } : {}),
    }),
    'minecraft:custom_data': { [`${ns}_item`]: itemId },
  }
  if (options.lore && options.lore.length > 0) {
    componentsObj['minecraft:lore'] = options.lore.map(line =>
      JSON.stringify({ text: line, italic: false, color: 'gray' }),
    )
  }
  if (usesItemModelComponent(project.minecraftVersion)) {
    componentsObj['minecraft:item_model'] = itemModel
  } else if (options.customModelData !== undefined) {
    componentsObj['minecraft:custom_model_data'] = options.customModelData
  }

  let giveCommand: string
  if (usesItemComponents(project.minecraftVersion)) {
    const compTokens: string[] = []
    if (usesItemModelComponent(project.minecraftVersion)) {
      compTokens.push(`minecraft:item_model="${escapeSnbtString(itemModel)}"`)
    } else if (options.customModelData !== undefined) {
      compTokens.push(`minecraft:custom_model_data=${options.customModelData}`)
    }
    compTokens.push(`minecraft:custom_name=${formatTextComponentSnbt(options.displayName, options.nameColor)}`)
    if (options.lore && options.lore.length > 0) {
      const loreEntries = options.lore.map(line => formatTextComponentSnbt(line, 'gray')).join(',')
      compTokens.push(`minecraft:lore=[${loreEntries}]`)
    }
    compTokens.push(`minecraft:custom_data={${ns}_item:"${escapeSnbtString(itemId)}"}`)
    giveCommand = `/give @s ${baseItem}[${compTokens.join(',')}]`
  } else {
    const cmdPart = options.customModelData !== undefined ? `CustomModelData:${options.customModelData},` : ''
    giveCommand = `/give @s ${baseItem}{${cmdPart}${ns}_item:"${escapeSnbtString(itemId)}",display:{Name:${formatTextComponentSnbt(options.displayName, options.nameColor)}}}`
  }

  const giveFnPath = `data/${ns}/${fnFolder}/give_${itemId}.mcfunction`
  project.files[giveFnPath] = `${giveCommand.replace(/^\//, '')}\n`
  filesAdded.push(giveFnPath)

  if (options.recipe) {
    const recipePath = `data/${ns}/${recipeFolder}/${itemId}.json`
    const resultObj: Record<string, unknown> = packFormat >= 41
      ? {
          id: baseItem,
          count: options.recipe.count ?? 1,
          components: componentsObj,
        }
      : {
          item: baseItem,
          count: options.recipe.count ?? 1,
        }

    if (options.recipe.type === 'shaped') {
      const keyObj: Record<string, unknown> = {}
      for (const [sym, item] of Object.entries(options.recipe.key ?? {})) {
        keyObj[sym] = buildRecipeIngredient(item, packFormat)
      }
      project.files[recipePath] = `${JSON.stringify({
        type: 'minecraft:crafting_shaped',
        pattern: options.recipe.pattern ?? ['###', '###', '###'],
        key: keyObj,
        result: resultObj,
      }, null, 2)}\n`
    } else {
      project.files[recipePath] = `${JSON.stringify({
        type: 'minecraft:crafting_shapeless',
        ingredients: (options.recipe.ingredients ?? []).map(i => buildRecipeIngredient(i, packFormat)),
        result: resultObj,
      }, null, 2)}\n`
    }
    filesAdded.push(recipePath)
  }

  project.updatedAt = Date.now()
  return {
    filesAdded,
    giveCommand,
    giveFunction: `${ns}:give_${itemId}`,
  }
}

export interface ScaffoldCustomBlockOptions {
  blockId: string
  displayName: string
  nameColor?: string
  lore?: string[]
  /** Resource pack `item_model` id for the placed 3D block model & item. Defaults to `<namespace>:<blockId>`. */
  itemModel?: string
  /** Optional alternate `item_model` when toggled ON/OFF by right-click (e.g. glowing lamp). */
  toggleItemModel?: string
  /** Whether to place an invisible `minecraft:barrier` for full solid block collision (default `true`). */
  solid?: boolean
  /** Optional light level 0..15 (places a `minecraft:light[level=N]` block when `solid` is false). */
  lightLevel?: number
  /** Optional crafting recipe for obtaining the custom block item. */
  recipe?: CustomItemRecipeSpec
}

/**
 * Scaffold a vanilla "Custom Block" powered by `item_display` + optional `barrier` + `interaction` entity,
 * supporting placement from a custom item, left-click breaking with item drop, and optional right-click toggle.
 * Requires MC 1.20.5+ (best on 1.21.2+ with `minecraft:item_model`).
 */
export function scaffoldCustomBlock(
  project: DatapackProject,
  options: ScaffoldCustomBlockOptions,
): { filesAdded: string[]; giveCommand: string; placeFunction: string } {
  const ns = project.namespace
  const blockId = sanitizeResourcePath(options.blockId)
  const itemModel = options.itemModel || `${ns}:${blockId}`
  const solid = options.solid !== false
  const fnFolder = dataFolderName('function', project.minecraftVersion)
  const advFolder = dataFolderName('advancement', project.minecraftVersion)
  const tagFnFolder = dataFolderName('tags/function', project.minecraftVersion)
  const filesAdded: string[] = []

  // 1. Placement item + optional recipe (uses item_frame or armor_stand/spawn_egg? Better: item_frame or any block-usable item with item_used_on_block;
  //    using `minecraft:structure_void` or `minecraft:white_candle`? Actually `minecraft:item_frame` spawns an entity; `minecraft:debug_stick` / `minecraft:warped_fungus_on_a_stick` / `minecraft:carrot_on_a_stick`?
  //    Cleanest zero-side-effect placement in vanilla 1.21+: `minecraft:brush` or `minecraft:item_frame` or `minecraft:iron_nugget` with `item_used_on_block`?
  //    Note: `minecraft:item_used_on_block` triggers when using a block item OR usable item on a block. A `minecraft:ender_eye` or `minecraft:bamboo`?
  //    Most reliable community pattern: `minecraft:armor_stand` or `minecraft:item_frame` with `entity_data` tag OR `minecraft:barrier`/`minecraft:spawner`?
  //    Using `minecraft:item_frame` with `minecraft:entity_data:{id:"minecraft:item_frame",Tags:["<ns>.place_<blockId>"],Invisible:1b,Silent:1b}`
  //    works in Survival & Creative on any block face, consumes 1 item in survival, and converts instantly on the very next tick!
  const placeTag = `${ns}.place_${blockId}`
  const displayTag = `${ns}.block_${blockId}`
  const hitTag = `${ns}.hit_${blockId}`

  const baseItem = 'minecraft:item_frame'
  const extraComponents: Record<string, unknown> = {
    'minecraft:entity_data': {
      id: 'minecraft:item_frame',
      Tags: [placeTag],
      Invisible: true,
      Silent: true,
    },
  }

  const itemRes = scaffoldCustomItem(project, {
    itemId: blockId,
    displayName: options.displayName,
    nameColor: options.nameColor,
    lore: options.lore,
    baseItem,
    itemModel,
    components: extraComponents,
    recipe: options.recipe,
  })
  filesAdded.push(...itemRes.filesAdded)

  // Override give function so entity_data SNBT is included cleanly in /give command
  const giveFnPath = `data/${ns}/${fnFolder}/give_${blockId}.mcfunction`
  const giveParts = [
    `minecraft:item_model="${escapeSnbtString(itemModel)}"`,
    `minecraft:custom_name=${formatTextComponentSnbt(options.displayName, options.nameColor)}`,
    `minecraft:custom_data={${ns}_block:"${escapeSnbtString(blockId)}"}`,
    `minecraft:entity_data={id:"minecraft:item_frame",Tags:["${escapeSnbtString(placeTag)}"],Invisible:1b,Silent:1b}`,
  ]
  if (options.lore && options.lore.length > 0) {
    giveParts.push(`minecraft:lore=[${options.lore.map(l => formatTextComponentSnbt(l, 'gray')).join(',')}]`)
  }
  const giveCommand = `/give @s ${baseItem}[${giveParts.join(',')}]`
  project.files[giveFnPath] = `${giveCommand.replace(/^\//, '')}\n`

  // 2. Placement conversion function (converts tagged item_frame at block center into item_display + barrier + interaction)
  const placeFnPath = `data/${ns}/${fnFolder}/place_${blockId}.mcfunction`
  const blockSetCmd = solid
    ? 'setblock ~ ~ ~ minecraft:barrier'
    : options.lightLevel && options.lightLevel > 0
      ? `setblock ~ ~ ~ minecraft:light[level=${Math.min(15, Math.max(0, Math.round(options.lightLevel)))}]`
      : '# Non-solid custom block (no barrier placed)'

  const placeLines = [
    `# Convert placed ${ns}:${blockId} marker into visual item_display + collision + interaction hitbox`,
    blockSetCmd,
    `summon minecraft:item_display ~ ~ ~ {Tags:["${displayTag}","${ns}.custom_block"],item:{id:"minecraft:stick",count:1,components:{"minecraft:item_model":"${escapeSnbtString(itemModel)}"}},item_display:"none",transformation:{left_rotation:[0f,0f,0f,1f],right_rotation:[0f,0f,0f,1f],translation:[0f,0f,0f],scale:[1f,1f,1f]}}`,
    `summon minecraft:interaction ~ ~-0.5 ~ {Tags:["${hitTag}","${ns}.custom_block_hit"],width:1.01f,height:1.01f,response:1b}`,
    'playsound minecraft:block.stone.place block @a ~ ~ ~ 1 1',
    'kill @s',
  ]
  project.files[placeFnPath] = `${placeLines.join('\n')}\n`
  filesAdded.push(placeFnPath)

  // 3. Break function (left-click attack on interaction hitbox -> remove block & drop item)
  const breakFnPath = `data/${ns}/${fnFolder}/break_${blockId}.mcfunction`
  const breakLines = [
    `# Break ${ns}:${blockId}`,
    solid || (options.lightLevel && options.lightLevel > 0) ? 'setblock ~ ~0.5 ~ minecraft:air' : '# No filler block to clear',
    `kill @e[type=minecraft:item_display,tag=${displayTag},distance=..0.8,limit=1]`,
    `summon minecraft:item ~ ~0.5 ~ {Item:{id:"${baseItem}",count:1,components:{"minecraft:item_model":"${escapeSnbtString(itemModel)}","minecraft:custom_name":${JSON.stringify(JSON.stringify({ text: options.displayName, italic: false, ...(options.nameColor ? { color: options.nameColor } : {}) }))},"minecraft:custom_data":{${ns}_block:"${escapeSnbtString(blockId)}"},"minecraft:entity_data":{id:"minecraft:item_frame",Tags:["${escapeSnbtString(placeTag)}"],Invisible:1b,Silent:1b}}}}`,
    'playsound minecraft:block.stone.break block @a ~ ~ ~ 1 1',
    'kill @s',
  ]
  project.files[breakFnPath] = `${breakLines.join('\n')}\n`
  filesAdded.push(breakFnPath)

  // 4. Optional right-click toggle function (e.g. switchable lamp / state toggle)
  if (options.toggleItemModel) {
    const toggleFnPath = `data/${ns}/${fnFolder}/toggle_${blockId}.mcfunction`
    const toggleLines = [
      `# Toggle ${ns}:${blockId} model between "${itemModel}" and "${options.toggleItemModel}"`,
      `execute as @e[type=minecraft:item_display,tag=${displayTag},distance=..0.8,limit=1] unless entity @s[tag=${ns}.toggled] run data modify entity @s item.components."minecraft:item_model" set value "${escapeSnbtString(options.toggleItemModel)}"`,
      `execute as @e[type=minecraft:item_display,tag=${displayTag},distance=..0.8,limit=1] if entity @s[tag=${ns}.toggled] run data modify entity @s item.components."minecraft:item_model" set value "${escapeSnbtString(itemModel)}"`,
      `execute as @e[type=minecraft:item_display,tag=${displayTag},distance=..0.8,limit=1] unless entity @s[tag=${ns}.toggled] run tag @s add ${ns}.toggled_next`,
      `execute as @e[type=minecraft:item_display,tag=${displayTag},distance=..0.8,limit=1] if entity @s[tag=${ns}.toggled] run tag @s remove ${ns}.toggled`,
      `execute as @e[type=minecraft:item_display,tag=${displayTag},tag=${ns}.toggled_next,distance=..0.8,limit=1] run tag @s add ${ns}.toggled`,
      `execute as @e[type=minecraft:item_display,tag=${displayTag},tag=${ns}.toggled_next,distance=..0.8,limit=1] run tag @s remove ${ns}.toggled_next`,
      'playsound minecraft:block.lever.click block @a ~ ~ ~ 0.8 1.2',
      'data remove entity @s interaction',
    ]
    project.files[toggleFnPath] = `${toggleLines.join('\n')}\n`
    filesAdded.push(toggleFnPath)
  }

  // 5. Wire tick & load functions + minecraft function tags
  const loadFnPath = `data/${ns}/${fnFolder}/load.mcfunction`
  appendMcfunctionLine(project, loadFnPath, `# ${ns} data pack loaded`)
  if (!filesAdded.includes(loadFnPath)) filesAdded.push(loadFnPath)

  const tickFnPath = `data/${ns}/${fnFolder}/tick.mcfunction`
  appendMcfunctionLine(
    project,
    tickFnPath,
    `execute as @e[type=minecraft:item_frame,tag=${placeTag}] at @s align xyz positioned ~0.5 ~0.5 ~0.5 run function ${ns}:place_${blockId}`,
  )
  appendMcfunctionLine(
    project,
    tickFnPath,
    `execute as @e[type=minecraft:interaction,tag=${hitTag}] if data entity @s attack at @s run function ${ns}:break_${blockId}`,
  )
  if (options.toggleItemModel) {
    appendMcfunctionLine(
      project,
      tickFnPath,
      `execute as @e[type=minecraft:interaction,tag=${hitTag}] if data entity @s interaction at @s run function ${ns}:toggle_${blockId}`,
    )
  }
  if (!filesAdded.includes(tickFnPath)) filesAdded.push(tickFnPath)

  const loadTagPath = `data/minecraft/${tagFnFolder}/load.json`
  const tickTagPath = `data/minecraft/${tagFnFolder}/tick.json`
  mergeJsonTagValues(project, loadTagPath, `${ns}:load`)
  mergeJsonTagValues(project, tickTagPath, `${ns}:tick`)
  filesAdded.push(loadTagPath, tickTagPath)

  // Suppress unused variable warning for advFolder while keeping folder helper clean
  void advFolder

  project.updatedAt = Date.now()
  return {
    filesAdded,
    giveCommand,
    placeFunction: `${ns}:place_${blockId}`,
  }
}

export interface ScaffoldWorldgenStructureOptions {
  structureName: string
  blueprint: Blueprint
  /** Biome tag or biome id list (default `"#minecraft:is_overworld"`). */
  biomes?: string | string[]
  /** Structure spacing in chunks (default `24`). */
  spacing?: number
  /** Minimum separation in chunks, must be `< spacing` (default `8`). */
  separation?: number
  /** Terrain adaptation mode (default `"beard_thin"`). */
  terrainAdaptation?: 'none' | 'beard_thin' | 'beard_box' | 'bury' | 'encapsulate'
  /** Optional deterministic salt integer. */
  salt?: number
}

function deterministicSalt(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) % 2_000_000_000
}

/**
 * Package a `@xmcl/schematic` `Blueprint` into a native Minecraft Jigsaw worldgen structure
 * (`structure/*.nbt` + `worldgen/template_pool` + `worldgen/structure` + `worldgen/structure_set`).
 */
export async function scaffoldWorldgenStructure(
  project: DatapackProject,
  options: ScaffoldWorldgenStructureOptions,
): Promise<{
  filesAdded: string[]
  structureId: string
  placeTemplateCommand: string
  placeStructureCommand: string
  locateCommand: string
}> {
  const ns = project.namespace
  const name = sanitizeResourcePath(options.structureName)
  const structFolder = dataFolderName('structure', project.minecraftVersion)
  const nbtBytes = await writeBlueprint(options.blueprint, BlueprintFormat.Structure)

  const nbtPath = `data/${ns}/${structFolder}/${name}.nbt`
  const poolPath = `data/${ns}/worldgen/template_pool/${name}.json`
  const structurePath = `data/${ns}/worldgen/structure/${name}.json`
  const setPath = `data/${ns}/worldgen/structure_set/${name}.json`

  const spacing = Math.max(2, Math.round(options.spacing ?? 24))
  const separation = Math.max(1, Math.min(spacing - 1, Math.round(options.separation ?? 8)))
  const salt = options.salt ?? deterministicSalt(`${ns}:${name}`)

  project.files[nbtPath] = nbtBytes
  project.files[poolPath] = `${JSON.stringify({
    name: `${ns}:${name}`,
    fallback: 'minecraft:empty',
    elements: [
      {
        weight: 1,
        element: {
          element_type: 'minecraft:single_pool_element',
          location: `${ns}:${name}`,
          projection: 'rigid',
          processors: 'minecraft:empty',
        },
      },
    ],
  }, null, 2)}\n`

  project.files[structurePath] = `${JSON.stringify({
    type: 'minecraft:jigsaw',
    biomes: options.biomes ?? '#minecraft:is_overworld',
    step: 'surface_structures',
    spawn_overrides: {},
    terrain_adaptation: options.terrainAdaptation ?? 'beard_thin',
    start_pool: `${ns}:${name}`,
    size: 1,
    start_height: { absolute: 0 },
    project_start_to_heightmap: 'WORLD_SURFACE_WG',
    max_distance_from_center: 80,
    use_expansion_hack: false,
  }, null, 2)}\n`

  project.files[setPath] = `${JSON.stringify({
    structures: [
      {
        structure: `${ns}:${name}`,
        weight: 1,
      },
    ],
    placement: {
      type: 'minecraft:random_spread',
      spacing,
      separation,
      salt,
    },
  }, null, 2)}\n`

  project.updatedAt = Date.now()
  return {
    filesAdded: [nbtPath, poolPath, structurePath, setPath],
    structureId: `${ns}:${name}`,
    placeTemplateCommand: `/place template ${ns}:${name}`,
    placeStructureCommand: `/place structure ${ns}:${name}`,
    locateCommand: `/locate structure ${ns}:${name}`,
  }
}

const PLURAL_TO_SINGULAR: Record<string, string> = {
  functions: 'function',
  recipes: 'recipe',
  loot_tables: 'loot_table',
  structures: 'structure',
  advancements: 'advancement',
  predicates: 'predicate',
  item_modifiers: 'item_modifier',
}

const SINGULAR_TO_PLURAL: Record<string, string> = Object.fromEntries(
  Object.entries(PLURAL_TO_SINGULAR).map(([p, s]) => [s, p]),
)

/**
 * Version-aware static validator for a native Minecraft Data Pack.
 * Catches pack_format mismatches, 1.20 vs 1.21 folder singular/plural bugs, invalid JSON,
 * broken local `function` calls, broken worldgen pool/NBT links, and malformed recipes.
 */
export function validateDatapack(
  project: DatapackProject,
  options: { knownResourcePackItems?: Set<string> } = {},
): DatapackValidationResult {
  const expectedFormat = resolveDataPackFormat(project.minecraftVersion)
  const singular = usesSingularDataFolders(project.minecraftVersion)
  const issues: DatapackValidationIssue[] = []

  const existingFunctions = new Set<string>()
  const existingStructures = new Set<string>()
  const existingPools = new Set<string>()
  const parsedJsonFiles = new Map<string, any>()

  let functionCount = 0
  let recipeCount = 0
  let structureCount = 0
  let advancementCount = 0
  let jsonCount = 0

  // 1. Check pack.mcmeta
  const rawMcmeta = project.files['pack.mcmeta']
  if (typeof rawMcmeta !== 'string') {
    issues.push({
      severity: 'error',
      code: 'missing_pack_mcmeta',
      path: 'pack.mcmeta',
      message: 'Data pack is missing pack.mcmeta.',
    })
  } else {
    try {
      const meta = JSON.parse(rawMcmeta)
      const fmt = meta?.pack?.pack_format
      if (typeof fmt !== 'number') {
        issues.push({
          severity: 'error',
          code: 'invalid_pack_format',
          path: 'pack.mcmeta',
          message: 'pack.mcmeta is missing numeric pack.pack_format.',
        })
      } else if (fmt !== expectedFormat) {
        issues.push({
          severity: 'warning',
          code: 'pack_format_mismatch',
          path: 'pack.mcmeta',
          message: `pack.mcmeta pack_format is ${fmt}, but Minecraft ${project.minecraftVersion} expects ${expectedFormat}.`,
        })
      }
    } catch (err) {
      issues.push({
        severity: 'error',
        code: 'invalid_json',
        path: 'pack.mcmeta',
        message: `pack.mcmeta has invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
      })
    }
  }

  // 2. First pass: folder naming, JSON parsing, inventory collection
  for (const [filePath, content] of Object.entries(project.files)) {
    const norm = filePath.replace(/^\/+/, '').replace(/\\/g, '/')
    if (norm === 'pack.mcmeta') continue

    const dataMatch = /^data\/([^/]+)\/([^/]+)\/(.+)$/.exec(norm)
    if (dataMatch) {
      const ns = dataMatch[1]!
      const topFolder = dataMatch[2]!
      const rest = dataMatch[3]!

      // Check 1.21 singular vs 1.20 plural folder names
      if (singular && topFolder in PLURAL_TO_SINGULAR) {
        issues.push({
          severity: 'error',
          code: 'wrong_folder_plurality',
          path: norm,
          message: `Minecraft ${project.minecraftVersion} requires singular folder "data/${ns}/${PLURAL_TO_SINGULAR[topFolder]}/..." instead of "${topFolder}".`,
        })
      } else if (!singular && topFolder in SINGULAR_TO_PLURAL) {
        issues.push({
          severity: 'error',
          code: 'wrong_folder_plurality',
          path: norm,
          message: `Minecraft ${project.minecraftVersion} requires plural folder "data/${ns}/${SINGULAR_TO_PLURAL[topFolder]}/..." instead of "${topFolder}".`,
        })
      }

      if (topFolder === 'tags') {
        const subFolder = rest.split('/')[0]!
        if (singular && (subFolder === 'functions' || subFolder === 'blocks' || subFolder === 'items' || subFolder === 'entity_types')) {
          issues.push({
            severity: 'error',
            code: 'wrong_tag_folder_plurality',
            path: norm,
            message: `Minecraft ${project.minecraftVersion} requires singular tag folder "tags/${subFolder.slice(0, -1)}/" instead of "tags/${subFolder}/".`,
          })
        } else if (!singular && (subFolder === 'function' || subFolder === 'block' || subFolder === 'item' || subFolder === 'entity_type')) {
          issues.push({
            severity: 'error',
            code: 'wrong_tag_folder_plurality',
            path: norm,
            message: `Minecraft ${project.minecraftVersion} requires plural tag folder "tags/${subFolder}s/" instead of "tags/${subFolder}/".`,
          })
        }
      }

      if ((topFolder === 'function' || topFolder === 'functions') && rest.endsWith('.mcfunction')) {
        functionCount++
        existingFunctions.add(`${ns}:${rest.slice(0, -'.mcfunction'.length)}`)
      } else if ((topFolder === 'recipe' || topFolder === 'recipes') && rest.endsWith('.json')) {
        recipeCount++
      } else if ((topFolder === 'structure' || topFolder === 'structures') && rest.endsWith('.nbt')) {
        structureCount++
        existingStructures.add(`${ns}:${rest.slice(0, -'.nbt'.length)}`)
      } else if ((topFolder === 'advancement' || topFolder === 'advancements') && rest.endsWith('.json')) {
        advancementCount++
      } else if (topFolder === 'worldgen' && rest.startsWith('template_pool/') && rest.endsWith('.json')) {
        existingPools.add(`${ns}:${rest.slice('template_pool/'.length, -'.json'.length)}`)
      }
    }

    if (norm.endsWith('.json')) {
      jsonCount++
      if (typeof content !== 'string') {
        issues.push({
          severity: 'error',
          code: 'binary_json_file',
          path: norm,
          message: 'JSON file was stored as binary bytes instead of UTF-8 text.',
        })
      } else {
        try {
          parsedJsonFiles.set(norm, JSON.parse(content))
        } catch (err) {
          issues.push({
            severity: 'error',
            code: 'invalid_json',
            path: norm,
            message: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
          })
        }
      }
    }
  }

  const checkFunctionRef = (ref: string, sourcePath: string) => {
    if (ref.startsWith('#')) return // function tag ref
    const colon = ref.indexOf(':')
    const ns = colon >= 0 ? ref.slice(0, colon) : 'minecraft'
    if (ns === project.namespace && !existingFunctions.has(ref)) {
      issues.push({
        severity: 'error',
        code: 'missing_function',
        path: sourcePath,
        message: `References missing function "${ref}" in namespace "${project.namespace}".`,
      })
    }
  }

  // 3. Second pass: cross-file reference validation
  for (const [filePath, content] of Object.entries(project.files)) {
    const norm = filePath.replace(/^\/+/, '').replace(/\\/g, '/')
    if (norm.endsWith('.mcfunction') && typeof content === 'string') {
      const lines = content.split(/\r?\n/)
      for (const rawLine of lines) {
        const line = rawLine.trim()
        if (!line || line.startsWith('#')) continue
        // Match `function ns:path` either at start or after `run `
        const fnMatch = /(?:^|\brun\s+)function\s+([a-z0-9_.-]+:[a-z0-9_./-]+)/.exec(line)
        if (fnMatch) {
          checkFunctionRef(fnMatch[1]!, norm)
        }
        // Check item_model references against known resource pack items if supplied
        if (options.knownResourcePackItems) {
          const imRegex = /item_model="([a-z0-9_.-]+:[a-z0-9_./-]+)"/g
          let m: RegExpExecArray | null
          while ((m = imRegex.exec(line)) !== null) {
            const ref = m[1]!
            if (!ref.startsWith('minecraft:') && !options.knownResourcePackItems.has(ref)) {
              issues.push({
                severity: 'warning',
                code: 'missing_item_model',
                path: norm,
                message: `References item_model "${ref}" which is not found in known exported resource pack items.`,
              })
            }
          }
        }
      }
    }
  }

  for (const [norm, json] of parsedJsonFiles.entries()) {
    // Function tag references
    if (/^data\/[^/]+\/tags\/functions?\/.+\.json$/.test(norm) && Array.isArray(json?.values)) {
      for (const entry of json.values) {
        const id = typeof entry === 'string' ? entry : typeof entry?.id === 'string' ? entry.id : undefined
        if (id) checkFunctionRef(id, norm)
      }
    }

    // Advancement reward function
    if (/^data\/[^/]+\/advancements?\/.+\.json$/.test(norm)) {
      const rewardFn = json?.rewards?.function
      if (typeof rewardFn === 'string') checkFunctionRef(rewardFn, norm)
    }

    // Recipe shape checks
    if (/^data\/[^/]+\/recipes?\/.+\.json$/.test(norm)) {
      if (typeof json?.type !== 'string') {
        issues.push({ severity: 'error', code: 'recipe_missing_type', path: norm, message: 'Recipe is missing "type".' })
      } else if (json.type === 'minecraft:crafting_shaped') {
        const pattern: string[] = Array.isArray(json.pattern) ? json.pattern : []
        const keyObj: Record<string, unknown> = json.key && typeof json.key === 'object' ? json.key : {}
        if (pattern.length === 0 || pattern.length > 3) {
          issues.push({ severity: 'error', code: 'recipe_invalid_pattern', path: norm, message: 'Shaped recipe pattern must have 1 to 3 rows.' })
        }
        for (const row of pattern) {
          for (const ch of String(row)) {
            if (ch !== ' ' && !(ch in keyObj)) {
              issues.push({ severity: 'error', code: 'recipe_missing_key', path: norm, message: `Shaped recipe pattern uses symbol "${ch}" not defined in "key".` })
            }
          }
        }
      }
    }

    // Worldgen structure -> start_pool
    if (/^data\/[^/]+\/worldgen\/structure\/.+\.json$/.test(norm)) {
      const pool = json?.start_pool
      if (typeof pool === 'string' && pool.startsWith(`${project.namespace}:`) && !existingPools.has(pool)) {
        issues.push({ severity: 'error', code: 'missing_template_pool', path: norm, message: `Worldgen structure references missing start_pool "${pool}".` })
      }
    }

    // Worldgen template_pool -> structure/*.nbt
    if (/^data\/[^/]+\/worldgen\/template_pool\/.+\.json$/.test(norm) && Array.isArray(json?.elements)) {
      for (const el of json.elements) {
        const loc = el?.element?.location
        if (typeof loc === 'string' && loc.startsWith(`${project.namespace}:`) && !existingStructures.has(loc)) {
          issues.push({ severity: 'error', code: 'missing_structure_nbt', path: norm, message: `Template pool references missing structure NBT "${loc}".` })
        }
      }
    }
  }

  return {
    valid: !issues.some(i => i.severity === 'error'),
    minecraftVersion: project.minecraftVersion,
    packFormat: expectedFormat,
    usesSingularFolders: singular,
    issues,
    stats: {
      fileCount: Object.keys(project.files).length,
      functionCount,
      recipeCount,
      structureCount,
      advancementCount,
      jsonCount,
    },
  }
}
