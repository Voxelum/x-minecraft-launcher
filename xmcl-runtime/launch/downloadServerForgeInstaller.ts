import { download, type DownloadBaseOptions } from '@xmcl/file-transfer'
import type { ForgeVersion } from '@xmcl/runtime-api'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export async function downloadVerifiedServerInstaller(
  url: URL,
  expectedHost: string,
  sha1: string,
  options: DownloadBaseOptions,
): Promise<{ path: string; cleanup: () => Promise<void> }> {
  if (!/^[a-f\d]{40}$/i.test(sha1)) throw new Error('Server installer has no valid SHA-1 checksum')
  if (url.protocol !== 'https:' || url.hostname !== expectedHost || url.port || url.username || url.password) {
    throw new Error('Server installer metadata points to an unexpected host')
  }
  const directory = await mkdtemp(join(tmpdir(), 'xmcl-server-loader-'))
  const path = join(directory, 'server-installer.jar')
  const cleanup = () => rm(directory, { recursive: true, force: true })
  try {
    await download({ ...options, url: url.toString(), destination: path })
    const hash = createHash('sha1')
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    if (hash.digest('hex').toLowerCase() !== sha1.toLowerCase()) {
      throw new Error('Server installer checksum does not match the version metadata')
    }
    return { path, cleanup }
  } catch (error) {
    await cleanup()
    throw error
  }
}

export async function downloadServerForgeInstaller(
  version: ForgeVersion,
  options: DownloadBaseOptions,
): Promise<{ path: string; cleanup: () => Promise<void> }> {
  const installer = version.installer
  if (!installer?.path || !/^[a-f\d]{40}$/i.test(installer.sha1)) {
    throw new Error(`Forge ${version.version} does not have a verifiable installer in the version metadata`)
  }
  const url = new URL(installer.path.replace(/^\/?maven\//, ''), 'https://maven.minecraftforge.net/')
  return downloadVerifiedServerInstaller(url, 'maven.minecraftforge.net', installer.sha1, options)
}
