import * as THREE from 'three'
import type { AgentUiRenderPreviewResult, AgentUiRenderPreviewSkinPayload } from '@xmcl/runtime-api'

interface SkinPartBoxSpec {
  u: number
  v: number
  w: number
  h: number
  d: number
  /** Center position in Minecraft player model pixel units (origin at feet y=0, facing +Z) */
  pos: [number, number, number]
  /** Inflation in model pixel units (0 for inner base, 0.5 for hat, 0.25 for body/limbs overlay) */
  inflate: number
}

function loadSkinImage(url: string): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const tex = new THREE.Texture(img)
      tex.magFilter = THREE.NearestFilter
      tex.minFilter = THREE.NearestFilter
      ;(tex as any).colorSpace = (THREE as any).SRGBColorSpace
      tex.generateMipmaps = false
      tex.needsUpdate = true
      resolve(tex)
    }
    img.onerror = () => reject(new Error('Failed to decode player skin PNG'))
    img.src = url
  })
}

/**
 * Apply Minecraft 64×64 skin UV mapping for a box `(u, v, w, h, d)` onto a Three.js `BoxGeometry`.
 *
 * Three.js `BoxGeometry` face indices:
 *   0: +X (character's left side when facing +Z)
 *   1: -X (character's right side when facing +Z)
 *   2: +Y (top)
 *   3: -Y (bottom)
 *   4: +Z (front)
 *   5: -Z (back)
 */
function applySkinBoxUvs(geo: THREE.BoxGeometry, u: number, v: number, w: number, h: number, d: number): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute
  const W = 64
  const H = 64

  const setFace = (faceIdx: number, px: number, py: number, pw: number, ph: number, flipX = false, flipY = false) => {
    const u0 = px / W
    const u1 = (px + pw) / W
    const v0 = 1 - py / H
    const v1 = 1 - (py + ph) / H
    const left = flipX ? u1 : u0
    const right = flipX ? u0 : u1
    const top = flipY ? v1 : v0
    const bottom = flipY ? v0 : v1
    // Three.js BoxGeometry vertex order per face: TL, TR, BL, BR
    const base = faceIdx * 4
    uv.setXY(base + 0, left, top)
    uv.setXY(base + 1, right, top)
    uv.setXY(base + 2, left, bottom)
    uv.setXY(base + 3, right, bottom)
  }

  // +X (character's left): (u + d + w, v + d, d, h)
  setFace(0, u + d + w, v + d, d, h)
  // -X (character's right): (u, v + d, d, h)
  setFace(1, u, v + d, d, h)
  // +Y (top): (u + d, v, w, d)
  setFace(2, u + d, v, w, d)
  // -Y (bottom): (u + d + w, v, w, d) — flipped vertically to match MC bottom face orientation
  setFace(3, u + d + w, v, w, d, false, true)
  // +Z (front): (u + d, v + d, w, h)
  setFace(4, u + d, v + d, w, h)
  // -Z (back): (u + d + w + d, v + d, w, h)
  setFace(5, u + d + w + d, v + d, w, h)

  uv.needsUpdate = true
}

export interface BuiltPlayerSkinScene {
  root: THREE.Group
  dispose: () => void
}

/**
 * Build a pure Three.js Minecraft player character mesh (Classic 4px arms or Slim 3px arms)
 * with both base inner skin and outer 2nd-layer overlays (hat, jacket, sleeves, pants).
 * Centered around origin `(0, 0, 0)` (height = 32 units, y in `[-16..16]`).
 */
export async function buildPlayerSkinGroup(options: {
  skinUrl: string
  slim: boolean
  showOverlay?: boolean
}): Promise<BuiltPlayerSkinScene> {
  const tex = await loadSkinImage(options.skinUrl)
  const armW = options.slim ? 3 : 4
  const armCenterX = 4 + armW / 2 // 6.0 for classic, 5.5 for slim

  const baseSpecs: SkinPartBoxSpec[] = [
    // Head: 8x8x8, y=24..32 -> center 28
    { u: 0, v: 0, w: 8, h: 8, d: 8, pos: [0, 28, 0], inflate: 0 },
    // Body: 8x12x4, y=12..24 -> center 18
    { u: 16, v: 16, w: 8, h: 12, d: 4, pos: [0, 18, 0], inflate: 0 },
    // Right arm (-X when facing +Z): armWx12x4, y=12..24 -> center 18
    { u: 40, v: 16, w: armW, h: 12, d: 4, pos: [-armCenterX, 18, 0], inflate: 0 },
    // Left arm (+X when facing +Z): armWx12x4, y=12..24 -> center 18
    { u: 32, v: 48, w: armW, h: 12, d: 4, pos: [armCenterX, 18, 0], inflate: 0 },
    // Right leg (-X): 4x12x4, y=0..12 -> center 6
    { u: 0, v: 16, w: 4, h: 12, d: 4, pos: [-2, 6, 0], inflate: 0 },
    // Left leg (+X): 4x12x4, y=0..12 -> center 6
    { u: 16, v: 48, w: 4, h: 12, d: 4, pos: [2, 6, 0], inflate: 0 },
  ]

  const overlaySpecs: SkinPartBoxSpec[] = [
    { u: 32, v: 0, w: 8, h: 8, d: 8, pos: [0, 28, 0], inflate: 0.5 },
    { u: 16, v: 32, w: 8, h: 12, d: 4, pos: [0, 18, 0], inflate: 0.25 },
    { u: 40, v: 32, w: armW, h: 12, d: 4, pos: [-armCenterX, 18, 0], inflate: 0.25 },
    { u: 48, v: 48, w: armW, h: 12, d: 4, pos: [armCenterX, 18, 0], inflate: 0.25 },
    { u: 0, v: 32, w: 4, h: 12, d: 4, pos: [-2, 6, 0], inflate: 0.25 },
    { u: 0, v: 48, w: 4, h: 12, d: 4, pos: [2, 6, 0], inflate: 0.25 },
  ]

  const geometries: THREE.BufferGeometry[] = []
  const baseMat = new THREE.MeshLambertMaterial({
    map: tex,
    transparent: false,
    alphaTest: 0.1,
    side: THREE.FrontSide,
  })
  const overlayMat = new THREE.MeshLambertMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.1,
    side: THREE.DoubleSide,
    depthWrite: true,
  })

  const root = new THREE.Group()
  const character = new THREE.Group()
  character.position.set(0, -16, 0) // Center 32-unit tall character at origin
  root.add(character)

  const addParts = (specs: SkinPartBoxSpec[], mat: THREE.Material) => {
    for (const spec of specs) {
      const geo = new THREE.BoxGeometry(
        spec.w + spec.inflate * 2,
        spec.h + spec.inflate * 2,
        spec.d + spec.inflate * 2,
      )
      applySkinBoxUvs(geo, spec.u, spec.v, spec.w, spec.h, spec.d)
      geometries.push(geo)
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(spec.pos[0], spec.pos[1], spec.pos[2])
      character.add(mesh)
    }
  }

  addParts(baseSpecs, baseMat)
  if (options.showOverlay !== false) {
    addParts(overlaySpecs, overlayMat)
  }

  return {
    root,
    dispose: () => {
      for (const g of geometries) g.dispose()
      baseMat.dispose()
      overlayMat.dispose()
      tex.dispose()
    },
  }
}

interface SkinCameraSpec {
  label: string
  position: [number, number, number]
  orthographic?: boolean
}

function getSkinCameras(mode: 'sheet' | 'single', view: string | undefined, dist: number): SkinCameraSpec[] {
  const iso = dist * 0.65
  if (mode === 'sheet') {
    return [
      { label: 'ISO Front-Right', position: [iso, dist * 0.26, iso] },
      { label: 'ISO Back-Left', position: [-iso, dist * 0.26, -iso] },
      { label: 'Front', position: [0, 0, dist], orthographic: true },
      { label: 'Back', position: [0, 0, -dist], orthographic: true },
    ]
  }
  const presets: Record<string, SkinCameraSpec> = {
    iso_front: { label: 'ISO Front', position: [iso, dist * 0.26, iso] },
    iso_back: { label: 'ISO Back', position: [-iso, dist * 0.26, -iso] },
    front: { label: 'Front', position: [0, 0, dist], orthographic: true },
    back: { label: 'Back', position: [0, 0, -dist], orthographic: true },
    left: { label: 'Left', position: [dist, 0, 0], orthographic: true },
    right: { label: 'Right', position: [-dist, 0, 0], orthographic: true },
  }
  return [presets[view ?? 'iso_front'] ?? presets.iso_front!]
}

/**
 * Offscreen WebGL renderer for Minecraft player skins (Classic or Slim, base + overlay layers)
 * producing a crisp 2×2 multi-angle sheet or single view PNG.
 */
export async function renderSkinPreviewPng(
  payload: AgentUiRenderPreviewSkinPayload,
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
  scene.add(new THREE.HemisphereLight(0xeef6ff, 0x3b3f4a, 0.78))
  scene.add(new THREE.AmbientLight(0xffffff, 0.35))
  const key = new THREE.DirectionalLight(0xffffff, 0.85)
  key.position.set(16, 24, 24)
  scene.add(key)
  const fill = new THREE.DirectionalLight(0xb8d0ff, 0.45)
  fill.position.set(-18, 6, -20)
  scene.add(fill)

  // Subtle floor grid under feet (y = -16)
  const grid = new THREE.GridHelper(24, 12, 0x4b5568, 0x2b3140)
  grid.position.set(0, -16.02, 0)
  scene.add(grid)

  const built = await buildPlayerSkinGroup({
    skinUrl: payload.skinUrl,
    slim: payload.slim,
    showOverlay: payload.showOverlay,
  })
  scene.add(built.root)

  const dist = 50
  const specs = getSkinCameras(mode, payload.view, dist)

  const outCanvas = document.createElement('canvas')
  outCanvas.width = isGrid2x2 ? cellSize * 2 : cellSize
  outCanvas.height = isGrid2x2 ? cellSize * 2 : cellSize
  const ctx = outCanvas.getContext('2d')!
  ctx.fillStyle = '#1b1f2a'
  ctx.fillRect(0, 0, outCanvas.width, outCanvas.height)

  const perspCam = new THREE.PerspectiveCamera(42, 1, 0.1, 300)
  const halfOrtho = 19.5
  const orthoCam = new THREE.OrthographicCamera(-halfOrtho, halfOrtho, halfOrtho, -halfOrtho, 0.1, 300)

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
