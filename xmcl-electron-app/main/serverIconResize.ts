import { SERVER_ICON_SIZE } from '@xmcl/runtime/launch/serverIcon'

/**
 * Pure pixel math for the server icon: fit a decoded bitmap into the 64x64
 * box vanilla validates, preserving the aspect ratio, and center it on a
 * transparent canvas. Pixels are copied as opaque 4-byte groups, so the
 * BGRA/RGBA channel order never matters — source and output share it.
 */
export function resizeToServerIconBitmap(source: {
  width: number
  height: number
  bytes: Uint8Array | ArrayBuffer
}): Uint8Array {
  const { width, height } = source
  const src = source.bytes instanceof Uint8Array ? source.bytes : new Uint8Array(source.bytes)
  const out = new Uint8Array(SERVER_ICON_SIZE * SERVER_ICON_SIZE * 4)
  if (width <= 0 || height <= 0 || src.length < width * height * 4) return out
  const scale = Math.min(SERVER_ICON_SIZE / width, SERVER_ICON_SIZE / height)
  const targetWidth = Math.max(1, Math.min(SERVER_ICON_SIZE, Math.round(width * scale)))
  const targetHeight = Math.max(1, Math.min(SERVER_ICON_SIZE, Math.round(height * scale)))
  const offsetX = Math.floor((SERVER_ICON_SIZE - targetWidth) / 2)
  const offsetY = Math.floor((SERVER_ICON_SIZE - targetHeight) / 2)
  for (let y = 0; y < targetHeight; y++) {
    const sy = Math.min(height - 1, Math.floor(((y + 0.5) * height) / targetHeight))
    for (let x = 0; x < targetWidth; x++) {
      const sx = Math.min(width - 1, Math.floor(((x + 0.5) * width) / targetWidth))
      const from = (sy * width + sx) * 4
      const to = ((offsetY + y) * SERVER_ICON_SIZE + (offsetX + x)) * 4
      out[to] = src[from]
      out[to + 1] = src[from + 1]
      out[to + 2] = src[from + 2]
      out[to + 3] = src[from + 3]
    }
  }
  return out
}