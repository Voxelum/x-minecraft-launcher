import { createBlankTexture, encodePng } from '@xmcl/model-studio'
import { deserialize, serialize, setPrototypeOf, TagType } from '@xmcl/nbt'
import { asInstanceId } from '@xmcl/runtime-api'
import { ensureDir, mkdtemp, pathExists, readFile, readJson, rm, writeFile, writeJson } from 'fs-extra'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { LauncherPort } from './port'
import { commandByName, type ControlDeps } from './registry'
import { TaskBook } from './tasks'

const tempDirs: string[] = []

async function makeTempDir(prefix: string) {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(d => rm(d, { recursive: true, force: true })))
})

function createMockDeps(options: {
  instanceRoot: string
  gameDataPath: string
  changesRoot: string
  renderModelPreview?: ControlDeps['renderModelPreview']
}): ControlDeps {
  const instanceId = asInstanceId(options.instanceRoot)
  const port = {
    listInstances: async () => [{
      id: instanceId,
      name: 'Test Instance',
      minecraft: '1.21.4',
      fabricLoader: '',
      forge: '',
      quiltLoader: '',
      neoForged: '',
      version: '1.21.4',
    }],
    instanceRoot: (id: string) => (id === instanceId ? options.instanceRoot : undefined),
    gameDataPath: () => options.gameDataPath,
    toggleResource: vi.fn(async () => ({ ok: true })),
  } as unknown as LauncherPort
  return {
    port,
    changesRoot: options.changesRoot,
    tasks: new TaskBook(),
    signal: new AbortController().signal,
    renderModelPreview: options.renderModelPreview,
  }
}

describe('Model Studio & MC Assets Agent Commands', () => {
  test('mc_assets_search and mc_assets_read inspect resourcepack assets including PNG pixel grid', async () => {
    const root = await makeTempDir('xmcl-studio-assets-')
    const instanceRoot = join(root, 'instances', 'default')
    const gameDataPath = join(root, 'gamedata')
    const rpRoot = join(instanceRoot, 'resourcepacks', 'sample-pack')
    await ensureDir(join(rpRoot, 'assets/sample/models/block'))
    await ensureDir(join(rpRoot, 'assets/sample/textures/block'))
    await writeJson(join(rpRoot, 'assets/sample/models/block/neon_lamp.json'), {
      textures: { all: 'sample:block/neon_lamp' },
      elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: { up: { texture: '#all' } } }],
    })
    const tex = createBlankTexture(2, 2, '#00ffcc')
    await writeFile(join(rpRoot, 'assets/sample/textures/block/neon_lamp.png'), Buffer.from(encodePng(2, 2, tex.rgba)))

    const deps = createMockDeps({
      instanceRoot,
      gameDataPath,
      changesRoot: join(root, 'agent-control', 'changes'),
    })

    const searchRes = await commandByName('mc_assets_search')!.run({ query: 'neon_lamp' }, deps)
    expect(searchRes.ok).toBe(true)
    if (!searchRes.ok) return
    const items = (searchRes.data as any).items as Array<{ id: string; category: string }>
    expect(items.some(i => i.id === 'sample:block/neon_lamp' && i.category === 'model')).toBe(true)
    expect(items.some(i => i.id === 'sample:block/neon_lamp' && i.category === 'texture')).toBe(true)

    const readPngRes = await commandByName('mc_assets_read')!.run({
      id: 'sample:block/neon_lamp',
      category: 'texture',
      includePixelGrid: true,
    }, deps)
    expect(readPngRes.ok).toBe(true)
    if (!readPngRes.ok) return
    const data = readPngRes.data as any
    expect(data.kind).toBe('png')
    expect(data.width).toBe(2)
    expect(data.pixelGrid.rows).toHaveLength(2)
    expect(data.__images).toHaveLength(1)
  })

  test('full AI model workflow: create -> edit + autoPackUv -> paint symbol grid -> render -> export resource pack', async () => {
    const root = await makeTempDir('xmcl-studio-e2e-')
    const instanceRoot = join(root, 'instances', 'creative')
    const gameDataPath = join(root, 'gamedata')
    await ensureDir(instanceRoot)

    const mockRender = vi.fn(async (payload) => {
      const dummy = encodePng(4, 4, createBlankTexture(4, 4, '#224466').rgba)
      return {
        mimeType: 'image/png' as const,
        data: Buffer.from(dummy).toString('base64'),
        width: 4,
        height: 4,
        views: payload.mode === 'sheet' ? ['ISO Front-Right', 'ISO Back-Left', 'Front', 'Side'] : ['GUI'],
      }
    })

    const deps = createMockDeps({
      instanceRoot,
      gameDataPath,
      changesRoot: join(root, 'agent-control', 'changes'),
      renderModelPreview: mockRender,
    })

    // 1. Create
    const createRes = await commandByName('model_project')!.run({
      action: 'create',
      id: 'plasma-blade',
      namespace: 'sci',
      modelPath: 'item/plasma_blade',
      displayPreset: 'item_sword',
    }, deps)
    expect(createRes.ok).toBe(true)

    // 2. Edit geometry + mirror + autoPackUv
    const editRes = await commandByName('model_edit')!.run({
      id: 'plasma-blade',
      ops: [
        {
          op: 'add_elements',
          elements: [
            { name: 'grip', from: [7, 0, 7], to: [9, 5, 9] },
            { name: 'blade', from: [7, 5, 7.5], to: [9, 20, 8.5] },
          ],
        },
      ],
      autoPackUv: { textureKey: '0', pixelsPerBlock: 16, fillBackground: '#181c24' },
    }, deps)
    expect(editRes.ok).toBe(true)
    if (!editRes.ok) return
    expect((editRes.data as any).validation.valid).toBe(true)
    expect((editRes.data as any).uvPack.faces.length).toBe(12)

    // 3. Paint ASCII symbol grid directly onto blade's north face
    const texRes = await commandByName('model_texture')!.run({
      id: 'plasma-blade',
      faceTarget: { element: 'blade', face: 'north' },
      grid: {
        palette: { 'E': '#00e5ff', 'W': '#e0ffff' },
        rows: ['EW', 'WE', 'EW'],
      },
      inspectGrid: true,
    }, deps)
    expect(texRes.ok).toBe(true)
    if (!texRes.ok) return
    expect((texRes.data as any).__images).toHaveLength(1)
    expect((texRes.data as any).presentation.type).toBe('image-preview')

    // 4. Render 3D sheet via renderer bridge
    const renderRes = await commandByName('model_render')!.run({
      id: 'plasma-blade',
      mode: 'sheet',
    }, deps)
    expect(renderRes.ok).toBe(true)
    if (!renderRes.ok) return
    expect(mockRender).toHaveBeenCalledTimes(1)
    expect((renderRes.data as any).__images).toHaveLength(1)
    expect((renderRes.data as any).presentation.modelPreview).toBeDefined()

    // 5. Export to instance resourcepacks/
    const exportRes = await commandByName('model_export')!.run({
      id: 'plasma-blade',
      enablePack: true,
    }, deps)
    expect(exportRes.ok).toBe(true)
    if (!exportRes.ok) return
    const exported = exportRes.data as any
    expect(exported.enabled).toBe(true)
    expect(exported.giveCommand).toContain('sci:plasma_blade')
    expect(await pathExists(join(exported.packDir, 'pack.mcmeta'))).toBe(true)
    expect(await pathExists(join(exported.packDir, 'assets/sci/models/item/plasma_blade.json'))).toBe(true)
    expect(await pathExists(join(exported.packDir, 'assets/sci/textures/item/plasma_blade.png'))).toBe(true)
    expect(await pathExists(join(exported.packDir, 'assets/sci/items/plasma_blade.json'))).toBe(true)
    const mcmeta = await readJson(join(exported.packDir, 'pack.mcmeta'))
    expect(mcmeta.pack.pack_format).toBe(46)
  })

  test('full voxel blueprint workflow: create -> Node vm script -> slice inspect -> render -> export .litematic and .nbt structure', async () => {
    const root = await makeTempDir('xmcl-voxel-e2e-')
    const instanceRoot = join(root, 'instances', 'builder')
    const gameDataPath = join(root, 'gamedata')
    await ensureDir(instanceRoot)

    const mockRender = vi.fn(async (payload) => {
      expect(payload.kind).toBe('blueprint')
      const dummy = encodePng(4, 4, createBlankTexture(4, 4, '#335577').rgba)
      return {
        mimeType: 'image/png' as const,
        data: Buffer.from(dummy).toString('base64'),
        width: 4,
        height: 4,
        views: ['ISO Front-Right', 'ISO Back-Left', 'Front', 'Top'],
      }
    })

    const deps = createMockDeps({
      instanceRoot,
      gameDataPath,
      changesRoot: join(root, 'agent-control', 'changes'),
      renderModelPreview: mockRender,
    })

    // 1. Create voxel blueprint
    const createRes = await commandByName('blueprint_project')!.run({
      action: 'create',
      id: 'watchtower',
      size: { x: 15, y: 18, z: 15 },
      name: 'Stone Watchtower',
    }, deps)
    expect(createRes.ok).toBe(true)

    // 2. Run procedural Node vm script
    const scriptRes = await commandByName('blueprint_run_script')!.run({
      id: 'watchtower',
      script: `
        b.cylinder(7, 0, 7, 5, 12, 'minecraft:stone_bricks', true)
        b.cylinder(7, 0, 7, 5, 1, 'minecraft:cobblestone', false)
        b.sphere(7, 12, 7, 5, 'minecraft:deepslate_tile_slab', { hollow: true, dome: true })
        b.replace('minecraft:stone_bricks', [
          { block: 'minecraft:stone_bricks', weight: 7 },
          { block: 'minecraft:mossy_stone_bricks', weight: 3 },
        ])
        log('watchtower complete')
        return { blocks: b.size }
      `,
      seed: 99,
    }, deps)
    expect(scriptRes.ok).toBe(true)
    if (!scriptRes.ok) return
    expect((scriptRes.data as any).blockCount).toBeGreaterThan(200)
    expect((scriptRes.data as any).logs).toEqual(['watchtower complete'])

    // 3. Inspect ASCII floor slice
    const sliceRes = await commandByName('blueprint_project')!.run({
      action: 'slice',
      id: 'watchtower',
      y: 0,
    }, deps)
    expect(sliceRes.ok).toBe(true)
    if (!sliceRes.ok) return
    expect((sliceRes.data as any).rows).toHaveLength(15)

    // 4. Render 2x2 cutaway preview
    const renderRes = await commandByName('blueprint_render')!.run({
      id: 'watchtower',
      mode: 'sheet',
      maxY: 11,
    }, deps)
    expect(renderRes.ok).toBe(true)
    if (!renderRes.ok) return
    expect(mockRender).toHaveBeenCalledTimes(1)
    expect((renderRes.data as any).__images).toHaveLength(1)
    expect((renderRes.data as any).presentation.blueprintPreview).toBeDefined()

    // 5. Export both .litematic to schematics/ and .nbt to a world save
    const exportLite = await commandByName('blueprint_export')!.run({
      id: 'watchtower',
      format: 'litematic',
    }, deps)
    expect(exportLite.ok).toBe(true)
    if (!exportLite.ok) return
    expect(await pathExists((exportLite.data as any).outputPath)).toBe(true)

    const exportNbt = await commandByName('blueprint_export')!.run({
      id: 'watchtower',
      format: 'structure',
      saveName: 'MyWorld',
      namespace: 'ai',
    }, deps)
    expect(exportNbt.ok).toBe(true)
    if (!exportNbt.ok) return
    expect((exportNbt.data as any).placeCommand).toBe('/place template ai:watchtower')
    expect(await pathExists(join(instanceRoot, 'saves', 'MyWorld', 'generated', 'ai', 'structures', 'watchtower.nbt'))).toBe(true)
  })

  test('full paired Data Pack workflow: link 3D model -> custom block + worldgen structure -> validate -> export + enable in level.dat', async () => {
    const root = await makeTempDir('xmcl-datapack-e2e-')
    const instanceRoot = join(root, 'instances', 'datapack-lab')
    const gameDataPath = join(root, 'gamedata')
    const saveDir = join(instanceRoot, 'saves', 'TestWorld')
    await ensureDir(saveDir)

    // Create minimal gzipped level.dat with @xmcl/nbt schema prototype to verify DataPacks.Enabled mutation
    const dpCompound = {
      Enabled: ['vanilla'],
      Disabled: ['file/xmcl-neon-world'],
    }
    setPrototypeOf(dpCompound, { Enabled: [TagType.String], Disabled: [TagType.String] } as any)
    const dataCompound = {
      LevelName: 'TestWorld',
      DataPacks: dpCompound,
    }
    setPrototypeOf(dataCompound, {
      LevelName: TagType.String,
      DataPacks: { Enabled: [TagType.String], Disabled: [TagType.String] },
    } as any)
    const rootCompound = { Data: dataCompound }
    setPrototypeOf(rootCompound, {
      Data: {
        LevelName: TagType.String,
        DataPacks: { Enabled: [TagType.String], Disabled: [TagType.String] },
      },
    } as any)
    const initialLevel = await serialize(rootCompound, { compressed: 'gzip' })
    await writeFile(join(saveDir, 'level.dat'), initialLevel)

    const deps = createMockDeps({
      instanceRoot,
      gameDataPath,
      changesRoot: join(root, 'agent-control', 'changes'),
    })

    // 1. Create a 3D model project for our custom lamp block
    expect((await commandByName('model_project')!.run({
      action: 'create',
      id: 'neon-lamp-model',
      namespace: 'neon',
      modelPath: 'block/neon_lamp',
      displayPreset: 'block',
    }, deps)).ok).toBe(true)
    expect((await commandByName('model_edit')!.run({
      id: 'neon-lamp-model',
      ops: [{ op: 'add_elements', elements: [{ name: 'core', from: [2, 0, 2], to: [14, 14, 14] }] }],
      autoPackUv: { textureKey: '0', fillBackground: '#00f5d4' },
    }, deps)).ok).toBe(true)

    // 2. Create a voxel blueprint for worldgen
    expect((await commandByName('blueprint_project')!.run({
      action: 'create',
      id: 'obelisk',
      size: { x: 5, y: 9, z: 5 },
    }, deps)).ok).toBe(true)
    expect((await commandByName('blueprint_run_script')!.run({
      id: 'obelisk',
      script: `b.fill(0, 0, 0, 4, 0, 4, 'minecraft:obsidian'); b.fill(2, 1, 2, 2, 8, 2, 'minecraft:crying_obsidian');`,
    }, deps)).ok).toBe(true)

    // 3. Create Data Pack (auto-detects MC 1.21.4 from instance -> pack_format 61, singular folders)
    const dpCreate = await commandByName('datapack_project')!.run({
      action: 'create',
      id: 'neon-world',
      namespace: 'neon',
    }, deps)
    expect(dpCreate.ok).toBe(true)
    if (!dpCreate.ok) return
    expect((dpCreate.data as any).packFormat).toBe(61)
    expect((dpCreate.data as any).usesSingularFolders).toBe(true)

    // 4. Scaffold custom block linked to the 3D model + worldgen structure linked to the blueprint
    const blockRes = await commandByName('datapack_scaffold')!.run({
      id: 'neon-world',
      kind: 'custom_block',
      blockId: 'neon_lamp',
      displayName: 'Neon Lamp',
      modelProjectId: 'neon-lamp-model',
      solid: true,
      recipe: {
        type: 'shapeless',
        ingredients: ['minecraft:glowstone', 'minecraft:amethyst_shard'],
      },
    }, deps)
    expect(blockRes.ok).toBe(true)
    if (!blockRes.ok) return
    expect((blockRes.data as any).itemModel).toBe('neon:neon_lamp')
    expect((blockRes.data as any).validation.valid).toBe(true)

    const structRes = await commandByName('datapack_scaffold')!.run({
      id: 'neon-world',
      kind: 'worldgen_structure',
      blueprintId: 'obelisk',
      structureName: 'obsidian_obelisk',
      biomes: '#minecraft:is_overworld',
      spacing: 20,
      separation: 6,
    }, deps)
    expect(structRes.ok).toBe(true)
    if (!structRes.ok) return
    expect((structRes.data as any).placeStructureCommand).toBe('/place structure neon:obsidian_obelisk')
    expect((structRes.data as any).validation.valid).toBe(true)

    // 5. Write custom function via datapack_file and validate
    const writeRes = await commandByName('datapack_file')!.run({
      action: 'write',
      id: 'neon-world',
      files: {
        'data/neon/function/welcome.mcfunction': 'tellraw @a {"text":"Neon World Active!","color":"aqua"}\n',
      },
    }, deps)
    expect(writeRes.ok).toBe(true)
    const valRes = await commandByName('datapack_project')!.run({
      action: 'validate',
      id: 'neon-world',
    }, deps)
    expect(valRes.ok).toBe(true)
    if (!valRes.ok) return
    expect((valRes.data as any).validation.valid).toBe(true)

    // 6. Export Data Pack into TestWorld + paired 3D Model Resource Pack in one call
    const expRes = await commandByName('datapack_export')!.run({
      id: 'neon-world',
      saveName: 'TestWorld',
      linkedModelProjectIds: ['neon-lamp-model'],
      enableResourcePack: true,
    }, deps)
    expect(expRes.ok).toBe(true)
    if (!expRes.ok) return
    const expData = expRes.data as any
    expect(expData.datapack.enabledInLevelDat).toBe(true)
    expect(expData.pairedResourcePacks).toHaveLength(1)
    expect(expData.pairedResourcePacks[0].enabled).toBe(true)

    // Verify files on disk
    expect(await pathExists(join(saveDir, 'datapacks', 'xmcl-neon-world', 'pack.mcmeta'))).toBe(true)
    expect(await pathExists(join(saveDir, 'datapacks', 'xmcl-neon-world', 'data/neon/structure/obsidian_obelisk.nbt'))).toBe(true)
    expect(await pathExists(join(saveDir, 'datapacks', 'xmcl-neon-world', 'data/neon/function/place_neon_lamp.mcfunction'))).toBe(true)
    expect(await pathExists(join(instanceRoot, 'resourcepacks', 'xmcl-neon-world-assets', 'assets/neon/models/block/neon_lamp.json'))).toBe(true)

    // Verify level.dat has file/xmcl-neon-world in Enabled and removed from Disabled
    const updatedLevel = await deserialize(await readFile(join(saveDir, 'level.dat')), { compressed: 'gzip' }) as any
    expect(updatedLevel.Data.DataPacks.Enabled).toContain('file/xmcl-neon-world')
    expect(updatedLevel.Data.DataPacks.Disabled).not.toContain('file/xmcl-neon-world')
  })

  test('places custom 3D models inside a voxel blueprint and resolves them into blueprint_render payload', async () => {
    const root = await makeTempDir('xmcl-bp-custom-model-')
    const instanceRoot = join(root, 'instances', 'creative')
    const gameDataPath = join(root, 'gamedata')
    await ensureDir(instanceRoot)

    let capturedPayload: any
    const mockRender = vi.fn(async (payload) => {
      capturedPayload = payload
      const dummy = encodePng(4, 4, createBlankTexture(4, 4, '#335577').rgba)
      return {
        mimeType: 'image/png' as const,
        data: Buffer.from(dummy).toString('base64'),
        width: 4,
        height: 4,
        views: ['ISO Front-Right', 'ISO Back-Left', 'Front', 'Top'],
      }
    })

    const deps = createMockDeps({
      instanceRoot,
      gameDataPath,
      changesRoot: join(root, 'agent-control', 'changes'),
      renderModelPreview: mockRender,
    })

    // 1. Create a custom 3D lantern model
    expect((await commandByName('model_project')!.run({
      action: 'create',
      id: 'cyber-lantern',
      namespace: 'cyber',
      modelPath: 'block/cyber_lantern',
      displayPreset: 'block',
    }, deps)).ok).toBe(true)
    expect((await commandByName('model_edit')!.run({
      id: 'cyber-lantern',
      ops: [{ op: 'add_elements', elements: [{ name: 'core', from: [4, 2, 4], to: [12, 14, 12] }] }],
      autoPackUv: { textureKey: '0', fillBackground: '#00e5ff' },
    }, deps)).ok).toBe(true)

    // 2. Build a small pavilion and place custom models both via script b.placeModel() and declarative place_model op
    expect((await commandByName('blueprint_project')!.run({
      action: 'create',
      id: 'cyber-shrine',
      size: { x: 7, y: 6, z: 7 },
    }, deps)).ok).toBe(true)

    const scriptRes = await commandByName('blueprint_run_script')!.run({
      id: 'cyber-shrine',
      script: `
        b.fill(0, 0, 0, 6, 0, 6, 'minecraft:deepslate_bricks');
        b.placeModel(3, 1, 3, 'cyber-lantern', { rotationY: 45, scale: 1.25, solid: true });
      `,
    }, deps)
    expect(scriptRes.ok).toBe(true)

    const opRes = await commandByName('blueprint_edit')!.run({
      id: 'cyber-shrine',
      ops: [
        { op: 'place_model', x: 1, y: 1, z: 1, modelId: 'cyber:cyber_lantern', rotationY: 90, lightLevel: 15 },
      ],
    }, deps)
    expect(opRes, JSON.stringify(opRes)).toMatchObject({ ok: true })

    // 3. Render blueprint and verify customModels + customPlacements are automatically resolved & passed to WebGL renderer
    const renderRes = await commandByName('blueprint_render')!.run({
      id: 'cyber-shrine',
      mode: 'sheet',
    }, deps)
    expect(renderRes.ok).toBe(true)
    if (!renderRes.ok) return
    expect(mockRender).toHaveBeenCalledTimes(1)
    expect(capturedPayload.kind).toBe('blueprint')
    expect(capturedPayload.customPlacements).toHaveLength(2)
    expect(capturedPayload.customModels['cyber-lantern']).toBeDefined()
    expect(capturedPayload.customModels['cyber:cyber_lantern']).toBeDefined()
    expect((renderRes.data as any).customModelCount).toBe(2)
    expect((renderRes.data as any).presentation.blueprintPreview.customPlacements).toHaveLength(2)
    expect((renderRes.data as any).presentation.blueprintPreview.customModels['cyber-lantern']).toBeDefined()
  })

  test('model_texture paintFaces batch-paints groups and faces in one call, and pagodaRoof/arch work in VM script', async () => {
    const root = await makeTempDir('xmcl-paintfaces-')
    const instanceRoot = join(root, 'instances', 'creative')
    const gameDataPath = join(root, 'gamedata')
    await ensureDir(instanceRoot)

    const deps = createMockDeps({
      instanceRoot,
      gameDataPath,
      changesRoot: join(root, 'agent-control', 'changes'),
    })

    expect((await commandByName('model_project')!.run({
      action: 'create',
      id: 'tea-lantern',
      namespace: 'tang',
      modelPath: 'block/tea_lantern',
      displayPreset: 'block',
    }, deps)).ok).toBe(true)

    expect((await commandByName('model_edit')!.run({
      id: 'tea-lantern',
      ops: [{
        op: 'add_elements',
        elements: [
          { name: 'frame_a', group: 'wood', from: [3, 0, 3], to: [5, 12, 5] },
          { name: 'frame_b', group: 'wood', from: [11, 0, 3], to: [13, 12, 5] },
          { name: 'core', group: 'glow', from: [5, 2, 5], to: [11, 10, 11], shade: false },
        ],
      }],
      // Pass "#0" with leading '#' to ensure textureKey normalization still resizes the canvas to atlas dimensions
      autoPackUv: { textureKey: '#0', pixelsPerBlock: 16, fillBackground: '#181818' },
    }, deps)).ok).toBe(true)

    const batchTex = await commandByName('model_texture')!.run({
      id: 'tea-lantern',
      paintFaces: [
        {
          target: 'group:wood',
          faces: ['all'],
          ops: [{ op: 'gradient', from: '#4a2511', to: '#6e3819', direction: 'vertical' }],
        },
        {
          target: 'core',
          faces: ['sides'],
          grid: {
            palette: { R: '#cc2222', Y: '#ffdd55' },
            rows: ['RYYR', 'YYYY', 'RYYR'],
          },
        },
      ],
    }, deps)
    expect(batchTex.ok).toBe(true)
    if (!batchTex.ok) return
    expect((batchTex.data as any).width).toBeGreaterThanOrEqual(32)
    expect((batchTex.data as any).paintedFaceCount).toBe(16) // 2*6 wood faces + 4 core side faces
    expect((batchTex.data as any).paintedPixels).toBeGreaterThan(0)

    expect((await commandByName('blueprint_project')!.run({
      action: 'create',
      id: 'mini-pagoda',
      size: { x: 13, y: 12, z: 13 },
    }, deps)).ok).toBe(true)

    const bpScript = await commandByName('blueprint_run_script')!.run({
      id: 'mini-pagoda',
      script: `
        b.arch(6, 1, 2, 5, 4, 'x', 'minecraft:dark_oak_log[axis=y]', { stair: 'minecraft:dark_oak_stairs' });
        b.pagodaRoof(1, 5, 1, 11, 11, { stairs: 'minecraft:deepslate_tile_stairs', slab: 'minecraft:deepslate_tile_slab', upturnCorners: true });
      `,
    }, deps)
    expect(bpScript.ok).toBe(true)
    if (!bpScript.ok) return
    expect((bpScript.data as any).blockCount).toBeGreaterThan(100)
  })

  test('full AI Skin Studio workflow: Classic & Slim variants, multi-layer stack, 3D preview, Local Closet save/re-edit, and account upload', async () => {
    const root = await makeTempDir('xmcl-skin-studio-')
    const instanceRoot = join(root, 'instances', 'skins')
    const gameDataPath = join(root, 'gamedata')
    await ensureDir(instanceRoot)

    const savedClosetSkins: Array<{ id: string; name: string; url: string; slim: boolean; dateAdded: number }> = []
    const equippedSkinIds: Record<string, string> = {}
    const uploadedCalls: Array<{ userId?: string; skinUrl: string; slim: boolean }> = []

    const mockRender = vi.fn(async (payload: any) => {
      expect(payload.kind).toBe('skin')
      expect(payload.skinUrl).toMatch(/^data:image\/png;base64,/)
      const dummy = encodePng(8, 8, createBlankTexture(8, 8, '#38bdf8').rgba)
      return {
        mimeType: 'image/png' as const,
        data: Buffer.from(dummy).toString('base64'),
        width: 8,
        height: 8,
        views: ['ISO Front-Right', 'ISO Back-Left', 'Front', 'Back'],
      }
    })

    const deps = createMockDeps({
      instanceRoot,
      gameDataPath,
      changesRoot: join(root, 'agent-control', 'changes'),
      renderModelPreview: mockRender,
    })
    Object.assign(deps.port, {
      listLocalSkins: async () => ({
        skins: [...savedClosetSkins],
        equippedSkinIds: { ...equippedSkinIds },
      }),
      saveLocalSkin: async (input: { name: string; source: string; slim: boolean }) => {
        const entry = {
          id: `closet-${savedClosetSkins.length + 1}`,
          name: input.name,
          url: `file://${input.source}`,
          slim: input.slim,
          dateAdded: Date.now(),
        }
        savedClosetSkins.unshift(entry)
        return entry
      },
      removeLocalSkin: async ({ id }: { id: string }) => {
        const idx = savedClosetSkins.findIndex(s => s.id === id)
        if (idx >= 0) savedClosetSkins.splice(idx, 1)
        return { ok: true as const }
      },
      setEquippedLocalSkin: async ({ account, id }: { account: string; id: string }) => {
        equippedSkinIds[account] = id
        return { ok: true as const }
      },
      getAccountSkinDetails: async () => [{
        userId: 'user-ms-1',
        username: 'StevePlayer',
        authority: 'https://login.microsoftonline.com/consumers/oauth2/v2.0',
        profileId: 'prof-1',
        profileName: 'StevePlayer',
        skinUrl: savedClosetSkins[0]?.url,
        slim: savedClosetSkins[0]?.slim ?? false,
        uploadable: true,
        invalidated: false,
      }],
      uploadAccountSkin: async (input: { userId?: string; skinUrl: string; slim: boolean }) => {
        uploadedCalls.push(input)
        return {
          ok: true as const,
          userId: input.userId || 'user-ms-1',
          profileId: 'prof-1',
          profileName: 'StevePlayer',
          authority: 'https://login.microsoftonline.com/consumers/oauth2/v2.0',
          slim: input.slim,
        }
      },
    })

    // 1. Create Slim (Alex 3px arms) skin project
    const created = await commandByName('skin_project')!.run({
      action: 'create',
      id: 'cyber-alex',
      name: 'Cyber Alex',
      variant: 'slim',
    }, deps)
    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect((created.data as any).variant).toBe('slim')
    expect((created.data as any).armWidth).toBe(3)
    expect((created.data as any).layers.map((l: any) => l.id)).toEqual(['base', 'clothing', 'accessories'])

    // 2. Add a custom non-destructive layer and paint base + overlay across layers + mirror arm
    expect((await commandByName('skin_layer')!.run({
      id: 'cyber-alex',
      action: 'add',
      layerId: 'glow-trim',
      name: 'Neon Trim',
      opacity: 0.9,
    }, deps)).ok).toBe(true)

    const editBase = await commandByName('skin_edit')!.run({
      id: 'cyber-alex',
      layerId: 'base',
      paintParts: [
        { part: 'head', partLayer: 'base', faces: ['all'], ops: [{ op: 'fill', color: '#f2c6a0' }] },
        { part: 'body', partLayer: 'base', faces: ['all'], ops: [{ op: 'fill', color: '#1e293b' }] },
        { part: 'right_arm', partLayer: 'base', faces: ['all'], ops: [{ op: 'fill', color: '#334155' }] },
        { part: 'right_leg', partLayer: 'base', faces: ['all'], ops: [{ op: 'fill', color: '#0f172a' }] },
      ],
      mirrorLimbs: [
        { limb: 'arm', from: 'right' },
        { limb: 'leg', from: 'right' },
      ],
    }, deps)
    expect(editBase.ok).toBe(true)
    if (!editBase.ok) return
    expect((editBase.data as any).presentation.skinPreview.slim).toBe(true)

    const editOverlay = await commandByName('skin_edit')!.run({
      id: 'cyber-alex',
      layerId: 'glow-trim',
      paintParts: [
        { part: 'head', partLayer: 'overlay', faces: ['front'], ops: [{ op: 'fill', color: '#38bdf8' }] },
      ],
    }, deps)
    expect(editOverlay.ok).toBe(true)

    // 3. Render 3D character sheet & UV map
    const render3d = await commandByName('skin_render')!.run({
      id: 'cyber-alex',
      mode: 'sheet',
      size: 512,
    }, deps)
    expect(render3d.ok).toBe(true)
    if (!render3d.ok) return
    expect(mockRender).toHaveBeenCalledTimes(1)
    expect((render3d.data as any).__images).toHaveLength(1)
    expect((render3d.data as any).presentation.skinPreview.slim).toBe(true)

    // 4. Save to Local Closet AND upload to user account
    const savedAndUploaded = await commandByName('skin_save')!.run({
      id: 'cyber-alex',
      target: 'closet_and_upload',
      name: 'Cyber Alex v1',
    }, deps)
    expect(savedAndUploaded.ok).toBe(true)
    if (!savedAndUploaded.ok) return
    expect((savedAndUploaded.data as any).closet.closetSkinId).toBe('closet-1')
    expect((savedAndUploaded.data as any).upload.profileName).toBe('StevePlayer')
    expect(uploadedCalls).toHaveLength(1)
    expect(uploadedCalls[0]!.slim).toBe(true)
    expect(equippedSkinIds['user-ms-1']).toBe('closet-1')

    // 5. Re-import from Local Closet, switch to Classic (Steve 4px arms), and export to PNG file
    const reimported = await commandByName('skin_project')!.run({
      action: 'import_closet',
      id: 'cyber-steve-reedit',
      closetSkinId: 'closet-1',
    }, deps)
    expect(reimported.ok).toBe(true)
    if (!reimported.ok) return
    expect((reimported.data as any).variant).toBe('slim')

    const switched = await commandByName('skin_project')!.run({
      action: 'set_meta',
      id: 'cyber-steve-reedit',
      variant: 'classic',
    }, deps)
    expect(switched.ok).toBe(true)
    if (!switched.ok) return
    expect((switched.data as any).armWidth).toBe(4)

    const fileExport = await commandByName('skin_save')!.run({
      id: 'cyber-steve-reedit',
      target: 'file',
      outputPath: 'skins/cyber-steve.png',
    }, deps)
    expect(fileExport.ok).toBe(true)
    if (!fileExport.ok) return
    expect(await pathExists((fileExport.data as any).outputPath)).toBe(true)

    // 6. Import any online player's skin by username (import_player) and convert to slim
    const remoteSkinPath = (fileExport.data as any).outputPath as string
    deps.port.resolvePlayerSkin = vi.fn(async ({ username, authority }) => ({
      url: `file://${remoteSkinPath}`,
      slim: false,
      authority: authority === 'littleskin' ? 'https://littleskin.cn/api/yggdrasil' : 'x://microsoft',
    }))
    const importedPlayer = await commandByName('skin_project')!.run({
      action: 'import_player',
      id: 'notch-remix',
      playerName: 'Notch',
      authority: 'microsoft',
      variant: 'slim',
    }, deps)
    expect(importedPlayer.ok).toBe(true)
    if (!importedPlayer.ok) return
    expect(deps.port.resolvePlayerSkin).toHaveBeenCalledWith({ username: 'Notch', authority: 'microsoft' })
    expect((importedPlayer.data as any).variant).toBe('slim')
    expect((importedPlayer.data as any).armWidth).toBe(3)
    expect((importedPlayer.data as any).importedFromPlayer).toMatchObject({
      playerName: 'Notch',
      authority: 'x://microsoft',
      sourceSlim: false,
    })
    expect((importedPlayer.data as any).layers.map((l: any) => l.id)).toEqual(['base', 'overlay'])
  })
})
