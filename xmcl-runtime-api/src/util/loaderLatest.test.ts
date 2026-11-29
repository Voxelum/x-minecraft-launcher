import { describe, expect, test } from 'vitest'
import { pickLatestCatalogHead, pickLatestForge, pickLatestNeoForge } from './loaderLatest'

describe('loader latest selection', () => {
  test('fabric and quilt latest is the first catalog entry', () => {
    expect(pickLatestCatalogHead([
      { version: '0.20.1' },
      { version: '0.16.14' },
    ])).toBe('0.20.1')
  })

  test('forge latest ignores oldest-first common lists', () => {
    expect(pickLatestForge([
      { version: '47.0.1', type: 'common', date: '2023-06-12T19:37:00.000Z' },
      { version: '47.4.29', type: 'common', date: '2026-11-08T09:49:33.000Z' },
    ])).toBe('47.4.29')
  })

  test('forge prefers a latest label over a newer common build', () => {
    expect(pickLatestForge([
      { version: '47.4.29', type: 'common' },
      { version: '47.3.0', type: 'latest' },
    ])).toBe('47.3.0')
  })

  test('neoforge latest is not the oldest maven entry', () => {
    expect(pickLatestNeoForge(['21.1.1', '21.1.40', '21.1.268'])).toBe('21.1.268')
    expect(pickLatestNeoForge(['21.1.200-beta', '21.1.199', '21.1.200'])).toBe('21.1.200')
  })
})
