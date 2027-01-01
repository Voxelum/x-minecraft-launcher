import { createHash } from 'node:crypto'
import { access, writeFile } from 'node:fs/promises'
import { download } from '@xmcl/file-transfer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { downloadServerLoaderInstaller } from './downloadServerLoaderInstaller'

vi.mock('@xmcl/file-transfer', () => ({ download: vi.fn() }))

describe('downloadServerLoaderInstaller', () => {
  const contents = 'installer'
  const sha1 = createHash('sha1').update(contents).digest('hex')
  const fabricUrl = 'https://maven.fabricmc.net/net/fabricmc/fabric-installer/1/fabric-installer-1.jar'
  const quiltUrl = 'https://maven.quiltmc.org/repository/release/org/quiltmc/quilt-installer/1/quilt-installer-1.jar'

  beforeEach(() => {
    vi.mocked(download).mockReset()
    vi.mocked(download).mockImplementation(async options => { await writeFile(options.destination, contents) })
  })

  it.each(['fabric', 'quilt', 'neoforge'] as const)('verifies and downloads the official %s installer', async type => {
    const fetcher = vi.fn<typeof fetch>(async url => {
      const path = String(url)
      if (path === 'https://meta.fabricmc.net/v2/versions/installer') {
        return Response.json([{ url: fabricUrl, stable: true }])
      }
      if (path === 'https://meta.quiltmc.org/v3/versions/installer') {
        return Response.json([{ url: quiltUrl, hashes: { sha1 } }])
      }
      if (path.endsWith('.sha1')) return new Response(sha1)
      throw new Error(`Unexpected request: ${path}`)
    })
    const result = await downloadServerLoaderInstaller(type, '21.1.219', fetcher, {})
    await result.cleanup()
    await expect(access(result.path)).rejects.toThrow()
    expect(download).toHaveBeenCalledOnce()
    const downloaded = vi.mocked(download).mock.calls[0][0].url
    expect(downloaded).toBe(type === 'fabric' ? fabricUrl : type === 'quilt' ? quiltUrl : 'https://maven.neoforged.net/releases/net/neoforged/neoforge/21.1.219/neoforge-21.1.219-installer.jar')
  })

  it('rejects an untrusted Fabric metadata URL before requesting its checksum', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json([{ url: 'https://example.com/a.jar', stable: true }]))
    await expect(downloadServerLoaderInstaller('fabric', '1', fetcher, {})).rejects.toThrow('unexpected host')
    expect(fetcher).toHaveBeenCalledOnce()
    expect(download).not.toHaveBeenCalled()
  })

  it('rejects failed checksum responses and invalid NeoForge versions', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('', { status: 404 }))
    await expect(downloadServerLoaderInstaller('neoforge', '21.1.219', fetcher, {})).rejects.toThrow('HTTP 404')
    await expect(downloadServerLoaderInstaller('neoforge', '../bad', fetcher, {})).rejects.toThrow('Invalid NeoForge')
    expect(download).not.toHaveBeenCalled()
  })
})
