<template>
  <div
    ref="root"
    id="particles-js"
    :color="color"
    :particleOpacity="particleOpacity"
    :linesColor="linesColor"
    :particlesNumber="particlesNumber"
    :shapeType="shapeType"
    :particleSize="particleSize"
    :linesWidth="linesWidth"
    :lineLinked="lineLinked"
    :lineOpacity="lineOpacity"
    :linesDistance="linesDistance"
    :moveSpeed="moveSpeed"
    :hoverEffect="hoverEffect"
    :hoverMode="hoverMode"
    :clickEffect="clickEffect"
    :clickMode="clickMode"
  />
</template>
<script lang=ts setup>
import './particle'
import { onBeforeUnmount, onMounted, nextTick, ref, watch, computed } from 'vue'

const props = withDefaults(defineProps<{
  color?: string
  moveEnabled?: boolean
  particleOpacity?: number
  particlesNumber?: number
  shapeType?: string
  particleSize?: number
  linesColor?: string
  linesWidth?: number
  lineLinked?: boolean
  lineOpacity?: number
  linesDistance?: number
  moveSpeed?: number
  hoverEffect?: boolean
  hoverMode?: string
  opacityRandom?: boolean
  clickEffect?: boolean
  clickMode?: string
  moveDirection?: string
  moveRandom?: boolean
}>(), {
  color: '#dedede',
  moveEnabled: true,
  particleOpacity: 0.7,
  particlesNumber: 80,
  shapeType: 'circle',
  particleSize: 4,
  linesColor: '#dedede',
  linesWidth: 1,
  lineLinked: true,
  lineOpacity: 0.4,
  linesDistance: 150,
  opacityRandom: false,
  moveSpeed: 3,
  hoverEffect: true,
  hoverMode: 'grab',
  clickEffect: true,
  clickMode: 'push',
  moveDirection: 'none',
  moveRandom: false,
})

type Rgb = { r: number; g: number; b: number }
type ParticleInstance = {
  pJS: {
    canvas: { el: HTMLCanvasElement }
    particles: {
      color: { value: string }
      line_linked: { color: string; color_rgb_line: Rgb }
      move: { enable: boolean; straight: boolean; random: boolean }
      array: Array<{ vx: number; vy: number; color: { rgb: Rgb } }>
    }
    interactivity: { events: { onclick: { mode: string } } }
    fn: { vendors: { start: () => void; destroypJS: () => void } }
    vx: number
    vy: number
  }
}
const particleWindow = window as typeof window & {
  pJSDom: ParticleInstance[]
  particlesJS: (id: string, options: object) => void
}
const root = ref<HTMLElement>()
let instance: ParticleInstance | undefined
let disposed = false
const current = () => instance

function forwardPointer(event: MouseEvent) {
  const canvas = current()?.pJS.canvas.el
  if (!canvas || event.target === canvas) return
  if (event.type === 'click' && event.target instanceof Element &&
    event.target.closest('button, a, input, textarea, select, label, [contenteditable="true"], [role="button"], [role="tab"], [role="checkbox"], [role="combobox"], [role="switch"], [role="slider"], [role="menuitem"], .v-overlay')) return
  if (event.type === 'click') {
    canvas.dispatchEvent(new MouseEvent('mousemove', { clientX: event.clientX, clientY: event.clientY }))
  }
  canvas.dispatchEvent(new MouseEvent(event.type, { clientX: event.clientX, clientY: event.clientY }))
}

function updateColor(color: string, linesColor: string) {
  const pJS = current()?.pJS
  if (!pJS) return
  const parseColor = (value: string): Rgb | undefined => {
    const match = /^#([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(value)
    if (!match) {
      console.warn('Unsupported particle color:', value)
      return
    }
    return { r: parseInt(match[1], 16), g: parseInt(match[2], 16), b: parseInt(match[3], 16) }
  }
  const rgb = parseColor(color)
  const lineRgb = parseColor(linesColor)
  if (rgb) {
    pJS.particles.color.value = color
    for (const particle of pJS.particles.array) particle.color.rgb = rgb
  }
  if (lineRgb) {
    pJS.particles.line_linked.color = linesColor
    pJS.particles.line_linked.color_rgb_line = lineRgb
  }
}

watch(() => props.clickMode, (mode) => {
  const pJS = current()?.pJS
  if (pJS) pJS.interactivity.events.onclick.mode = mode
})
watch(() => [props.color, props.linesColor] as const, ([color, linesColor]) => updateColor(color, linesColor))

watch(computed(() => props.moveEnabled), (e) => {
  const cur = current()
  if (!cur) {
    return
  }
  const pJS = cur.pJS
  pJS.particles.move.enable = e
  console.log(`enabled: ${e}`)
  if (e) {
    console.log(current())
    pJS.fn.vendors.start()
  }
})

watch(() => props.moveDirection, () => {
  const cur = current()
  if (cur) {
    const pJS = cur.pJS

    let delta: { x: number; y: number }
    switch (props.moveDirection) {
      case 'top':
        delta = { x: 0, y: -1 }
        break
      case 'top-right':
        delta = { x: 0.5, y: -0.5 }
        break
      case 'right':
        delta = { x: 1, y: -0 }
        break
      case 'bottom-right':
        delta = { x: 0.5, y: 0.5 }
        break
      case 'bottom':
        delta = { x: 0, y: 1 }
        break
      case 'bottom-left':
        delta = { x: -0.5, y: 1 }
        break
      case 'left':
        delta = { x: -1, y: 0 }
        break
      case 'top-left':
        delta = { x: -0.5, y: -0.5 }
        break
      default:
        delta = { x: 0, y: 0 }
        break
    }

    for (const p of pJS.particles.array) {
      if (pJS.particles.move.straight) {
        p.vx = delta.x
        p.vy = delta.y
        if (pJS.particles.move.random) {
          p.vx = pJS.vx * (Math.random())
          p.vy = pJS.vy * (Math.random())
        }
      } else {
        p.vx = delta.x + Math.random() - 0.5
        p.vy = delta.y + Math.random() - 0.5
      }
    }
  }
})

function initParticleJS() {
  particleWindow.particlesJS('particles-js', {
    particles: {
      number: {
        value: props.particlesNumber,
        density: {
          enable: true,
          value_area: 800,
        },
      },
      color: {
        value: props.color,
      },
      shape: {
        // circle, edge, triangle, polygon, star, image
        type: props.shapeType,
        stroke: {
          width: 0,
          color: '#192231',
        },
        polygon: {
          nb_sides: 5,
        },
      },
      opacity: {
        value: props.particleOpacity,
        random: false,
        anim: {
          enable: false,
          speed: 1,
          opacity_min: 0.1,
          sync: false,
        },
      },
      size: {
        value: props.particleSize,
        random: true,
        anim: {
          enable: false,
          speed: 40,
          size_min: 0.1,
          sync: false,
        },
      },
      line_linked: {
        enable: props.lineLinked,
        distance: props.linesDistance,
        color: props.linesColor,
        opacity: props.lineOpacity,
        width: props.linesWidth,
      },
      move: {
        enable: props.moveEnabled,
        speed: props.moveSpeed,
        direction: props.moveDirection,
        random: props.moveRandom,
        straight: false,
        out_mode: 'out',
        bounce: false,
        attract: {
          enable: false,
          rotateX: 600,
          rotateY: 1200,
        },
      },
    },
    interactivity: {
      detect_on: 'canvas',
      events: {
        onhover: {
          enable: props.hoverEffect,
          mode: props.hoverMode,
        },
        onclick: {
          enable: props.clickEffect,
          mode: props.clickMode,
        },
        onresize: {
          enable: true,
          density_auto: true,
          density_area: 400,
        },
      },
      modes: {
        grab: {
          distance: 140,
          line_linked: {
            opacity: 1,
          },
        },
        bubble: {
          distance: 400,
          size: 40,
          duration: 2,
          opacity: 8,
          speed: 3,
        },
        repulse: {
          distance: 200,
          duration: 0.4,
        },
        push: {
          particles_nb: 4,
        },
        remove: {
          particles_nb: 2,
        },
      },
    },
    retina_detect: true,
  })
}

onMounted(() => {
  nextTick().then(() => {
    if (disposed || !root.value) return
    initParticleJS()
    instance = particleWindow.pJSDom.find((entry) => root.value?.contains(entry.pJS.canvas.el))
    if (!instance) {
      console.error('Failed to initialize the particle background')
      return
    }
    window.addEventListener('mousemove', forwardPointer)
    window.addEventListener('mouseleave', forwardPointer)
    window.addEventListener('click', forwardPointer)
  })
})

onBeforeUnmount(() => {
  disposed = true
  window.removeEventListener('mousemove', forwardPointer)
  window.removeEventListener('mouseleave', forwardPointer)
  window.removeEventListener('click', forwardPointer)
  instance?.pJS.fn.vendors.destroypJS()
  instance = undefined
})
</script>
