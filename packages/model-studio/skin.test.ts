import { describe, expect, test } from 'vitest'
import {
  clearSkinRegion,
  convertSkinVariant,
  createSkinProject,
  deserializeSkinProject,
  encodeSkinProjectPng,
  flattenSkinProject,
  inspectSkinPartGrid,
  mirrorSkinLimb,
  normalizeSkinImageTo64x64,
  paintSkinParts,
  renderSkinSheetPreviewPng,
  resolveSkinFaceRect,
  serializeSkinProject,
} from './skin'
import { createBlankTexture, getPixel } from './pixel'
import { decodePng } from './png'

describe('AI Skin Studio core engine', () => {
  test('resolves exact Classic (4px) vs Slim (3px) arm UV rectangles for base and overlay', () => {
    // Head base & overlay
    expect(resolveSkinFaceRect('head', 'base', 'front', 'classic')).toEqual({ x: 8, y: 8, width: 8, height: 8 })
    expect(resolveSkinFaceRect('head', 'overlay', 'front', 'classic')).toEqual({ x: 40, y: 8, width: 8, height: 8 })

    // Right arm base front: Classic 4x12 vs Slim 3x12
    expect(resolveSkinFaceRect('right_arm', 'base', 'front', 'classic')).toEqual({ x: 44, y: 20, width: 4, height: 12 })
    expect(resolveSkinFaceRect('right_arm', 'base', 'front', 'slim')).toEqual({ x: 44, y: 20, width: 3, height: 12 })

    // Left arm overlay front & back: Slim 3x12 shifted back accordingly
    expect(resolveSkinFaceRect('left_arm', 'overlay', 'front', 'slim')).toEqual({ x: 52, y: 52, width: 3, height: 12 })
    expect(resolveSkinFaceRect('left_arm', 'overlay', 'back', 'slim')).toEqual({ x: 59, y: 52, width: 3, height: 12 })
    expect(resolveSkinFaceRect('left_arm', 'overlay', 'back', 'classic')).toEqual({ x: 60, y: 52, width: 4, height: 12 })
  })

  test('supports multi-layer non-destructive alpha compositing, visibility, opacity, and serialization', () => {
    const project = createSkinProject({
      id: 'mage',
      name: 'Arcane Mage',
      variant: 'slim',
    })
    expect(project.layers.map(l => l.id)).toEqual(['base', 'clothing', 'accessories'])

    // Paint skin base on "base" layer
    paintSkinParts(project, 'base', [
      { part: 'head', partLayer: 'base', faces: ['all'], ops: [{ op: 'fill', color: '#f0c090' }] },
      { part: 'body', partLayer: 'base', faces: ['all'], ops: [{ op: 'fill', color: '#3344aa' }] },
    ])

    // Paint semi-transparent visor on "accessories" layer over head front + 3D hat overlay
    paintSkinParts(project, 'accessories', [
      {
        part: 'head',
        partLayer: 'base',
        faces: ['front'],
        grid: {
          palette: { '.': 'transparent', V: '#00ffff80' },
          rows: [
            '........',
            '........',
            'VVVVVVVV',
            '........',
            '........',
            '........',
            '........',
            '........',
          ],
        },
      },
      {
        part: 'head',
        partLayer: 'overlay',
        faces: ['top'],
        ops: [{ op: 'fill', color: '#ff2255' }],
      },
    ])

    const flat1 = flattenSkinProject(project)
    // Blended visor pixel at head front (x=8, y=10) mixes cyan over peach
    const visorPx = getPixel(flat1, 8, 10)
    expect(visorPx[3]).toBe(255)
    expect(visorPx[2]).toBeGreaterThan(180)
    // Hat overlay top (x=40, y=0) is solid crimson
    expect(getPixel(flat1, 40, 0)).toEqual([255, 34, 85, 255])

    // Hiding "accessories" layer restores original base skin cleanly
    project.layers.find(l => l.id === 'accessories')!.visible = false
    const flatHidden = flattenSkinProject(project)
    expect(getPixel(flatHidden, 8, 10)).toEqual([0xf0, 0xc0, 0x90, 255])
    expect(getPixel(flatHidden, 40, 0)).toEqual([0, 0, 0, 0])

    // Roundtrip serialization preserves variant, layers, visibility, and pixel data
    const restored = deserializeSkinProject(serializeSkinProject(project))
    expect(restored.variant).toBe('slim')
    expect(restored.layers.map(l => ({ id: l.id, visible: l.visible }))).toEqual([
      { id: 'base', visible: true },
      { id: 'clothing', visible: true },
      { id: 'accessories', visible: false },
    ])

    // Flattened PNG encodes to valid 64x64 PNG
    const png = encodeSkinProjectPng(restored)
    const decoded = decodePng(png)
    expect(decoded.width).toBe(64)
    expect(decoded.height).toBe(64)

    // Preview sheet renders upscaled image
    const sheet = renderSkinSheetPreviewPng(restored, true)
    expect(sheet.width).toBe(512)
    expect(sheet.height).toBe(512)
  })

  test('mirrors right arm/leg onto left arm/leg with horizontal flip for Slim 3px arms', () => {
    const project = createSkinProject({ id: 'mirror-test', variant: 'slim' })
    paintSkinParts(project, 'base', [
      {
        part: 'right_arm',
        partLayer: 'base',
        faces: ['front'],
        grid: {
          palette: { R: '#ff0000', G: '#00ff00', B: '#0000ff' },
          rows: Array.from({ length: 12 }, () => 'RGB'),
        },
      },
      {
        part: 'right_arm',
        partLayer: 'overlay',
        faces: ['front'],
        grid: {
          palette: { '.': 'transparent', Y: '#ffff00' },
          rows: Array.from({ length: 12 }, () => 'Y..'),
        },
      },
    ])

    const mirrorRes = mirrorSkinLimb(project, { layerId: 'base', limb: 'arm', from: 'right' })
    expect(mirrorRes.copiedPixels).toBeGreaterThan(0)

    // Left arm front should be horizontally flipped: BGR on base, ..Y on overlay
    const leftBase = inspectSkinPartGrid(project, { part: 'left_arm', partLayer: 'base', face: 'front' })
    expect(leftBase.rect).toEqual({ x: 36, y: 52, width: 3, height: 12 })
    const leftBasePx0 = getPixel(flattenSkinProject(project), 36, 52)
    const leftBasePx2 = getPixel(flattenSkinProject(project), 38, 52)
    expect(leftBasePx0).toEqual([0, 0, 255, 255])
    expect(leftBasePx2).toEqual([255, 0, 0, 255])

    const leftOverlayPx2 = getPixel(flattenSkinProject(project), 54, 52)
    expect(leftOverlayPx2).toEqual([255, 255, 0, 255])

    // Clear removes pixels on target face
    clearSkinRegion(project, { layerId: 'base', part: 'left_arm', partLayer: 'overlay', faces: ['front'] })
    expect(getPixel(flattenSkinProject(project), 54, 52)).toEqual([0, 0, 0, 0])
  })

  test('upgrades legacy 64x32 skins to 64x64 by mirroring right limbs onto left limbs', () => {
    const legacy = createBlankTexture(64, 32, '#00000000')
    // Paint right leg front (4, 20) 4x12 green
    for (let y = 20; y < 32; y++) {
      for (let x = 4; x < 8; x++) {
        const idx = (y * 64 + x) * 4
        legacy.rgba[idx] = 0x10
        legacy.rgba[idx + 1] = 0xc0
        legacy.rgba[idx + 2] = 0x40
        legacy.rgba[idx + 3] = 0xff
      }
    }
    const upgraded = normalizeSkinImageTo64x64(legacy)
    expect(upgraded.length).toBe(64 * 64 * 4)
    // Left leg front starts at (20, 52)
    const idx = (52 * 64 + 20) * 4
    expect([upgraded[idx], upgraded[idx + 1], upgraded[idx + 2], upgraded[idx + 3]]).toEqual([0x10, 0xc0, 0x40, 0xff])
  })

  test('converts arm UVs cleanly between Slim (3px) and Classic (4px) and offsets face-local ops', () => {
    const project = createSkinProject({ id: 'variant-conv', variant: 'slim' })
    paintSkinParts(project, 'base', [
      { part: 'right_arm', partLayer: 'base', faces: ['all'], ops: [{ op: 'fill', color: '#224466' }] },
      // Face-local op: y=8..10 inside the 3x12 arm front rect should paint cuff pixels at (44..46, 28..30)
      { part: 'right_arm', partLayer: 'overlay', faces: ['front'], ops: [{ op: 'fill', x: 0, y: 8, width: 3, height: 3, color: '#38bdf8' }] },
    ])
    mirrorSkinLimb(project, { layerId: 'base', limb: 'arm', from: 'right' })

    // Verify face-local cuff painted on Slim right_arm overlay front (44, 44) = (44, 36+8)
    expect(getPixel(flattenSkinProject(project), 44, 44)).toEqual([0x38, 0xbd, 0xf8, 255])

    // Convert Slim -> Classic (3px -> 4px): back face should remap cleanly with no transparent gaps!
    convertSkinVariant(project, 'classic')
    expect(project.variant).toBe('classic')
    const backRect = resolveSkinFaceRect('right_arm', 'base', 'back', 'classic')
    const flat = flattenSkinProject(project)
    for (let x = backRect.x; x < backRect.x + backRect.width; x++) {
      expect(getPixel(flat, x, backRect.y)).toEqual([0x22, 0x44, 0x66, 255])
    }
    // Classic overlay cuff should span all 4px width at y=44
    for (let x = 44; x < 48; x++) {
      expect(getPixel(flat, x, 44)).toEqual([0x38, 0xbd, 0xf8, 255])
    }
  })
})
