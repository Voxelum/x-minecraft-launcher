import { describe, expect, it } from 'vitest'
import { areColorsEqual, isParsableColor, parseColorString, rgbToHex } from './colors'

describe('color utilities', () => {
  it('parses hex, rgb/rgba, and hsl/hsla colors safely', () => {
    expect(parseColorString('#4caf50')).toEqual({ r: 76, g: 175, b: 80 })
    expect(parseColorString('#12345680')).toEqual({ r: 18, g: 52, b: 86, a: 128 / 255 })
    expect(parseColorString('rgba(17, 34, 51, 0.5)')).toEqual({ r: 17, g: 34, b: 51, a: 0.5 })
    expect(parseColorString('hsl(120, 100%, 50%)')).toEqual({ r: 0, g: 255, b: 0 })
    expect(parseColorString('')).toBeUndefined()
    expect(parseColorString('not-a-color')).toBeUndefined()
    expect(isParsableColor('')).toBe(false)
    expect(isParsableColor('#fff')).toBe(true)
  })

  it('formats uppercase hex and compares equivalent colors', () => {
    expect(rgbToHex({ r: 18, g: 52, b: 86 })).toBe('#123456')
    expect(rgbToHex({ r: 18, g: 52, b: 86, a: 1 })).toBe('#123456FF')
    expect(areColorsEqual('#4caf50', '#4CAF50FF')).toBe(true)
    expect(areColorsEqual('rgb(76, 175, 80)', '#4caf50')).toBe(true)
    expect(areColorsEqual('#4caf50', '')).toBe(false)
  })
})
