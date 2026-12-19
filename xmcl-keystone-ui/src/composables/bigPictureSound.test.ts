import { describe, expect, it, vi } from 'vitest'
import { playBigPictureTone } from './bigPictureSound'

describe('playBigPictureTone', () => {
  it('safely no-ops when disabled or muted', () => {
    expect(() => playBigPictureTone('confirm', false, 0.5)).not.toThrow()
    expect(() => playBigPictureTone('navigate', true, 0)).not.toThrow()
  })

  it('keeps navigation working when an audio device cannot be opened', () => {
    const open = vi.fn()
    vi.stubGlobal('window', { AudioContext: class {
      constructor() {
        open()
        throw new Error('audio unavailable')
      }
    } })
    try {
      playBigPictureTone('tab', false, 1)
      playBigPictureTone('confirm', true, 0)
      expect(open).not.toHaveBeenCalled()
      expect(() => playBigPictureTone('tab', true, 0.5)).not.toThrow()
      expect(open).toHaveBeenCalledOnce()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('safely handles environments without AudioContext', () => {
    expect(() => playBigPictureTone('launch', true, 0.8)).not.toThrow()
    expect(() => playBigPictureTone('favorite', true, 0.4)).not.toThrow()
    expect(() => playBigPictureTone('tab', true, 0.5)).not.toThrow()
    expect(() => playBigPictureTone('back', true, 0.5)).not.toThrow()
  })
})
