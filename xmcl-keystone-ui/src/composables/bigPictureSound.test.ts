import { describe, expect, it } from 'vitest'
import { playBigPictureTone } from './bigPictureSound'

describe('playBigPictureTone', () => {
  it('safely no-ops when disabled or muted', () => {
    expect(() => playBigPictureTone('confirm', false, 0.5)).not.toThrow()
    expect(() => playBigPictureTone('navigate', true, 0)).not.toThrow()
  })

  it('safely handles environments without AudioContext', () => {
    expect(() => playBigPictureTone('launch', true, 0.8)).not.toThrow()
    expect(() => playBigPictureTone('favorite', true, 0.4)).not.toThrow()
    expect(() => playBigPictureTone('tab', true, 0.5)).not.toThrow()
    expect(() => playBigPictureTone('back', true, 0.5)).not.toThrow()
  })
})
