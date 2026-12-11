import * as THREE from 'three'
import type { AgentUiRenderPreviewModelPayload, AgentUiRenderPreviewResult } from '@xmcl/runtime-api'

interface McFaceJson {
  uv?: [number, number, number, number]
  texture: string
  rotation?: 0 | 90 | 180 | 270
}

interface McElementJson {
  from: [number, number, number]
  to: [number, number, number]
  rotation?: {
    origin: [number, number, number]
    axis: 'x' | 'y' | 'z'
    angle: number
    rescale?: boolean
  }
  shade?: boolean
  faces?: Partial<Record<'down' | 'up' | 'north' | 'south' | 'west' | 'east', McFaceJson>>
}

interface McTransformJson {
  rotation?: [number, number, number]
  translation?: [number, number, number]
  scale?: [number, number, number]
}

interface McModelJson {
  textures?: Record<string, string>
  elements?: McElementJson[]
  display?: Record<string, McTransformJson>
}

// BoxGeometry material index order in Three.js:
// 0: +X (east), 1: -X (west), 2: +Y (up), 3: -Y (down), 4: +Z (south), 5: -Z (north)
const THREE_FACE_ORDER: Array<'east' | 'west' | 'up' | 'down' | 'south' | 'north'> = [
  'east',
  'west',
  'up',
  'down',
  'south',
  'north',
]

function resolveTextureRef(model: McModelJson, ref: string): string | undefined {
  let cur = ref
  const seen = new Set<string>()
  while (cur.startsWith('#')) {
    const key = cur.slice(1)
    if (seen.has(key)) return undefined
    seen.add(key)
    const next = model.textures?.[key]
    if (!next) return undefined
    cur = next
  }
  return cur
}

function defaultFaceUv(el: McElementJson, face: 'east' | 'west' | 'up' | 'down' | 'south' | 'north'): [number, number, number, number] {
  const [x1, y1, z1] = el.from
  const [x2, y2, z2] = el.to
  switch (face) {
    case 'north': return [16 - x2, 16 - y2, 16 - x1, 16 - y1]
    case 'south': return [x1, 16 - y2, x2, 16 - y1]
    case 'west': return [z1, 16 - y2, z2, 16 - y1]
    case 'east': return [16 - z2, 16 - y2, 16 - z1, 16 - y1]
    case 'up': return [x1, z1, x2, z2]
    case 'down': return [x1, 16 - z2, x2, 16 - z1]
  }
}

function loadTextureFromDataUrl(url: string): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const tex = new THREE.Texture(img)
      tex.magFilter = THREE.NearestFilter
      tex.minFilter = THREE.NearestFilter
      ;(tex as any).colorSpace = (THREE as any).SRGBColorSpace
      tex.generateMipmaps = false
      tex.needsUpdate = true
      resolve(tex)
    }
    img.onerror = () => reject(new Error('Failed to decode preview texture image'))
    img.src = url
  })
}

function createMissingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 16
  canvas.height = 16
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, 16, 16)
  ctx.fillStyle = '#f800f8'
  ctx.fillRect(0, 0, 8, 8)
  ctx.fillRect(8, 8, 8, 8)
  const tex = new THREE.CanvasTexture(canvas)
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.NearestFilter
  ;(tex as any).colorSpace = (THREE as any).SRGBColorSpace
  return tex
}

/**
 * Apply Minecraft `[u1, v1, u2, v2]` (top-left origin, 0..16 space) and optional rotation
 * to a specific face (4 vertices) of a Three.js `BoxGeometry`.
 */
function applyBoxFaceUv(
  geo: THREE.BoxGeometry,
  faceIndex: number,
  uv: [number, number, number, number],
  rotation: 0 | 90 | 180 | 270 = 0,
): void {
  const uvAttr = geo.attributes.uv as THREE.BufferAttribute
  // Three.js BoxGeometry vertex order per face:
  // 0: top-left, 1: top-right, 2: bottom-left, 3: bottom-right
  const u1 = uv[0] / 16
  const v1 = 1 - uv[1] / 16
  const u2 = uv[2] / 16
  const v2 = 1 - uv[3] / 16

  let corners: Array<[number, number]> = [
    [u1, v1], // TL
    [u2, v1], // TR
    [u1, v2], // BL
    [u2, v2], // BR
  ]

  // Rotate clockwise in UV space in 90-degree increments
  const steps = ((rotation / 90) % 4 + 4) % 4
  for (let s = 0; s < steps; s++) {
    // [TL, TR, BL, BR] -> [BL, TL, BR, TR]
    corners = [corners[2]!, corners[0]!, corners[3]!, corners[1]!]
  }

  const base = faceIndex * 4
  for (let i = 0; i < 4; i++) {
    uvAttr.setXY(base + i, corners[i]![0], corners[i]![1])
  }
  uvAttr.needsUpdate = true
}

export interface BuiltMcModelScene {
  root: THREE.Group
  dispose: () => void
}

/**
 * Build a Three.js `Group` directly from native Minecraft Java model JSON + texture data URLs.
 * Model coordinates are centered around `[8, 8, 8]` so the unit block occupies `[-8..8]` in each axis.
 */
export async function buildMcModelGroup(
  model: McModelJson,
  textures: Record<string, string>,
): Promise<BuiltMcModelScene> {
  const loadedTextures = new Map<string, THREE.Texture>()
  const missingTex = createMissingTexture()

  for (const [key, dataUrl] of Object.entries(textures)) {
    if (!dataUrl) continue
    try {
      const tex = await loadTextureFromDataUrl(dataUrl)
      loadedTextures.set(key, tex)
    } catch {
      // Fall back to missing texture
    }
  }

  const materialsToDispose: THREE.Material[] = []
  const geometriesToDispose: THREE.BufferGeometry[] = []
  const invisibleMat = new THREE.MeshBasicMaterial({ visible: false })
  materialsToDispose.push(invisibleMat)

  const root = new THREE.Group()
  const modelGroup = new THREE.Group()
  // Center the 16x16x16 Minecraft block around origin (0, 0, 0)
  modelGroup.position.set(-8, -8, -8)
  root.add(modelGroup)

  for (const el of model.elements ?? []) {
    const sx = Math.max(0.001, Math.abs(el.to[0] - el.from[0]))
    const sy = Math.max(0.001, Math.abs(el.to[1] - el.from[1]))
    const sz = Math.max(0.001, Math.abs(el.to[2] - el.from[2]))
    const cx = (el.from[0] + el.to[0]) / 2
    const cy = (el.from[1] + el.to[1]) / 2
    const cz = (el.from[2] + el.to[2]) / 2

    const geo = new THREE.BoxGeometry(sx, sy, sz)
    geometriesToDispose.push(geo)

    const faceMaterials: THREE.Material[] = []
    for (let f = 0; f < 6; f++) {
      const dir = THREE_FACE_ORDER[f]!
      const faceDef = el.faces?.[dir]
      if (!faceDef) {
        faceMaterials.push(invisibleMat)
        continue
      }
      const uv = faceDef.uv ?? defaultFaceUv(el, dir)
      applyBoxFaceUv(geo, f, uv, faceDef.rotation ?? 0)

      const resolvedRef = resolveTextureRef(model, faceDef.texture)
      const tex = (resolvedRef ? loadedTextures.get(resolvedRef) : undefined)
        ?? loadedTextures.get(faceDef.texture)
        ?? missingTex

      const mat = el.shade === false
        ? new THREE.MeshBasicMaterial({
            map: tex,
            transparent: true,
            alphaTest: 0.05,
            side: THREE.DoubleSide,
          })
        : new THREE.MeshLambertMaterial({
            map: tex,
            transparent: true,
            alphaTest: 0.05,
            side: THREE.DoubleSide,
          })
      materialsToDispose.push(mat)
      faceMaterials.push(mat)
    }

    const mesh = new THREE.Mesh(geo, faceMaterials)
    if (el.rotation && el.rotation.angle !== 0) {
      const pivot = new THREE.Group()
      const [ox, oy, oz] = el.rotation.origin
      pivot.position.set(ox, oy, oz)
      mesh.position.set(cx - ox, cy - oy, cz - oz)

      const rad = (el.rotation.angle * Math.PI) / 180
      if (el.rotation.axis === 'x') pivot.rotation.x = rad
      else if (el.rotation.axis === 'y') pivot.rotation.y = rad
      else if (el.rotation.axis === 'z') pivot.rotation.z = rad

      if (el.rotation.rescale) {
        const factor = 1 / Math.cos(Math.abs(rad))
        if (el.rotation.axis === 'x') pivot.scale.set(1, factor, factor)
        else if (el.rotation.axis === 'y') pivot.scale.set(factor, 1, factor)
        else if (el.rotation.axis === 'z') pivot.scale.set(factor, factor, 1)
      }
      pivot.add(mesh)
      modelGroup.add(pivot)
    } else {
      mesh.position.set(cx, cy, cz)
      modelGroup.add(mesh)
    }
  }

  return {
    root,
    dispose: () => {
      for (const geo of geometriesToDispose) geo.dispose()
      for (const mat of materialsToDispose) mat.dispose()
      for (const tex of loadedTextures.values()) tex.dispose()
      missingTex.dispose()
    },
  }
}

export function applyMcDisplayTransform(group: THREE.Object3D, model: McModelJson, slot?: string): void {
  group.rotation.set(0, 0, 0)
  group.position.set(0, 0, 0)
  group.scale.set(1, 1, 1)
  if (!slot || slot === 'block') return
  const t = model.display?.[slot]
  if (!t) return
  if (t.rotation) {
    group.rotation.order = 'YXZ'
    group.rotation.set(
      (t.rotation[0] * Math.PI) / 180,
      (t.rotation[1] * Math.PI) / 180,
      (t.rotation[2] * Math.PI) / 180,
    )
  }
  if (t.translation) {
    group.position.set(t.translation[0], t.translation[1], t.translation[2])
  }
  if (t.scale) {
    group.scale.set(
      t.scale[0] || 0.001,
      t.scale[1] || 0.001,
      t.scale[2] || 0.001,
    )
  }
}

function createReferenceGrid(): THREE.Group {
  const group = new THREE.Group()
  // Base 16x16 floor grid at y = -8 (Minecraft y = 0)
  const grid = new THREE.GridHelper(16, 16, 0x5c6880, 0x363d4d)
  grid.position.set(0, -8.01, 0)
  group.add(grid)

  // Subtle 16x16x16 unit block wireframe outline
  const boxGeo = new THREE.BoxGeometry(16, 16, 16)
  const edges = new THREE.EdgesGeometry(boxGeo)
  const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x4b5568, transparent: true, opacity: 0.45 }))
  group.add(line)
  boxGeo.dispose()

  return group
}

interface CameraSpec {
  label: string
  position: [number, number, number]
  displaySlot?: string
  orthographic?: boolean
}

function getCameraSpecs(mode: 'sheet' | 'display' | 'single', view?: string, dist = 28): CameraSpec[] {
  const d = dist
  const iso = dist * 0.65
  if (mode === 'display') {
    return [
      { label: 'GUI', position: [0, 0, d], displaySlot: 'gui', orthographic: true },
      { label: '3rd Person Hand', position: [iso, iso * 0.5, iso], displaySlot: 'thirdperson_righthand' },
      { label: '1st Person Hand', position: [0, 0, d], displaySlot: 'firstperson_righthand' },
      { label: 'Ground', position: [iso, iso * 0.6, iso], displaySlot: 'ground' },
    ]
  }
  if (mode === 'sheet') {
    return [
      { label: 'ISO Front-Right (+X,+Y,+Z)', position: [iso, iso * 0.78, iso] },
      { label: 'ISO Back-Left (-X,+Y,-Z)', position: [-iso, iso * 0.78, -iso] },
      { label: 'Front (North -Z)', position: [0, 0, -d], orthographic: true },
      { label: 'Side (East +X)', position: [d, 0, 0], orthographic: true },
    ]
  }
  const presets: Record<string, CameraSpec> = {
    iso_ne: { label: 'ISO NE', position: [iso, iso * 0.78, -iso] },
    iso_se: { label: 'ISO SE', position: [iso, iso * 0.78, iso] },
    iso_sw: { label: 'ISO SW', position: [-iso, iso * 0.78, iso] },
    iso_nw: { label: 'ISO NW', position: [-iso, iso * 0.78, -iso] },
    front: { label: 'Front (-Z)', position: [0, 0, -d], orthographic: true },
    back: { label: 'Back (+Z)', position: [0, 0, d], orthographic: true },
    right: { label: 'Right (+X)', position: [d, 0, 0], orthographic: true },
    left: { label: 'Left (-X)', position: [-d, 0, 0], orthographic: true },
    top: { label: 'Top (+Y)', position: [0, d, 0.01], orthographic: true },
    bottom: { label: 'Bottom (-Y)', position: [0, -d, 0.01], orthographic: true },
    gui: { label: 'GUI', position: [0, 0, d], displaySlot: 'gui', orthographic: true },
  }
  return [presets[view ?? 'iso_se'] ?? presets.iso_se!]
}

/**
 * Offscreen WebGL renderer that renders native Minecraft Java model JSON into a single PNG
 * (either a 2x2 multi-angle sheet, a 2x2 Minecraft display preview sheet, or a single angle).
 */
export async function renderMcModelPreviewPng(
  payload: AgentUiRenderPreviewModelPayload,
): Promise<AgentUiRenderPreviewResult> {
  const mode = payload.mode ?? 'sheet'
  const totalSize = Math.min(1024, Math.max(128, payload.size ?? 512))
  const isGrid2x2 = mode === 'sheet' || mode === 'display'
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
  scene.add(new THREE.AmbientLight(0xffffff, 0.72))
  const keyLight = new THREE.DirectionalLight(0xffffff, 0.85)
  keyLight.position.set(18, 28, 22)
  scene.add(keyLight)
  const fillLight = new THREE.DirectionalLight(0xb8d0ff, 0.4)
  fillLight.position.set(-20, -8, -18)
  scene.add(fillLight)

  const modelJson = payload.model as unknown as McModelJson
  const built = await buildMcModelGroup(modelJson, payload.textures ?? {})
  scene.add(built.root)

  // Compute model bounding sphere to frame nicely even for oversized items (e.g. swords up to y=24)
  const bounds = new THREE.Box3().setFromObject(built.root)
  const center = new THREE.Vector3()
  const boxSize = new THREE.Vector3()
  if (!bounds.isEmpty()) {
    bounds.getCenter(center)
    bounds.getSize(boxSize)
  }
  const maxDim = Math.max(16, boxSize.x, boxSize.y, boxSize.z)
  const dist = maxDim * 1.85

  const gridObj = payload.showGrid !== false && mode !== 'display' ? createReferenceGrid() : undefined
  if (gridObj) scene.add(gridObj)

  const specs = getCameraSpecs(mode, payload.view, dist)

  const outCanvas = document.createElement('canvas')
  outCanvas.width = isGrid2x2 ? cellSize * 2 : cellSize
  outCanvas.height = isGrid2x2 ? cellSize * 2 : cellSize
  const ctx = outCanvas.getContext('2d')!
  ctx.fillStyle = '#1b1f2a'
  ctx.fillRect(0, 0, outCanvas.width, outCanvas.height)

  const perspCam = new THREE.PerspectiveCamera(42, 1, 0.1, 500)
  const halfOrtho = maxDim * 0.78
  const orthoCam = new THREE.OrthographicCamera(-halfOrtho, halfOrtho, halfOrtho, -halfOrtho, 0.1, 500)

  try {
    specs.forEach((spec, idx) => {
      applyMcDisplayTransform(built.root, modelJson, spec.displaySlot)
      const lookTarget = spec.displaySlot ? new THREE.Vector3(0, 0, 0) : center
      const cam = spec.orthographic ? orthoCam : perspCam
      cam.position.set(
        lookTarget.x + spec.position[0],
        lookTarget.y + spec.position[1],
        lookTarget.z + spec.position[2],
      )
      cam.lookAt(lookTarget)
      cam.updateProjectionMatrix()

      renderer.render(scene, cam)

      const col = isGrid2x2 ? idx % 2 : 0
      const row = isGrid2x2 ? Math.floor(idx / 2) : 0
      const ox = col * cellSize
      const oy = row * cellSize
      ctx.drawImage(renderer.domElement, ox, oy, cellSize, cellSize)

      // Draw crisp label pill & divider border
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
    const base64 = dataUrl.replace(/^data:image\/png;base64,/, '')
    return {
      mimeType: 'image/png',
      data: base64,
      width: outCanvas.width,
      height: outCanvas.height,
      views: specs.map(s => s.label),
    }
  } finally {
    built.dispose()
    renderer.dispose()
  }
}
