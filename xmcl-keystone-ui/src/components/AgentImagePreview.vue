<template>
  <div class="agent-image-preview">
    <div class="agent-image-preview__header">
      <div class="agent-image-preview__meta">
        <v-icon size="16" class="flex-shrink-0">view_in_ar</v-icon>
        <span class="agent-image-preview__title">{{ presentation.title }}</span>
        <span v-if="presentation.subtitle" class="agent-image-preview__subtitle">{{ presentation.subtitle }}</span>
      </div>
      <v-btn
        v-if="has3dPreview"
        size="x-small"
        variant="tonal"
        color="primary"
        prepend-icon="3d_rotation"
        @click="open3dPreview"
      >
        3D
      </v-btn>
    </div>

    <div class="agent-image-preview__grid">
      <button
        v-for="(img, idx) in presentation.images"
        :key="idx"
        type="button"
        class="agent-image-preview__thumb"
        @click="lightboxSrc = img.src"
      >
        <img
          :src="img.src"
          :alt="img.label"
          class="agent-image-preview__img"
        />
      </button>
    </div>

    <!-- Lightbox for full-size image inspection -->
    <v-dialog
      :model-value="!!lightboxSrc"
      max-width="760"
      @update:model-value="v => { if (!v) lightboxSrc = '' }"
    >
      <v-card>
        <v-card-title class="d-flex align-center justify-space-between text-subtitle-1">
          <span>{{ presentation.title }}</span>
          <v-btn icon="close" size="small" variant="text" @click="lightboxSrc = ''" />
        </v-card-title>
        <v-card-text class="d-flex justify-center pa-3">
          <img v-if="lightboxSrc" :src="lightboxSrc" class="agent-image-preview__full" />
        </v-card-text>
      </v-card>
    </v-dialog>

    <!-- Lightweight interactive 3D Preview Modal (preview-only: orbit/zoom/display slot, zero editor controls) -->
    <v-dialog
      v-model="show3d"
      max-width="680"
    >
      <v-card>
        <v-card-title class="d-flex align-center justify-space-between text-subtitle-1">
          <div class="d-flex align-center gap-2">
            <v-icon size="18">view_in_ar</v-icon>
            <span>{{ presentation.title }}</span>
          </div>
          <div class="d-flex align-center gap-1">
            <v-btn-toggle
              v-if="presentation.modelPreview"
              v-model="activeDisplay"
              density="compact"
              mandatory
              variant="outlined"
              divided
            >
              <v-btn value="block" size="x-small">{{ t('agent.preview3dBlock') }}</v-btn>
              <v-btn value="gui" size="x-small">{{ t('agent.preview3dGui') }}</v-btn>
              <v-btn value="thirdperson_righthand" size="x-small">{{ t('agent.preview3dThirdPerson') }}</v-btn>
              <v-btn value="firstperson_righthand" size="x-small">{{ t('agent.preview3dFirstPerson') }}</v-btn>
            </v-btn-toggle>
            <v-btn icon="close" size="small" variant="text" @click="show3d = false" />
          </div>
        </v-card-title>
        <v-card-text class="pa-0">
          <div
            ref="viewportRef"
            class="agent-3d-viewport"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
            @wheel.prevent="onWheel"
          />
        </v-card-text>
      </v-card>
    </v-dialog>
  </div>
</template>

<script lang="ts" setup>
import type { AgentImagePreviewPresentation } from '@xmcl/runtime-api'
import * as THREE from 'three'
import { buildBlueprintGroup, type BuiltBlueprintScene } from '@/util/blueprintOffscreenRenderer'
import { applyMcDisplayTransform, buildMcModelGroup, type BuiltMcModelScene } from '@/util/mcModelRenderer'
import { buildPlayerSkinGroup, type BuiltPlayerSkinScene } from '@/util/skinOffscreenRenderer'

const props = defineProps<{
  presentation: AgentImagePreviewPresentation
}>()

const { t } = useI18n()

const has3dPreview = computed(() => Boolean(props.presentation.modelPreview || props.presentation.blueprintPreview || props.presentation.skinPreview))
const lightboxSrc = ref('')
const show3d = ref(false)
const activeDisplay = ref('block')
const viewportRef = ref<HTMLElement | null>(null)

let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let camera: THREE.PerspectiveCamera | null = null
let builtScene: BuiltMcModelScene | BuiltBlueprintScene | BuiltPlayerSkinScene | null = null
let rafId = 0

let yaw = Math.PI / 4
let pitch = 0.45
let distance = 30
let dragging = false
let lastX = 0
let lastY = 0
const target = new THREE.Vector3(0, 0, 0)

function open3dPreview() {
  activeDisplay.value = props.presentation.modelPreview?.display || 'block'
  show3d.value = true
}

function updateCamera() {
  if (!camera) return
  const cosP = Math.cos(pitch)
  camera.position.set(
    target.x + distance * cosP * Math.sin(yaw),
    target.y + distance * Math.sin(pitch),
    target.z + distance * cosP * Math.cos(yaw),
  )
  camera.lookAt(target)
}

function teardown3d() {
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  builtScene?.dispose()
  builtScene = null
  if (renderer) {
    renderer.domElement.remove()
    renderer.dispose()
    renderer = null
  }
  scene = null
  camera = null
}

async function mount3d() {
  teardown3d()
  const el = viewportRef.value
  const modelPreview = props.presentation.modelPreview
  const blueprintPreview = props.presentation.blueprintPreview
  const skinPreview = props.presentation.skinPreview
  if (!el || (!modelPreview && !blueprintPreview && !skinPreview)) return

  const width = Math.max(320, el.clientWidth || 640)
  const height = Math.max(320, el.clientHeight || 440)

  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
  renderer.setSize(width, height)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  ;(renderer as any).outputColorSpace = (THREE as any).SRGBColorSpace
  renderer.setClearColor(0x1b1f2a, 1)
  el.appendChild(renderer.domElement)

  scene = new THREE.Scene()
  scene.add(new THREE.HemisphereLight(0xd8ecff, 0x4a453f, 0.7))
  scene.add(new THREE.AmbientLight(0xffffff, 0.35))
  const sun = new THREE.DirectionalLight(0xffffff, 0.85)
  sun.position.set(18, 28, 22)
  scene.add(sun)
  const fill = new THREE.DirectionalLight(0xb8d0ff, 0.4)
  fill.position.set(-20, -8, -18)
  scene.add(fill)

  if (modelPreview) {
    const grid = new THREE.GridHelper(16, 16, 0x5c6880, 0x363d4d)
    grid.position.set(0, -8.01, 0)
    scene.add(grid)

    builtScene = await buildMcModelGroup(modelPreview.model as any, modelPreview.textures)
    applyMcDisplayTransform(builtScene.root, modelPreview.model as any, activeDisplay.value)
    scene.add(builtScene.root)
  } else if (blueprintPreview) {
    builtScene = await buildBlueprintGroup(blueprintPreview)
    scene.add(builtScene.root)
  } else if (skinPreview) {
    const grid = new THREE.GridHelper(24, 12, 0x4b5568, 0x2b3140)
    grid.position.set(0, -16.02, 0)
    scene.add(grid)
    builtScene = await buildPlayerSkinGroup({
      skinUrl: skinPreview.skinUrl,
      slim: skinPreview.slim,
    })
    scene.add(builtScene.root)
  }

  if (!builtScene) return
  const box = new THREE.Box3().setFromObject(builtScene.root)
  const size = new THREE.Vector3()
  if (!box.isEmpty()) {
    box.getCenter(target)
    box.getSize(size)
  } else {
    target.set(0, 0, 0)
  }
  distance = skinPreview ? 52 : Math.max(12, size.x, size.y, size.z) * 2.1
  yaw = skinPreview ? 0.45 : Math.PI / 4
  pitch = skinPreview ? 0.18 : 0.45

  camera = new THREE.PerspectiveCamera(42, width / height, 0.1, Math.max(500, distance * 6))
  updateCamera()

  const tick = () => {
    rafId = requestAnimationFrame(tick)
    if (!dragging && (!modelPreview || activeDisplay.value === 'block')) {
      yaw += 0.004
      updateCamera()
    }
    if (renderer && scene && camera) {
      renderer.render(scene, camera)
    }
  }
  tick()
}

function onPointerDown(e: PointerEvent) {
  dragging = true
  lastX = e.clientX
  lastY = e.clientY
  ;(e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId)
}

function onPointerMove(e: PointerEvent) {
  if (!dragging) return
  const dx = e.clientX - lastX
  const dy = e.clientY - lastY
  lastX = e.clientX
  lastY = e.clientY
  yaw -= dx * 0.01
  pitch = Math.max(-1.45, Math.min(1.45, pitch + dy * 0.01))
  updateCamera()
}

function onPointerUp(e: PointerEvent) {
  dragging = false
  ;(e.currentTarget as HTMLElement)?.releasePointerCapture?.(e.pointerId)
}

function onWheel(e: WheelEvent) {
  distance = Math.max(8, Math.min(120, distance * (e.deltaY > 0 ? 1.1 : 0.9)))
  updateCamera()
}

watch(show3d, async (open) => {
  if (open) {
    await nextTick()
    await mount3d()
  } else {
    teardown3d()
  }
})

watch(activeDisplay, (slot) => {
  if (builtScene && props.presentation.modelPreview) {
    applyMcDisplayTransform(builtScene.root, props.presentation.modelPreview.model as any, slot)
    if (slot === 'gui') {
      yaw = 0
      pitch = 0
      updateCamera()
    }
  }
})

onBeforeUnmount(() => {
  teardown3d()
})
</script>

<style scoped>
.agent-image-preview {
  border: 1px solid var(--color-border, rgba(var(--v-theme-on-surface), 0.14));
  border-radius: 10px;
  background: rgb(var(--v-theme-surface));
  overflow: hidden;
  box-shadow: 0 4px 14px rgb(0 0 0 / 0.22);
}

.agent-image-preview__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  border-bottom: 1px solid rgba(var(--v-theme-on-surface), 0.08);
}

.agent-image-preview__meta {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.agent-image-preview__title {
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.agent-image-preview__subtitle {
  font-size: 11px;
  opacity: 0.68;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.agent-image-preview__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 6px;
  padding: 8px;
}

.agent-image-preview__thumb {
  display: block;
  padding: 0;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.1);
  border-radius: 6px;
  overflow: hidden;
  background: #1b1f2a;
  cursor: zoom-in;
}

.agent-image-preview__img {
  display: block;
  width: 100%;
  max-height: 320px;
  object-fit: contain;
  height: auto;
  image-rendering: pixelated;
}

.agent-image-preview__full {
  max-width: 100%;
  max-height: 75vh;
  border-radius: 6px;
  image-rendering: pixelated;
}

.agent-3d-viewport {
  width: 100%;
  height: 440px;
  cursor: grab;
  user-select: none;
  touch-action: none;
  background: #1b1f2a;
}

.agent-3d-viewport:active {
  cursor: grabbing;
}
</style>
