import { describe, expect, it } from 'vitest'
import { getMarketItemKey } from './marketItemKey'

describe('getMarketItemKey', () => {
  it('keys string subheaders with subheader prefix', () => {
    expect(getMarketItemKey('search')).toBe('subheader:search')
    expect(getMarketItemKey('unsupported')).toBe('subheader:unsupported')
    expect(getMarketItemKey('enabled')).toBe('subheader:enabled')
  })

  it('keys project entries by id', () => {
    expect(getMarketItemKey({ id: 'modrinth:sodium' })).toBe('item:modrinth:sodium')
  })

  it('keys project groups by name', () => {
    expect(getMarketItemKey({ name: 'Optimization' })).toBe('folder:Optimization')
  })

  it('avoids collisions between subheader, item, and folder with the same text', () => {
    const keys = new Set([
      getMarketItemKey('search'),
      getMarketItemKey({ id: 'search' }),
      getMarketItemKey({ name: 'search' }),
    ])
    expect(keys.size).toBe(3)
  })
})
