import { describe, expect, test } from 'vitest'
import { resolveLoaderSentinels, type LoaderCatalog } from './loaderResolve'

const catalog: LoaderCatalog = {
  async fabric() {
    return [
      { version: '0.19.0', stable: false },
      { version: '0.16.14', stable: true },
    ]
  },
  async quilt() {
    return [{ version: '0.26.1', stable: true }]
  },
  async forge() {
    return [{ version: '47.3.0', type: 'latest' }]
  },
  async neoForged() {
    return ['21.1.200']
  },
}

describe('loader sentinels', () => {
  test('latest fabric is the newest catalog entry, which the metadata lists first', async () => {
    const resolved = await resolveLoaderSentinels(
      { minecraft: '1.20.1', fabricLoader: 'latest' },
      catalog,
    )
    expect(resolved.input.fabricLoader).toBe('0.19.0')
    expect(resolved.resolved).toEqual([{ field: 'fabricLoader', from: 'latest', version: '0.19.0' }])
  })

  test('forge and neoforge latest are not the oldest catalog entry', async () => {
    const resolved = await resolveLoaderSentinels(
      { minecraft: '1.20.1', forge: 'latest', neoForged: '*' },
      {
        ...catalog,
        async forge() {
          return [
            { version: '47.0.1', type: 'common', date: '2023-06-12T19:37:00.000Z' },
            { version: '47.4.29', type: 'common', date: '2026-11-08T09:49:33.000Z' },
          ]
        },
        async neoForged() {
          return ['21.1.1', '21.1.40', '21.1.268']
        },
      },
    )
    expect(resolved.input.forge).toBe('47.4.29')
    expect(resolved.input.neoForged).toBe('21.1.268')
  })

  test('forge latest without a minecraft version is rejected before install', async () => {
    await expect(resolveLoaderSentinels({ forge: 'latest' }, catalog)).rejects.toThrow(/minecraft/)
  })

  test('a concrete loader is left unchanged', async () => {
    const resolved = await resolveLoaderSentinels({ fabricLoader: '0.16.14' }, undefined)
    expect(resolved.input.fabricLoader).toBe('0.16.14')
    expect(resolved.resolved).toEqual([])
  })
})
