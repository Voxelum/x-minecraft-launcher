import { afterEach, describe, expect, test, vi } from 'vitest'
import { generateUUID } from './uuid'

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('generateUUID', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  test('uses crypto.randomUUID when available', () => {
    const mockId = '12345678-1234-4123-8123-123456789abc'
    const randomUUID = vi.fn().mockReturnValue(mockId)
    vi.stubGlobal('crypto', { randomUUID })

    expect(generateUUID()).toBe(mockId)
    expect(randomUUID).toHaveBeenCalledOnce()
  })

  test('falls back to crypto.getRandomValues when crypto.randomUUID is unavailable (non-secure http://xmcl.runtime context)', () => {
    const getRandomValues = vi.fn((arr: Uint8Array) => {
      for (let i = 0; i < arr.length; i++) {
        arr[i] = (i * 17 + 5) & 0xff
      }
      return arr
    })
    vi.stubGlobal('crypto', { getRandomValues })

    const id = generateUUID()
    expect(id).toMatch(UUID_V4_RE)
    expect(getRandomValues).toHaveBeenCalledOnce()
  })

  test('generates distinct valid v4 UUIDs via getRandomValues fallback', () => {
    const realGetRandomValues = globalThis.crypto.getRandomValues.bind(globalThis.crypto)
    vi.stubGlobal('crypto', { getRandomValues: realGetRandomValues })

    const first = generateUUID()
    const second = generateUUID()
    expect(first).toMatch(UUID_V4_RE)
    expect(second).toMatch(UUID_V4_RE)
    expect(first).not.toBe(second)
  })
})
