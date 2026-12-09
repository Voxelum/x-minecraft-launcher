import { describe, expect, it } from 'vitest'
import {
  compareNeoForgeVersions,
  getLatestNeoforge,
  pickLatestCatalogHead,
  pickLatestForge,
  pickLatestNeoForge,
  sortNeoForgeVersions,
} from './loader_version'

describe('loader_version', () => {
  it('picks the first non-empty Fabric or Quilt catalog entry', () => {
    expect(pickLatestCatalogHead([
      { version: '0.16.14', stable: true } as { version: string },
      { version: '0.16.13', stable: true } as { version: string },
    ])).toBe('0.16.14')
  })

  it('prefers the Forge latest label and falls back to newest build on unlabeled lists', () => {
    expect(pickLatestForge([
      { version: '47.4.0', type: 'recommended' },
      { version: '47.4.29', type: 'latest' },
      { version: '47.4.30', type: 'common' },
    ])).toBe('47.4.29')

    expect(pickLatestForge([
      { version: '47.1.0', type: 'common', date: '2023-06-12T00:00:00.000Z' },
      { version: '47.4.29', type: 'common', date: '2025-04-01T00:00:00.000Z' },
    ])).toBe('47.4.29')
  })

  it('sorts and picks the newest NeoForge build', () => {
    expect(compareNeoForgeVersions('21.1.40', '21.1.1')).toBeGreaterThan(0)
    expect(sortNeoForgeVersions(['21.1.1', '21.1.40', '21.1.268'])).toEqual(['21.1.268', '21.1.40', '21.1.1'])
    expect(getLatestNeoforge(['21.1.1', '21.1.40', '21.1.268'])).toBe('21.1.268')
    expect(pickLatestNeoForge(['21.1.1', '21.1.40', '21.1.268'])).toBe('21.1.268')
    expect(pickLatestNeoForge(['21.1.200-beta', '21.1.199', '21.1.200'])).toBe('21.1.200')
  })
})
