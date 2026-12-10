import { describe, expect, test } from 'vitest'
import {
  createDatapackProject,
  createEmptyBlueprint,
  resolveDataPackFormat,
  scaffoldCustomBlock,
  scaffoldCustomItem,
  scaffoldWorldgenStructure,
  usesSingularDataFolders,
  validateDatapack,
  VoxelBuilder,
} from './index'

describe('@xmcl/model-studio Data Pack engine & validator', () => {
  test('resolves pack_format and singular/plural folder rules across MC versions', () => {
    expect(resolveDataPackFormat('1.20.1')).toBe(15)
    expect(usesSingularDataFolders('1.20.4')).toBe(false)
    expect(resolveDataPackFormat('1.21.1')).toBe(48)
    expect(usesSingularDataFolders('1.21.1')).toBe(true)
    expect(resolveDataPackFormat('1.21.4')).toBe(61)
  })

  test('scaffolds custom item with 1.21.4 item_model and shaped recipe and passes validation', () => {
    const dp = createDatapackProject({ id: 'cyber-pack', namespace: 'cyber', minecraftVersion: '1.21.4' })
    const res = scaffoldCustomItem(dp, {
      itemId: 'laser_sword',
      displayName: 'Laser Sword',
      nameColor: 'aqua',
      lore: ['Slices through obsidian'],
      baseItem: 'minecraft:diamond_sword',
      itemModel: 'cyber:laser_sword',
      recipe: {
        type: 'shaped',
        pattern: [' D ', ' D ', ' S '],
        key: { D: 'minecraft:diamond', S: 'minecraft:stick' },
      },
    })
    expect(res.giveCommand).toContain('minecraft:item_model="cyber:laser_sword"')
    expect(dp.files['data/cyber/recipe/laser_sword.json']).toBeDefined()
    expect(dp.files['data/cyber/function/give_laser_sword.mcfunction']).toBeDefined()

    const report = validateDatapack(dp, { knownResourcePackItems: new Set(['cyber:laser_sword']) })
    expect(report.valid).toBe(true)
    expect(report.issues).toEqual([])
    expect(report.stats.recipeCount).toBe(1)
    expect(report.stats.functionCount).toBe(1)
  })

  test('scaffolds switchable custom block (item_display + barrier + interaction + tick/load) cleanly', () => {
    const dp = createDatapackProject({ id: 'neon-pack', namespace: 'neon', minecraftVersion: '1.21.4' })
    const res = scaffoldCustomBlock(dp, {
      blockId: 'neon_lamp',
      displayName: 'Neon Lamp',
      itemModel: 'neon:neon_lamp_off',
      toggleItemModel: 'neon:neon_lamp_on',
      solid: true,
      recipe: {
        type: 'shapeless',
        ingredients: ['minecraft:redstone_lamp', 'minecraft:amethyst_shard'],
      },
    })
    expect(res.giveCommand).toContain('minecraft:entity_data')
    expect(dp.files['data/neon/function/place_neon_lamp.mcfunction']).toBeDefined()
    expect(dp.files['data/neon/function/break_neon_lamp.mcfunction']).toBeDefined()
    expect(dp.files['data/neon/function/toggle_neon_lamp.mcfunction']).toBeDefined()
    expect(dp.files['data/minecraft/tags/function/tick.json']).toBeDefined()
    expect(dp.files['data/minecraft/tags/function/load.json']).toBeDefined()

    const report = validateDatapack(dp)
    expect(report.valid).toBe(true)
    expect(report.stats.functionCount).toBe(6)
  })

  test('scaffolds worldgen jigsaw structure directly from a voxel Blueprint and validates links', async () => {
    const bp = createEmptyBlueprint({ size: { x: 5, y: 5, z: 5 }, name: 'shrine' })
    const b = new VoxelBuilder(bp)
    b.fill(0, 0, 0, 4, 0, 4, 'minecraft:stone_bricks')
    b.fill(2, 1, 2, 2, 3, 2, 'minecraft:quartz_pillar')

    const dp = createDatapackProject({ id: 'worldgen-pack', namespace: 'ruins', minecraftVersion: '1.21.4' })
    const res = await scaffoldWorldgenStructure(dp, {
      structureName: 'ancient_shrine',
      blueprint: bp,
      biomes: '#minecraft:is_forest',
      spacing: 20,
      separation: 6,
    })
    expect(res.placeStructureCommand).toBe('/place structure ruins:ancient_shrine')
    expect(dp.files['data/ruins/structure/ancient_shrine.nbt']).toBeInstanceOf(Uint8Array)

    const report = validateDatapack(dp)
    expect(report.valid).toBe(true)
    expect(report.stats.structureCount).toBe(1)

    // Break the structure NBT link and verify validator catches it
    delete dp.files['data/ruins/structure/ancient_shrine.nbt']
    const broken = validateDatapack(dp)
    expect(broken.valid).toBe(false)
    expect(broken.issues.some(i => i.code === 'missing_structure_nbt')).toBe(true)
  })

  test('catches 1.21 plural folder mistakes, missing function calls, and recipe key errors', () => {
    const dp = createDatapackProject({ id: 'bad-pack', namespace: 'demo', minecraftVersion: '1.21.4' })
    dp.files['data/demo/functions/old.mcfunction'] = 'function demo:does_not_exist\n'
    dp.files['data/demo/recipe/broken.json'] = JSON.stringify({
      type: 'minecraft:crafting_shaped',
      pattern: [' X '],
      key: {},
    })

    const report = validateDatapack(dp)
    expect(report.valid).toBe(false)
    expect(report.issues.some(i => i.code === 'wrong_folder_plurality')).toBe(true)
    expect(report.issues.some(i => i.code === 'missing_function')).toBe(true)
    expect(report.issues.some(i => i.code === 'recipe_missing_key')).toBe(true)
  })
})
