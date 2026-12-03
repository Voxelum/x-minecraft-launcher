<template>
  <canvas
    ref="canvasRef"
    :class="{ 'skin-view-fill': fill }"
    @dragover="emit('dragover', $event)"
    @drop="emit('drop', $event)"
  />
</template>

<script lang=ts setup>
import { IdleAnimation, SkinViewer, WalkingAnimation, RunningAnimation, PlayerAnimation, type PlayerObject } from 'skinview3d'
import { loadNameTagFont } from '@/util/nameTagFont'

const props = withDefaults(defineProps<{
  width?: number
  height?: number
  cape?: string
  skin?: string
  slim?: boolean
  name?: string
  animation?: 'walking' | 'none' | 'idle' | 'running'
  paused?: boolean
  /** Turn the head (and a little of the body) towards the mouse, as the game's inventory screen does. */
  followPointer?: boolean
  /** How close the camera is: skinview3d's zoom, larger is closer. */
  zoom?: number
  /** Which way the figure faces; with followPointer it turns there smoothly, to show a cape on the back. */
  facing?: 'front' | 'back'
  /** Fill the parent element (which must have a size of its own) instead of width by height. */
  fill?: boolean
  /** Move the camera with the right mouse button, within a short reach of the figure. */
  pan?: boolean
  /** Raise what the camera looks at, in skin pixels: a name tag above the head moves the middle up. */
  lift?: number

}>(), {
  zoom: 0.5,
  facing: 'front',
  lift: 0,
  width: 210,
  height: 400,
  slim: undefined,
  cape: undefined,
  name: 'Steve',
  skin: '',
  animation: 'idle',
})

const canvasRef = ref(null)
const data = {
  disposed: false,
}
const baseAnimation = computed(() => {
  if (props.animation === 'none') {
    return null
  }
  if (props.animation === 'walking') {
    return new WalkingAnimation()
  }
  if (props.animation === 'idle') return new IdleAnimation()
  if (props.animation === 'running') return new RunningAnimation()
  return null
})

/** Where the mouse is, as the angles the figure turns by: set from window events, eased in each frame. */
const look = { yaw: 0, pitch: 0, turn: 0 }

/**
 * Plays the chosen animation, then turns the figure towards the mouse on top of it: the body by a
 * third of the way, the head by another third and tilted up or down, like the player in the game's
 * inventory screen. Applied after the animation so that walking does not undo it.
 */
class FollowPointer extends PlayerAnimation {
  private yaw = 0
  private pitch = 0
  private turn = 0
  private inner: PlayerAnimation | null = null
  private settle = false

  /**
   * Another animation under the same turn. The figure keeps where it is looking: only the limbs go
   * back to rest, so that walking that stops does not leave a leg in the air.
   */
  play(inner: PlayerAnimation | null) {
    this.inner = inner
    this.settle = true
  }

  protected animate(player: PlayerObject, delta: number): void {
    if (this.settle) {
      player.resetJoints()
      player.position.set(0, 0, 0)
      this.settle = false
    }
    this.inner?.update(player, delta)
    const ease = Math.min(1, delta * 10)
    this.yaw += (look.yaw - this.yaw) * ease
    this.pitch += (look.pitch - this.pitch) * ease
    this.turn += (look.turn - this.turn) * Math.min(1, delta * 5)
    player.rotation.y = this.turn + this.yaw / 2
    player.skin.head.rotation.y = this.yaw / 2
    player.skin.head.rotation.x = this.pitch
  }
}

/** One for the life of the view: a new one would start looking straight ahead again at every change. */
const follow = new FollowPointer()
watch(() => props.facing, (facing) => {
  look.turn = facing === 'back' ? Math.PI : 0
}, { immediate: true })

const animationObject = computed(() => {
  if (!props.followPointer) return baseAnimation.value
  follow.play(baseAnimation.value)
  return follow
})

/** The same mapping as the game's: an arctangent of the distance, so the turn eases off far away. */
function onPointerMove(event: PointerEvent) {
  const canvas = canvasRef.value as HTMLCanvasElement | null
  if (!canvas) return
  const box = canvas.getBoundingClientRect()
  // Measured from the head, which sits in the upper part of the canvas.
  const dx = event.clientX - (box.left + box.width / 2)
  const dy = event.clientY - (box.top + box.height * 0.3)
  const reach = Math.max(80, box.height / 2)
  look.yaw = Math.atan(dx / reach) * 0.7
  look.pitch = Math.atan(dy / reach) * 0.45
}
onUnmounted(() => {
  data.disposed = true
  resize?.disconnect()
  window.removeEventListener('pointermove', onPointerMove)
  viewer?.dispose()
})

const emit = defineEmits(['model', 'dragover', 'drop', 'error'])

let lastCapeLoad = Promise.resolve()

let viewer: SkinViewer | undefined

let lastLoad = Promise.resolve()
async function loadSkin() {
  const url = props.skin
  const activeViewer = viewer
  if (!url || !activeViewer || data.disposed) return

  console.log('loadSkin', url, props.skin)
  await lastLoad.catch(() => undefined)
  const load = activeViewer.loadSkin(url, {
    model: typeof props.slim === 'undefined' ? 'auto-detect' : props.slim ? 'slim' : 'default',
  })
  lastLoad = load
  try {
    await load
    if (viewer === activeViewer && !data.disposed) {
      emit('model', activeViewer.playerObject.skin.modelType)
    }
  } catch (e) {
    if (e instanceof Error && /^Bad skin size: \d+x\d+$/.test(e.message)) {
      emit('error', 'invalid-skin-size')
      return
    }
    emit('error', 'load-failed')
  }
}

let resize: ResizeObserver | undefined

/**
 * The camera's room to move. skinview3d lets it come to 10 units from the middle, inside the figure.
 * Here it comes as close as the head and shoulders (under half the distance at which the whole
 * figure, hats and ears included, fills the height of the view) and goes back to 160% of where it
 * starts. Panning, where allowed, keeps the view within reach of the figure.
 */
function frame(made: SkinViewer) {
  const controls = made.controls
  const distance = made.camera.position.length()
  const whole = 40 / (2 * Math.tan((made.fov * Math.PI) / 360))
  controls.minDistance = Math.min(distance, whole * 0.45)
  controls.maxDistance = distance * 1.6
  if (props.lift) {
    controls.target.set(0, props.lift, 0)
    made.camera.position.y += props.lift
    controls.update()
  }
  controls.enablePan = !!props.pan
  if (props.pan) {
    // Up and down far enough to bring the face to the middle when close; sideways a little less.
    const across = 8
    const along = 14
    controls.addEventListener('change', () => {
      const target = controls.target
      const x = Math.max(-across, Math.min(across, target.x))
      const y = Math.max(props.lift - along, Math.min(props.lift + along, target.y))
      const z = Math.max(-across, Math.min(across, target.z))
      if (x !== target.x || y !== target.y || z !== target.z) {
        // Move the camera by the same step, so that holding at the edge does not swing the view.
        made.camera.position.x += x - target.x
        made.camera.position.y += y - target.y
        made.camera.position.z += z - target.z
        target.set(x, y, z)
      }
    })
  }
  if (props.fill) {
    const parent = (canvasRef.value as HTMLCanvasElement | null)?.parentElement
    if (parent) {
      resize = new ResizeObserver(() => {
        const box = parent.getBoundingClientRect()
        if (box.width > 0 && box.height > 0) made.setSize(Math.round(box.width), Math.round(box.height))
      })
      resize.observe(parent)
    }
  }
}

onMounted(async () => {
  // The name tag asks for a font called "Minecraft"; without one it falls back to a serif face.
  if (props.name) await loadNameTagFont()
  if (data.disposed) return
  if (props.followPointer) window.addEventListener('pointermove', onPointerMove, { passive: true })
  viewer = new SkinViewer({
    canvas: canvasRef.value!,
    width: props.width,
    height: props.height,
    nameTag: props.name || undefined,
    fov: 45,
    zoom: props.zoom,
  })

  viewer.animation = animationObject.value
  viewer.renderPaused = props.paused ?? false
  frame(viewer)

  loadSkin()
  if (props.cape) {
    lastCapeLoad = viewer.loadCape(props.cape)
  }
})

watch(animationObject, (v) => {
  if (viewer) viewer.animation = v
})

watch(() => props.zoom, (v) => {
  if (viewer) viewer.zoom = v
})

watch(() => props.skin, loadSkin)
watch(() => props.slim, loadSkin)

watch(() => props.cape, (v) => {
  const activeViewer = viewer
  if (!activeViewer) return
  if (v) {
    lastCapeLoad = lastCapeLoad.finally(() => activeViewer.loadCape(v))
  } else {
    activeViewer.resetCape()
  }
})

watch(() => props.name, (v) => {
  if (viewer) viewer.nameTag = v || null
})

watch(() => props.paused, (paused) => {
  if (!viewer) return
  if (paused) {
    viewer.renderPaused = true
  } else {
    viewer.renderPaused = false
  }
})
</script>

<style scoped>
.skin-view-fill {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
</style>
