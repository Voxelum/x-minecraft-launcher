import { SkinViewer, type PlayerObject } from 'skinview3d'

/**
 * Pictures of skins worn and turned, for cards: the same view as the pictures of Mosaicary's
 * catalogue (a figure turned by about thirty degrees, seen a little from above, mid-step), so
 * that the skins in the library and those in the catalogue look alike.
 *
 * One hidden viewer draws them one after another and each picture is kept for the session: a
 * WebGL canvas per card would cost a context each, and browsers cap how many a page may hold.
 */

/** The picture's size: three wide to four high, the shape of a standing figure. */
export const RENDER_WIDTH = 192
export const RENDER_HEIGHT = 256

const MAX_CACHED_PICTURES = 128

let viewer: SkinViewer | undefined
let queue: Promise<unknown> = Promise.resolve()
const pictures = new Map<string, Promise<string>>()

function create(): SkinViewer {
  const canvas = document.createElement('canvas')
  const made = new SkinViewer({
    canvas,
    width: RENDER_WIDTH,
    height: RENDER_HEIGHT,
    preserveDrawingBuffer: true,
    renderPaused: true,
    enableControls: false,
    fov: 30,
    zoom: 0.92,
  })
  made.background = null
  // Turned so that the figure's right side shows on the left, and seen from a little above.
  made.playerWrapper.rotation.y = 0.5
  const distance = made.camera.position.length()
  const above = 0.22
  made.camera.position.set(0, Math.sin(above) * distance, Math.cos(above) * distance)
  made.camera.lookAt(0, 0, 0)
  return made
}

/** Mid-step: one arm and the other leg forward. */
function pose(player: PlayerObject) {
  const skin = player.skin
  skin.rightArm.rotation.set(-0.4, 0, 0.06)
  skin.leftArm.rotation.set(0.4, 0, -0.06)
  skin.rightLeg.rotation.set(0.36, 0, 0)
  skin.leftLeg.rotation.set(-0.36, 0, 0)
  skin.head.rotation.set(0.04, 0.12, 0)
  skin.body.rotation.set(0, 0, 0)
}

async function draw(url: string, slim: boolean): Promise<string> {
  viewer ??= create()
  await viewer.loadSkin(url, { model: slim ? 'slim' : 'default' })
  pose(viewer.playerObject)
  viewer.render()
  return viewer.canvas.toDataURL('image/png')
}

/** Release the hidden WebGL context once the skin library dialog is closed. */
export function disposeSkinRender3d() {
  if (viewer) {
    viewer.dispose()
    viewer = undefined
  }
}

/** The picture of one skin: drawn once, then the same promise for every card that shows it. */
export function renderSkin3d(url: string, slim: boolean): Promise<string> {
  const key = `${slim ? 'slim' : 'classic'}\n${url}`
  let picture = pictures.get(key)
  if (picture) {
    // Refresh LRU order.
    pictures.delete(key)
    pictures.set(key, picture)
    return picture
  }
  picture = queue.catch(() => undefined).then(() => draw(url, slim))
  queue = picture
  pictures.set(key, picture)
  if (pictures.size > MAX_CACHED_PICTURES) {
    const oldest = pictures.keys().next().value
    if (oldest !== undefined) pictures.delete(oldest)
  }
  // A skin that failed to load may load later: do not keep the failure.
  picture.catch(() => pictures.delete(key))
  return picture
}
