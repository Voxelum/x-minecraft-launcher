import * as THREE from 'three'
import type {
  AgentUiRenderPreviewBlueprintPayload,
  AgentUiRenderPreviewResult,
  BlueprintCustomModelDefinition,
  BlueprintCustomModelPlacement,
} from '@xmcl/runtime-api'
import { loadBlockTexture } from './blockTexture'
import { buildMcModelGroup, type BuiltMcModelScene } from './mcModelRenderer'

const fallbackColor = (name: string) => {
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  const color = new THREE.Color()
  color.setHSL((hash % 360) / 360, 0.5, 0.55)
  return color
}

const isTranslucent = (name: string) => /glass|water|ice|bubble|slime|honey|portal|barrier/.test(name)
const isCutout = (name: string) =>
  /leaves|sapling|rail|_wire|torch|grass|fern|flower|door|pane|fence|sign|ladder|vine|lever|button|_bars|trapdoor|chain|lantern/.test(name)
const hasMultiFace = (name: string) =>
  /grass_block|podzol|mycelium|dirt_path|barrel|_log|_wood|smooth_stone|sandstone|quartz_pillar|crafting_table|furnace|bookshelf|tnt|pumpkin|hay_block|cactus/.test(name)

const getFoliageTint = (name: string): THREE.Color | undefined => {
  if (/birch_leaves/.test(name)) return new THREE.Color(0x80a755)
  if (/spruce_leaves/.test(name)) return new THREE.Color(0x619961)
  if (/leaves/.test(name)) return new THREE.Color(0x59ae30)
  if (/grass|fern|vine|lily_pad/.test(name)) return new THREE.Color(0x79c05a)
  if (/water/.test(name)) return new THREE.Color(0x3f76e4)
  return undefined
}

export interface BuiltBlueprintScene {
  root: THREE.Group
  dispose: () => void
}

/**
 * Build an InstancedMesh Three.js Group for a Minecraft voxel blueprint, loading vanilla & mod block
 * textures asynchronously from XMCL's `http://launcher/block-texture` cache.
 */
export async function buildBlueprintGroup(input: {
  size: { x: number; y: number; z: number }
  palette: Array<{ name: string; properties?: Record<string, string> }>
  voxels: number[]
  instancePath?: string
  customModels?: Record<string, BlueprintCustomModelDefinition>
  customPlacements?: BlueprintCustomModelPlacement[]
}): Promise<BuiltBlueprintScene> {
  const ownedMaterials: THREE.Material[] = []
  const builtCustomScenes: BuiltMcModelScene[] = []
  const sharedGeometry = new THREE.BoxGeometry(1, 1, 1)
  const root = new THREE.Group()
  const customModels = input.customModels ?? {}
  const customPlacements = input.customPlacements ?? []

  // Skip loading vanilla textures / creating box materials for palette entries overridden by custom 3D models,
  // or invisible marker blocks (barrier / light) that host an explicit custom model placement.
  const placementCells = new Set<string>()
  for (const p of customPlacements) {
    if (customModels[p.modelId]) {
      placementCells.add(`${Math.floor(p.x)},${Math.floor(p.y)},${Math.floor(p.z)}`)
    }
  }

  const paletteMaterials: Array<THREE.Material | THREE.Material[]> = input.palette.map((state) => {
    const isTrans = isTranslucent(state.name)
    const isWater = /water/.test(state.name)
    if (hasMultiFace(state.name)) {
      const sideMat = new THREE.MeshLambertMaterial({ color: fallbackColor(state.name) })
      const topMat = new THREE.MeshLambertMaterial({
        color: state.name === 'minecraft:grass_block' ? new THREE.Color(0x79c05a) : fallbackColor(state.name),
      })
      const bottomMat = new THREE.MeshLambertMaterial({ color: fallbackColor(state.name) })
      ownedMaterials.push(sideMat, topMat, bottomMat)
      return [sideMat, sideMat, topMat, bottomMat, sideMat, sideMat]
    }
    const tint = getFoliageTint(state.name)
    const material = new THREE.MeshLambertMaterial({
      color: tint || fallbackColor(state.name),
      transparent: isTrans || isCutout(state.name),
      opacity: isWater ? 0.65 : (isTrans ? 0.75 : 1.0),
      depthWrite: !isTrans,
      alphaTest: isCutout(state.name) ? 0.5 : 0.05,
      side: isCutout(state.name) || isTrans ? THREE.DoubleSide : THREE.FrontSide,
    })
    ownedMaterials.push(material)
    return material
  })

  // Load block textures concurrently (best-effort with bounded timeout)
  const validEntries = input.palette
    .map((state, idx) => ({ state, idx }))
    .filter(({ state }) => state.name && state.name !== 'minecraft:air' && !customModels[state.name])

  let cursor = 0
  const workers = Array.from({ length: Math.min(8, validEntries.length) }, async () => {
    while (cursor < validEntries.length) {
      const entry = validEntries[cursor++]!
      const mat = paletteMaterials[entry.idx]
      const name = entry.state.name
      if (!mat) continue
      if (Array.isArray(mat)) {
        const [sideTex, topTex, bottomTex] = await Promise.all([
          loadBlockTexture(name, input.instancePath, 'side').catch(() => null),
          loadBlockTexture(name, input.instancePath, 'top').catch(() => null),
          loadBlockTexture(name, input.instancePath, 'bottom').catch(() => null),
        ])
        const sideMat = mat[0] as THREE.MeshLambertMaterial
        const topMat = mat[2] as THREE.MeshLambertMaterial
        const bottomMat = mat[3] as THREE.MeshLambertMaterial
        if (sideTex) {
          sideMat.map = sideTex
          sideMat.color = new THREE.Color(0xffffff)
          sideMat.needsUpdate = true
        }
        if (topTex) {
          topMat.map = topTex
          topMat.color = name === 'minecraft:grass_block' ? new THREE.Color(0x79c05a) : new THREE.Color(0xffffff)
          topMat.needsUpdate = true
        }
        if (bottomTex) {
          bottomMat.map = bottomTex
          bottomMat.color = new THREE.Color(0xffffff)
          bottomMat.needsUpdate = true
        }
      } else {
        const tex = await loadBlockTexture(name, input.instancePath).catch(() => null)
        if (tex) {
          const lm = mat as THREE.MeshLambertMaterial
          lm.map = tex
          lm.color = getFoliageTint(name) || new THREE.Color(0xffffff)
          lm.needsUpdate = true
        }
      }
    }
  })
  await Promise.all(workers)

  // Group voxels by palette index into InstancedMesh
  const count = Math.floor(input.voxels.length / 4)
  const byIndex = new Map<number, number[]>()
  for (let i = 0; i < count; i++) {
    const idx = input.voxels[i * 4 + 3]!
    let list = byIndex.get(idx)
    if (!list) { list = []; byIndex.set(idx, list) }
    list.push(i)
  }

  const dummy = new THREE.Object3D()
  const cx = input.size.x / 2
  const cy = input.size.y / 2
  const cz = input.size.z / 2

  const facingToDeg = (facing?: string): number => {
    switch (facing) {
      case 'east': return 90
      case 'south': return 180
      case 'west': return 270
      default: return 0
    }
  }

  // Collect custom model placements from BOTH palette-matched custom block states and explicit customPlacements
  const resolvedPlacements: Array<{
    modelDef: BlueprintCustomModelDefinition
    x: number
    y: number
    z: number
    rotationY: number
    scale: [number, number, number]
  }> = []

  for (const p of customPlacements) {
    const modelDef = customModels[p.modelId]
    if (!modelDef) continue
    const rawScale = p.scale ?? 1
    const scale: [number, number, number] = Array.isArray(rawScale)
      ? [rawScale[0] || 1, rawScale[1] || 1, rawScale[2] || 1]
      : [rawScale || 1, rawScale || 1, rawScale || 1]
    resolvedPlacements.push({
      modelDef,
      x: p.x,
      y: p.y,
      z: p.z,
      rotationY: p.rotationY ?? 0,
      scale,
    })
  }

  for (const [idx, instances] of byIndex) {
    const state = input.palette[idx]
    const bName = state?.name || ''
    const bProps = state?.properties || {}

    // If a custom 3D model is registered for this palette block name, render it as a real 3D model instead of a box
    const paletteCustomModel = customModels[bName]
    if (paletteCustomModel) {
      const rotY = facingToDeg(bProps.facing)
      for (const i of instances) {
        resolvedPlacements.push({
          modelDef: paletteCustomModel,
          x: input.voxels[i * 4]!,
          y: input.voxels[i * 4 + 1]!,
          z: input.voxels[i * 4 + 2]!,
          rotationY: rotY,
          scale: [1, 1, 1],
        })
      }
      continue
    }

    const material = paletteMaterials[idx]
    if (!material) continue

    // Hide collision/lighting carrier blocks (barrier / light) that sit on the same voxel as a rendered custom model
    const isCarrier = bName === 'minecraft:barrier' || bName === 'minecraft:light'
    const filteredInstances = isCarrier && placementCells.size > 0
      ? instances.filter((i) => !placementCells.has(`${input.voxels[i * 4]!},${input.voxels[i * 4 + 1]!},${input.voxels[i * 4 + 2]!}`))
      : instances
    if (filteredInstances.length === 0) continue

    const mesh = new THREE.InstancedMesh(sharedGeometry, material, filteredInstances.length)
    filteredInstances.forEach((i, n) => {
      const vx = input.voxels[i * 4]!
      const vy = input.voxels[i * 4 + 1]!
      const vz = input.voxels[i * 4 + 2]!
      let sx = 1, sy = 1, sz = 1, oy = 0
      if (/rail|carpet|pressure_plate/.test(bName)) {
        sy = 0.0625; oy = -0.46875
      } else if (/_slab/.test(bName) && bProps.type !== 'double') {
        sy = 0.5; oy = bProps.type === 'top' ? 0.25 : -0.25
      } else if (/fence|wall/.test(bName)) {
        sx = 0.35; sz = 0.35
      } else if (/pane|_bars/.test(bName)) {
        sx = 0.2; sz = 0.2
      } else if (/lantern/.test(bName)) {
        sx = 0.45; sy = 0.5625; sz = 0.45
      }
      dummy.position.set(vx - cx + 0.5, vy - cy + 0.5 + oy, vz - cz + 0.5)
      dummy.scale.set(sx, sy, sz)
      dummy.updateMatrix()
      mesh.setMatrixAt(n, dummy.matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    root.add(mesh)
  }

  // Mount every resolved custom 3D model into the blueprint scene at 1/16 voxel scale (16 MC units = 1 block).
  // Cache decoded base scenes per BlueprintCustomModelDefinition and clone for repeated instances.
  const builtTemplates = new Map<BlueprintCustomModelDefinition, BuiltMcModelScene>()
  for (const placement of resolvedPlacements) {
    let template = builtTemplates.get(placement.modelDef)
    if (!template) {
      template = await buildMcModelGroup(placement.modelDef.model as any, placement.modelDef.textures ?? {})
      builtTemplates.set(placement.modelDef, template)
      builtCustomScenes.push(template)
    }
    const instanceGroup = template.root.clone(true)
    const sx = placement.scale[0] / 16
    const sy = placement.scale[1] / 16
    const sz = placement.scale[2] / 16
    // Minecraft model coordinates are [-8..8] (16 units = 1 block), so scale by 1/16 * placement.scale.
    // Anchor bottom at the voxel floor (`y`) so scaled models (e.g. 1.5x statue/lantern) rest flush on
    // the block below instead of sinking half the extra height into the floor!
    instanceGroup.scale.set(sx, sy, sz)
    // Clockwise Y rotation around the block center (matches Minecraft yaw / facing)
    instanceGroup.rotation.y = -(placement.rotationY * Math.PI) / 180
    instanceGroup.position.set(
      placement.x - cx + 0.5,
      placement.y - cy + (placement.scale[1] * 0.5),
      placement.z - cz + 0.5,
    )
    root.add(instanceGroup)
  }

  return {
    root,
    dispose: () => {
      sharedGeometry.dispose()
      for (const m of ownedMaterials) m.dispose()
      for (const s of builtCustomScenes) s.dispose()
    },
  }
}

interface BlueprintCameraSpec {
  label: string
  position: [number, number, number]
  orthographic?: boolean
}

function getBlueprintCameras(mode: 'sheet' | 'single', view: string | undefined, dist: number): BlueprintCameraSpec[] {
  const iso = dist * 0.65
  if (mode === 'sheet') {
    return [
      { label: 'ISO Front-Right (+X,+Y,+Z)', position: [iso, iso * 0.78, iso] },
      { label: 'ISO Back-Left (-X,+Y,-Z)', position: [-iso, iso * 0.78, -iso] },
      { label: 'Front (-Z)', position: [0, dist * 0.12, -dist], orthographic: true },
      { label: 'Top (+Y)', position: [0, dist, 0.01], orthographic: true },
    ]
  }
  const map: Record<string, BlueprintCameraSpec> = {
    iso_se: { label: 'ISO SE', position: [iso, iso * 0.78, iso] },
    iso_nw: { label: 'ISO NW', position: [-iso, iso * 0.78, -iso] },
    iso_ne: { label: 'ISO NE', position: [iso, iso * 0.78, -iso] },
    iso_sw: { label: 'ISO SW', position: [-iso, iso * 0.78, iso] },
    front: { label: 'Front (-Z)', position: [0, 0, -dist], orthographic: true },
    back: { label: 'Back (+Z)', position: [0, 0, dist], orthographic: true },
    right: { label: 'Right (+X)', position: [dist, 0, 0], orthographic: true },
    left: { label: 'Left (-X)', position: [-dist, 0, 0], orthographic: true },
    top: { label: 'Top (+Y)', position: [0, dist, 0.01], orthographic: true },
  }
  return [map[view ?? 'iso_se'] ?? map.iso_se!]
}

/**
 * Offscreen WebGL renderer for Minecraft voxel blueprints (2x2 inspection sheet or single angle).
 */
export async function renderBlueprintPreviewPng(
  payload: AgentUiRenderPreviewBlueprintPayload,
): Promise<AgentUiRenderPreviewResult> {
  const mode = payload.mode ?? 'sheet'
  const totalSize = Math.min(1024, Math.max(128, payload.sizePx ?? 512))
  const isGrid2x2 = mode === 'sheet'
  const cellSize = isGrid2x2 ? Math.floor(totalSize / 2) : totalSize

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
  })
  renderer.setSize(cellSize, cellSize, false)
  renderer.setPixelRatio(1)
  ;(renderer as any).outputColorSpace = (THREE as any).SRGBColorSpace
  renderer.setClearColor(0x1b1f2a, 1)

  const scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight(0xd8ecff, 0x4a453f, 0.75))
  const sun = new THREE.DirectionalLight(0xffffff, 0.85)
  sun.position.set(1.2, 2.0, 1.0)
  scene.add(sun)
  const fill = new THREE.DirectionalLight(0x88b0d8, 0.45)
  fill.position.set(-1.0, 0.8, -1.2)
  scene.add(fill)
  scene.add(new THREE.AmbientLight(0xffffff, 0.25))

  const built = await buildBlueprintGroup(payload)
  scene.add(built.root)

  const maxDim = Math.max(4, payload.size.x, payload.size.y, payload.size.z)
  const dist = maxDim * 1.9
  const specs = getBlueprintCameras(mode, payload.view, dist)

  const outCanvas = document.createElement('canvas')
  outCanvas.width = isGrid2x2 ? cellSize * 2 : cellSize
  outCanvas.height = isGrid2x2 ? cellSize * 2 : cellSize
  const ctx = outCanvas.getContext('2d')!
  ctx.fillStyle = '#1b1f2a'
  ctx.fillRect(0, 0, outCanvas.width, outCanvas.height)

  const perspCam = new THREE.PerspectiveCamera(45, 1, 0.1, Math.max(1000, dist * 6))
  const halfOrtho = maxDim * 0.72
  const orthoCam = new THREE.OrthographicCamera(-halfOrtho, halfOrtho, halfOrtho, -halfOrtho, 0.1, Math.max(1000, dist * 6))

  try {
    specs.forEach((spec, idx) => {
      const cam = spec.orthographic ? orthoCam : perspCam
      cam.position.set(spec.position[0], spec.position[1], spec.position[2])
      cam.lookAt(0, 0, 0)
      cam.updateProjectionMatrix()
      renderer.render(scene, cam)

      const col = isGrid2x2 ? idx % 2 : 0
      const row = isGrid2x2 ? Math.floor(idx / 2) : 0
      const ox = col * cellSize
      const oy = row * cellSize
      ctx.drawImage(renderer.domElement, ox, oy, cellSize, cellSize)

      ctx.fillStyle = 'rgba(12, 15, 22, 0.72)'
      ctx.fillRect(ox + 6, oy + 6, Math.min(cellSize - 12, spec.label.length * 7 + 14), 20)
      ctx.fillStyle = '#e6edf8'
      ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace'
      ctx.fillText(spec.label, ox + 12, oy + 20)
    })

    if (isGrid2x2) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(cellSize + 0.5, 0)
      ctx.lineTo(cellSize + 0.5, outCanvas.height)
      ctx.moveTo(0, cellSize + 0.5)
      ctx.lineTo(outCanvas.width, cellSize + 0.5)
      ctx.stroke()
    }

    const dataUrl = outCanvas.toDataURL('image/png')
    return {
      mimeType: 'image/png',
      data: dataUrl.replace(/^data:image\/png;base64,/, ''),
      width: outCanvas.width,
      height: outCanvas.height,
      views: specs.map(s => s.label),
    }
  } finally {
    built.dispose()
    renderer.dispose()
  }
}
