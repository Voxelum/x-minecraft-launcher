import { describe, expect, test } from 'vitest'
import {
  applyModelEditOps,
  applyPixelOps,
  autoPackModelUv,
  compileModelResourcePackFiles,
  createBlankTexture,
  createModelProject,
  decodePng,
  deserializeModelProject,
  encodePng,
  getPixel,
  paintSymbolGrid,
  renderTexturePreviewPng,
  resolveFacePixelRect,
  resolveResourcePackFormat,
  serializeModelProject,
  textureToSymbolGrid,
  validateMcJavaModel,
} from './index'

describe('@xmcl/model-studio PNG codec', () => {
  test('roundtrips RGBA PNG accurately', () => {
    const tex = createBlankTexture(4, 3, '#112233ff')
    applyPixelOps(tex, [
      { op: 'fill', color: '#ff0088cc', x: 1, y: 1, width: 2, height: 1 },
    ])
    const png = encodePng(tex.width, tex.height, tex.rgba)
    const decoded = decodePng(png)
    expect(decoded.width).toBe(4)
    expect(decoded.height).toBe(3)
    expect(Array.from(decoded.rgba)).toEqual(Array.from(tex.rgba))
  })
})

describe('@xmcl/model-studio pixel symbol grid', () => {
  test('paints palette + ASCII symbol grid and supports roundtrip inspection', () => {
    const tex = createBlankTexture(4, 4)
    const res = paintSymbolGrid(tex, {
      palette: {
        '.': 'transparent',
        '#': '#1a1a2e',
        'G': '#00e5ff',
      },
      rows: [
        '.##.',
        '#GG#',
        '#GG#',
        '.##.',
      ],
    })
    expect(res.paintedPixels).toBe(16)
    expect(getPixel(tex, 0, 0)).toEqual([0, 0, 0, 0])
    expect(getPixel(tex, 1, 0)).toEqual([0x1a, 0x1a, 0x2e, 255])
    expect(getPixel(tex, 1, 1)).toEqual([0x00, 0xe5, 0xff, 255])

    const inspected = textureToSymbolGrid(tex)
    expect(inspected.rows).toHaveLength(4)
    expect(Object.values(inspected.palette)).toContain('#1a1a2e')
    expect(Object.values(inspected.palette)).toContain('#00e5ff')
  })

  test('supports space as keep and fitToClip scaling into a face UV rect', () => {
    const tex = createBlankTexture(8, 8, '#000000ff')
    paintSymbolGrid(tex, {
      palette: {
        'R': '#ff0000',
        ' ': 'keep',
      },
      rows: [
        'R ',
        ' R',
      ],
      clip: { x: 2, y: 2, width: 4, height: 4 },
      fitToClip: true,
    })
    // Top-left 2x2 of clip should be red, top-right 2x2 kept black
    expect(getPixel(tex, 2, 2)).toEqual([255, 0, 0, 255])
    expect(getPixel(tex, 3, 3)).toEqual([255, 0, 0, 255])
    expect(getPixel(tex, 4, 2)).toEqual([0, 0, 0, 255])
    expect(getPixel(tex, 5, 5)).toEqual([255, 0, 0, 255])
  })
})

describe('@xmcl/model-studio native MC model editing, UV packing & export', () => {
  test('builds sword model, mirrors guard, auto-packs UVs, paints face, validates and exports pack files', () => {
    const project = createModelProject({
      id: 'cyber-sword',
      namespace: 'cyber',
      modelPath: 'item/cyber_sword',
      displayPreset: 'item_sword',
    })

    applyModelEditOps(project.model, [
      {
        op: 'add_elements',
        elements: [
          { name: 'handle', group: 'hilt', from: [7, 0, 7], to: [9, 5, 9] },
          { name: 'guard_left', group: 'guard', from: [4, 5, 7], to: [8, 7, 9] },
          { name: 'blade', group: 'blade', from: [7, 7, 7.5], to: [9, 22, 8.5] },
        ],
      },
      {
        op: 'mirror',
        target: 'guard_left',
        axis: 'x',
        plane: 8,
        duplicate: true,
        nameSuffix: '_right',
      },
    ])

    expect(project.model.elements).toHaveLength(4)
    const guardRight = project.model.elements!.find(e => e.name === 'guard_left_right')!
    expect(guardRight.from).toEqual([8, 5, 7])
    expect(guardRight.to).toEqual([12, 7, 9])

    const packRes = autoPackModelUv(project.model, { textureKey: '0', pixelsPerBlock: 16 })
    expect(packRes.atlasWidth).toBeGreaterThanOrEqual(16)
    expect(packRes.faces.length).toBe(24)

    // Resize texture to atlas size and paint blade north face directly by face rect
    const texRef = project.model.textures!['0']!
    project.textures[texRef] = createBlankTexture(packRes.atlasWidth, packRes.atlasHeight, '#1f2430')
    const bladeEl = project.model.elements!.find(e => e.name === 'blade')!
    const rect = resolveFacePixelRect(bladeEl, 'north', packRes.atlasWidth, packRes.atlasHeight)
    paintSymbolGrid(project.textures[texRef]!, {
      palette: { 'C': '#00f0ff', 'W': '#ffffff' },
      rows: ['CW', 'WC'],
      clip: rect,
      fitToClip: true,
    })

    const preview = renderTexturePreviewPng(project.textures[texRef]!, {
      uvRects: packRes.faces.map(f => f.pixelRect),
      showPixelGrid: true,
    })
    expect(decodePng(preview.png).width).toBe(preview.width)

    const validation = validateMcJavaModel(project.model, { knownTextures: new Set(Object.keys(project.textures)) })
    expect(validation.valid).toBe(true)
    expect(validation.stats.elementCount).toBe(4)

    // Serialize / deserialize roundtrip
    const roundtripped = deserializeModelProject(serializeModelProject(project))
    expect(roundtripped.model.elements).toHaveLength(4)
    expect(roundtripped.textures[texRef]!.width).toBe(packRes.atlasWidth)

    // Compile resource pack files
    const compiled = compileModelResourcePackFiles(project, { minecraftVersion: '1.21.4' })
    expect(compiled.validation.valid).toBe(true)
    expect(compiled.files.map(f => f.path)).toEqual([
      'pack.mcmeta',
      'assets/cyber/models/item/cyber_sword.json',
      'assets/cyber/textures/item/cyber_sword.png',
      'assets/cyber/items/cyber_sword.json',
    ])
    expect(compiled.giveCommand).toContain('cyber:cyber_sword')
    // Ensure studio-only `group` field is stripped from exported JSON
    const exportedJson = JSON.parse(compiled.files[1]!.content as string)
    expect(exportedJson.elements[0].group).toBeUndefined()
  })

  test('detects out-of-bounds coordinates and unresolved texture variables', () => {
    const project = createModelProject({ id: 'bad', modelPath: 'block/bad', textureSize: 0 })
    applyModelEditOps(project.model, [
      {
        op: 'add_elements',
        elements: [{ name: 'huge', from: [-20, 0, 0], to: [16, 16, 16], texture: '#missing' }],
      },
    ])
    const validation = validateMcJavaModel(project.model)
    expect(validation.valid).toBe(false)
    expect(validation.issues.some(i => i.code === 'coord_out_of_bounds')).toBe(true)
    expect(validation.issues.some(i => i.code === 'unresolved_texture_var')).toBe(true)
  })

  test('resolves Minecraft resource pack format across versions', () => {
    expect(resolveResourcePackFormat('1.20.1')).toBe(15)
    expect(resolveResourcePackFormat('1.21.1')).toBe(34)
    expect(resolveResourcePackFormat('1.21.4')).toBe(46)
    expect(resolveResourcePackFormat('1.21.5')).toBe(55)
  })
})
