import { describe, expect, test } from 'vitest'
import { mkdtemp, writeFile, rm, unlink } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { performance } from 'perf_hooks'
import { hashAndFiletypeResource } from './hashResource'

describe('hashAndFiletypeResource', () => {
  test('hashes and detects zip filetype for large (>1.3MB) files without scanning full zip', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'xmcl-hash-test-'))
    try {
      const file = join(dir, 'large.jar')
      // Build a ~2MB buffer with valid ZIP local file header magic bytes (PK\x03\x04)
      const buf = Buffer.alloc(2 * 1024 * 1024, 0x41)
      buf[0] = 0x50
      buf[1] = 0x4b
      buf[2] = 0x03
      buf[3] = 0x04
      await writeFile(file, buf)

      const t0 = performance.now()
      const [sha1, ext] = await hashAndFiletypeResource(file, buf.length)
      const dt = performance.now() - t0

      expect(sha1).toHaveLength(40)
      expect(ext).toBe('zip')
      expect(dt).toBeLessThan(500)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test('hashes and detects png filetype for small files', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'xmcl-hash-test-'))
    try {
      const file = join(dir, 'small.png')
      const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52])
      await writeFile(file, pngHeader)

      const [sha1, ext] = await hashAndFiletypeResource(file, pngHeader.length)
      expect(sha1).toHaveLength(40)
      expect(ext).toBe('png')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
