import { BlueprintFormat, getBlockCount, getMaterialList } from '@xmcl/schematic'
import { describe, expect, test } from 'vitest'
import {
  createEmptyBlueprint,
  extractBlueprintVoxels,
  inspectBlueprintSlice,
  mirrorBlockState,
  rotateBlockStateY,
  runVoxelVmScript,
  VoxelBuilder,
} from './index'

describe('@xmcl/model-studio VoxelBuilder & Node vm sandbox', () => {
  test('builds a medieval cottage using VoxelBuilder primitives, gable roof, mirror and ASCII layerGrid', () => {
    const bp = createEmptyBlueprint({ size: { x: 11, y: 12, z: 9 }, name: 'cottage' })
    const b = new VoxelBuilder(bp, 42)

    // Foundation & walls
    b.fill(1, 0, 1, 9, 0, 7, 'minecraft:cobblestone')
    b.fill(1, 1, 1, 9, 4, 7, 'minecraft:oak_planks', 'walls')
    // Corner oak pillars
    for (const [x, z] of [[1, 1], [9, 1], [1, 7], [9, 7]] as const) {
      b.fill(x, 1, z, x, 4, z, 'minecraft:oak_log[axis=y]')
    }
    // Floor carpet via ASCII grid
    b.layerGrid(1, { 'r': 'minecraft:red_carpet' }, ['rrr', 'rrr'], 4, 3)
    // Gable roof
    const roofPlaced = b.gableRoof(0, 5, 0, 10, 8, {
      stairs: 'minecraft:spruce_stairs',
      gableWall: 'minecraft:oak_planks',
      ridgeAxis: 'x',
    })
    expect(roofPlaced).toBeGreaterThan(40)
    expect(b.get(5, 5, 0)).toBe('minecraft:spruce_stairs[facing=south]')
    expect(b.get(5, 5, 8)).toBe('minecraft:spruce_stairs[facing=north]')

    // Weather cobblestone foundation with weighted blocks
    const replaced = b.replace('minecraft:cobblestone', [
      { block: 'minecraft:cobblestone', weight: 7 },
      { block: 'minecraft:mossy_cobblestone', weight: 3 },
    ])
    expect(replaced).toBe(63)

    const summary = b.compactPalette()
    expect(summary.blockCount).toBe(getBlockCount(bp))
    expect(getMaterialList(bp).length).toBeGreaterThan(3)

    const slice = inspectBlueprintSlice(bp, 1)
    expect(slice.rows).toHaveLength(9)
    expect(Object.values(slice.legend)).toContain('minecraft:red_carpet')

    const extracted = extractBlueprintVoxels(bp, { maxY: 4 })
    expect(extracted.voxels.length).toBeGreaterThan(0)
    expect(extracted.voxels.length % 4).toBe(0)
  })

  test('rotates and mirrors directional blockstates accurately', () => {
    const r = rotateBlockStateY({ name: 'minecraft:oak_stairs', properties: { facing: 'north' } }, 1)
    expect(r.properties?.facing).toBe('east')
    const m = mirrorBlockState({ name: 'minecraft:oak_door', properties: { facing: 'east', hinge: 'left' } }, 'x')
    expect(m.properties?.facing).toBe('west')
    expect(m.properties?.hinge).toBe('right')
  })

  test('executes procedural voxel JS in isolated Node vm sandbox with timeout and no Node globals', () => {
    const bp = createEmptyBlueprint({ size: { x: 16, y: 16, z: 16 }, name: 'tower', format: BlueprintFormat.Structure })
    const res = runVoxelVmScript(bp, `
      b.cylinder(8, 0, 8, 5, 10, 'minecraft:stone_bricks', true)
      b.sphere(8, 10, 8, 5, 'minecraft:deepslate_tiles', { hollow: true, dome: true })
      log('built tower of height', b.height)
      return { hasProcess: typeof process !== 'undefined', hasRequire: typeof require !== 'undefined', blocks: b.size }
    `, { seed: 7, timeoutMs: 2000 })

    expect(res.blocksModified).toBeGreaterThan(100)
    expect(res.logs).toEqual(['built tower of height 16'])
    expect(res.returned).toEqual({
      hasProcess: false,
      hasRequire: false,
      blocks: { x: 16, y: 16, z: 16 },
    })
    expect(getBlockCount(bp)).toBeGreaterThan(100)

    // Verify infinite loops are terminated cleanly by Node vm timeout
    expect(() => runVoxelVmScript(bp, 'while (true) {}', { timeoutMs: 150 })).toThrow()
  })
})
