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
  test('latest fabric becomes the current stable loader and is not stored as the word latest', async () => {
    const resolved = await resolveLoaderSentinels(
      { minecraft: '1.20.1', fabricLoader: 'latest' },
      catalog,
    )
    expect(resolved.input.fabricLoader).toBe('0.16.14')
    expect(resolved.resolved).toEqual([{ field: 'fabricLoader', from: 'latest', version: '0.16.14' }])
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
