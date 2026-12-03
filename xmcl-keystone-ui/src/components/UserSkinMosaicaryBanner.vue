<template>
  <a
    ref="root"
    class="mosaicary-banner"
    :href="href"
    target="_blank"
    rel="noopener noreferrer"
    :title="t('userSkin.mosaicarySource')"
  >
    <canvas ref="wall" class="wall" aria-hidden="true" />
    <span class="veil" aria-hidden="true" />
    <span ref="glow" class="glow" aria-hidden="true" />
    <span ref="content" class="content">
      <img :src="`${ORIGIN}/brand/icon-512.png`" alt="" class="icon" draggable="false">
      <span class="name">Mosaicary</span>
      <span class="small">
        <span class="line">{{ t('userSkin.mosaicaryBannerLine') }}</span>
        <span class="address">mosaicary.com</span>
      </span>
    </span>
  </a>
</template>

<script setup lang="ts">
/**
 * The Mosaicary banner, as the site gives it to launchers and sites (mosaicary-kit's
 * `<mosaicary-banner>`, in its low strip): a wall of skin faces found on players, the site's head,
 * its name, what it is and its address. One link, to the skins on mosaicary.com. The faces, the
 * head and the font are files of the site, drawn here the way the kit draws them.
 *
 * Kept quiet above a list it is not part of: a low strip with the faces dimmed further than the
 * kit's, so that the skins below, not the credit, are what the eye goes to.
 */
defineProps<{ href: string }>()

const { t } = useI18n()

const ORIGIN = 'https://mosaicary.com'
/** The faces' file: 8x8 faces, thirty to a row, six hundred in all, most worn first. */
const ATLAS_COLUMNS = 30
const ATLAS_FACES = 600
const FONT = 'Mosaicary Plex'

const root = ref<HTMLElement>()
const wall = ref<HTMLCanvasElement>()
const glow = ref<HTMLElement>()
const content = ref<HTMLElement>()
let faces: HTMLImageElement | undefined
let resize: ResizeObserver | undefined

/** A steady unevenness for tile i, so the wall reads as laid by hand rather than a grid. */
function steady(i: number): number {
  let t = (i + 0x6d2b79f5) | 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** The wall, sized to the strip: about four and a half rows of faces. */
function paint() {
  const canvas = wall.value
  const box = root.value?.getBoundingClientRect()
  // The faces calm down behind the words, however wide they are, and stay bright towards the ends.
  const words = content.value?.getBoundingClientRect()
  if (glow.value && words) {
    glow.value.style.setProperty('--rx', `${Math.max(words.width * 0.75, 40)}px`)
    glow.value.style.setProperty('--ry', `${Math.max(words.height * 1.08, 30)}px`)
  }
  if (!canvas || !box || !faces) return
  const width = box.width
  const height = box.height
  const scale = Math.min(window.devicePixelRatio || 1, 3)
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const pen = canvas.getContext('2d')
  if (!pen) return
  pen.setTransform(scale, 0, 0, scale, 0, 0)
  pen.imageSmoothingEnabled = false
  const pitch = Math.max(14, Math.min(80, height / 4.5, width / 8))
  const tile = pitch * 0.875
  const round = tile * 0.08
  const columns = Math.ceil(width / pitch) + 1
  const rows = Math.ceil(height / pitch) + 1
  const ox = (width - columns * pitch) / 2 + (pitch - tile) / 2
  const oy = (height - rows * pitch) / 2 + (pitch - tile) / 2
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c
      const face = i % ATLAS_FACES
      const x = ox + c * pitch
      const y = oy + r * pitch
      pen.globalAlpha = 0.62 + steady(i) * 0.38
      pen.save()
      pen.beginPath()
      if (pen.roundRect) pen.roundRect(x, y, tile, tile, round)
      else pen.rect(x, y, tile, tile)
      pen.clip()
      pen.drawImage(faces, (face % ATLAS_COLUMNS) * 8, Math.floor(face / ATLAS_COLUMNS) * 8, 8, 8, x, y, tile, tile)
      pen.restore()
    }
  }
  pen.globalAlpha = 1
}

/** The site's font for the name, as the kit loads it: Latin and Cyrillic, from the site. */
async function loadFont() {
  if ([...document.fonts].some(face => face.family === FONT)) return
  const subsets: [string, string][] = [
    ['latin', 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2212'],
    ['cyrillic', 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116'],
  ]
  for (const [name, range] of subsets) {
    const face = new FontFace(FONT, `url(${ORIGIN}/brand/fonts/plex-sans-${name}.woff2) format('woff2')`, {
      weight: '100 700',
      unicodeRange: range,
      display: 'swap',
    })
    document.fonts.add(face)
    face.load().catch(() => undefined)
  }
}

onMounted(() => {
  loadFont()
  const image = new Image()
  image.onload = () => {
    faces = image
    paint()
  }
  image.src = `${ORIGIN}/brand/banner-faces.png`
  resize = new ResizeObserver(() => paint())
  if (root.value) resize.observe(root.value)
  // The site's font arrives after the first paint and makes the words wider.
  document.fonts.ready.then(() => paint())
})

onBeforeUnmount(() => {
  resize?.disconnect()
})
</script>

<style scoped>
.mosaicary-banner {
  position: relative;
  display: block;
  overflow: hidden;
  height: 44px;
  border-radius: 10px;
  background: #0d1218;
  color: #fff;
  isolation: isolate;
  text-decoration: none;
}

.mosaicary-banner:focus-visible {
  outline: 2px solid #5ab8f5;
  outline-offset: -2px;
}

.wall,
.veil,
.glow {
  position: absolute;
  inset: 0;
}

.wall {
  display: block;
  width: 100%;
  height: 100%;
}

.veil {
  background: rgb(13 18 24 / 0.58);
  transition: background-color 150ms ease;
}

.mosaicary-banner:hover .veil {
  background: transparent;
}

/* The faces calm down behind the words and stay bright towards the ends. */
.glow {
  background: radial-gradient(ellipse var(--rx, 46%) var(--ry, 120%) at 50% 50%, rgb(13 18 24 / 0.96) 0%, rgb(13 18 24 / 0.92) 62%, transparent 100%);
}

.content {
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  align-items: center;
  gap: 9px;
  font-family: 'Mosaicary Plex', system-ui, 'Segoe UI', Roboto, sans-serif;
  transform: translate(-50%, -50%);
  white-space: nowrap;
}

.icon {
  display: block;
  width: 28px;
  height: 28px;
  flex: none;
  filter: drop-shadow(0 2px 5px rgb(0 0 0 / 0.6));
}

.name {
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.013em;
  line-height: 1;
}

.small {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-left: 4px;
}

.line,
.address {
  font-size: 11px;
  font-weight: 500;
  line-height: 1.2;
}

.line {
  color: #a9b4c2;
}

.address {
  color: #5ab8f5;
}

.mosaicary-banner:hover .address {
  text-decoration: underline;
  text-underline-offset: 0.15em;
}
</style>
