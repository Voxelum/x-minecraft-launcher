import { describe, expect, it } from 'vitest'
import { SERVER_ICON_SIZE } from '@xmcl/runtime/launch/serverIcon'
import { resizeToServerIconBitmap } from './serverIconResize'

const opaqueBitmap = (width: number, height: number): Uint8Array => {
  const bytes = new Uint8Array(width * height * 4)
  for (let i = 3; i < bytes.length; i += 4) bytes[i] = 255
  return bytes
}
const alphaAt = (out: Uint8Array, x: number, y: number): number =>
  out[(y * SERVER_ICON_SIZE + x) * 4 + 3]

describe('resizeToServerIconBitmap', () => {
  it('fills the canvas for square sources', () => {
    const out = resizeToServerIconBitmap({ width: 128, height: 128, bytes: opaqueBitmap(128, 128) })
    expect(out.length).toBe(SERVER_ICON_SIZE * SERVER_ICON_SIZE * 4)
    expect(alphaAt(out, 0, 0)).toBe(255)
    expect(alphaAt(out, SERVER_ICON_SIZE - 1, SERVER_ICON_SIZE - 1)).toBe(255)
  })

  it('centers wide sources and pads the rest transparent', () => {
    const out = resizeToServerIconBitmap({ width: 200, height: 100, bytes: opaqueBitmap(200, 100) })
    expect(alphaAt(out, 32, 0)).toBe(0)
    expect(alphaAt(out, 32, 16)).toBe(255)
    expect(alphaAt(out, 32, 47)).toBe(255)
    expect(alphaAt(out, 32, 48)).toBe(0)
  })

  it('upscales small sources to the full canvas', () => {
    const out = resizeToServerIconBitmap({ width: 32, height: 32, bytes: opaqueBitmap(32, 32) })
    expect(alphaAt(out, 0, 0)).toBe(255)
    expect(alphaAt(out, SERVER_ICON_SIZE - 1, SERVER_ICON_SIZE - 1)).toBe(255)
  })

  it('returns a blank canvas for degenerate sources', () => {
    const out = resizeToServerIconBitmap({ width: 0, height: 10, bytes: new Uint8Array(0) })
    expect(out.length).toBe(SERVER_ICON_SIZE * SERVER_ICON_SIZE * 4)
    expect(out.every((byte) => byte === 0)).toBe(true)
  })
})