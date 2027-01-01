import { createHash } from 'node:crypto'
import { access, readFile, writeFile } from 'node:fs/promises'
import type { ForgeVersion } from '@xmcl/runtime-api'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { download } from '@xmcl/file-transfer'
import { downloadServerForgeInstaller } from './downloadServerForgeInstaller'

vi.mock('@xmcl/file-transfer', () => ({ download: vi.fn() }))

describe('downloadServerForgeInstaller', () => {
  const contents = 'installer contents'
  const version: ForgeVersion = {
    mcversion: '1.12.2', version: '14.23.5.2860', type: 'common', date: '',
    installer: {
      path: 'https://maven.minecraftforge.net/net/minecraftforge/forge/installer.jar',
      sha1: createHash('sha1').update(contents).digest('hex'),
    },
  }

  beforeEach(() => {
    vi.mocked(download).mockReset()
    vi.mocked(download).mockImplementation(async options => {
      await writeFile(options.destination, contents)
    })
  })

  it('downloads and verifies only the selected Forge installer in a disposable directory', async () => {
    const result = await downloadServerForgeInstaller(version, {})
    try {
      expect(download).toHaveBeenCalledOnce()
      expect(vi.mocked(download).mock.calls[0][0].url).toBe(version.installer!.path)
      expect(await readFile(result.path, 'utf8')).toBe(contents)
    } finally {
      await result.cleanup()
    }
    await expect(access(result.path)).rejects.toThrow()
  })

  it('rejects invalid hashes and removes the downloaded file on mismatch', async () => {
    await expect(downloadServerForgeInstaller({
      ...version, installer: { ...version.installer!, sha1: '0'.repeat(40) },
    }, {})).rejects.toThrow('checksum does not match')
    const path = vi.mocked(download).mock.calls[0][0].destination
    await expect(access(path)).rejects.toThrow()
  })

  it('rejects unverifiable or unexpected installer URLs without downloading', async () => {
    await expect(downloadServerForgeInstaller({
      ...version, installer: { ...version.installer!, sha1: '' },
    }, {})).rejects.toThrow('verifiable installer')
    await expect(downloadServerForgeInstaller({
      ...version, installer: { ...version.installer!, path: 'https://example.com/installer.jar' },
    }, {})).rejects.toThrow('unexpected host')
    expect(download).not.toHaveBeenCalled()
  })
})
