import { describe, expect, it } from 'vitest'
import { getExpectedCount, getExpectedSize, getExpectedSpeed } from './size'

describe('size utilities', () => {
  it('formats counts using decimal base 1000 and keeps counts under 1000 raw', () => {
    expect(getExpectedCount(0)).toBe('0')
    expect(getExpectedCount(42)).toBe('42')
    expect(getExpectedCount(999)).toBe('999')
    expect(getExpectedCount(1000)).toBe('1.00K')
    expect(getExpectedCount(1500, '', 1)).toBe('1.5K')
    expect(getExpectedCount(1_000_000)).toBe('1.00M')
    expect(getExpectedCount(2_500_000_000)).toBe('2.50B')
  })

  it('formats byte sizes and speeds using binary base 1024', () => {
    expect(getExpectedSize(1024)).toBe('1.00 KB')
    expect(getExpectedSize(1024 * 1024 * 2)).toBe('2.00 MB')
    expect(getExpectedSpeed(1024 * 512)).toBe('512.00 KB/s')
  })
})
