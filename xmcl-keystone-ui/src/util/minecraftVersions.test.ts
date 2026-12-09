import { describe, expect, it } from 'vitest'
import { getVisibleMinecraftVersionCount, parseMinecraftVersions } from './minecraftVersions'

describe('parseMinecraftVersions', () => {
  it('returns an empty list for missing or blank values', () => {
    expect(parseMinecraftVersions()).toEqual([])
    expect(parseMinecraftVersions('')).toEqual([])
    expect(parseMinecraftVersions('  ,  ')).toEqual([])
  })

  it('splits a comma joined string and trims each item', () => {
    expect(parseMinecraftVersions('26.3, 26.2,26.1.2')).toEqual(['26.3', '26.2', '26.1.2'])
    expect(parseMinecraftVersions(' 1.21 , 1.20 ')).toEqual(['1.21', '1.20'])
  })

  it('removes duplicated versions while keeping the original order', () => {
    expect(parseMinecraftVersions('1.21, 1.20, 1.21, 1.20.1')).toEqual(['1.21', '1.20', '1.20.1'])
  })
})

describe('getVisibleMinecraftVersionCount', () => {
  it('returns 0 when there is nothing to show', () => {
    expect(getVisibleMinecraftVersionCount(0, 400)).toBe(0)
  })

  it('shows one item before the container width is measured', () => {
    expect(getVisibleMinecraftVersionCount(10, 0)).toBe(1)
    expect(getVisibleMinecraftVersionCount(10, Number.NaN)).toBe(1)
  })

  it('scales with the available width', () => {
    expect(getVisibleMinecraftVersionCount(20, 80)).toBe(1)
    expect(getVisibleMinecraftVersionCount(20, 140)).toBe(2)
    expect(getVisibleMinecraftVersionCount(20, 200)).toBe(3)
    expect(getVisibleMinecraftVersionCount(20, 400)).toBe(6)
  })

  it('never exceeds the total number of versions and caps at six', () => {
    expect(getVisibleMinecraftVersionCount(2, 400)).toBe(2)
    expect(getVisibleMinecraftVersionCount(3, 140)).toBe(2)
    expect(getVisibleMinecraftVersionCount(30, 1000)).toBe(6)
  })
})
