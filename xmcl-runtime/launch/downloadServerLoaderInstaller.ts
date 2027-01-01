import type { DownloadBaseOptions } from '@xmcl/file-transfer'
import { z } from 'zod'
import { downloadVerifiedServerInstaller } from './downloadServerForgeInstaller'

const fabricInstallers = z.array(z.object({ url: z.string().url(), stable: z.boolean() }))
const quiltInstallers = z.array(z.object({ url: z.string().url(), hashes: z.object({ sha1: z.string() }) }))

async function responseFor(fetcher: typeof fetch, url: string): Promise<Response> {
  const response = await fetcher(url)
  if (!response.ok) throw new Error(`Server installer metadata request failed: HTTP ${response.status} from ${url}`)
  return response
}

export async function downloadServerLoaderInstaller(
  type: 'neoforge' | 'fabric' | 'quilt',
  version: string,
  fetcher: typeof fetch,
  options: DownloadBaseOptions,
): Promise<{ path: string; cleanup: () => Promise<void> }> {
  let url: URL
  let host: string
  let checksum: string
  if (type === 'neoforge') {
    if (!/^[a-z\d.+_-]+$/i.test(version)) throw new TypeError('Invalid NeoForge version')
    host = 'maven.neoforged.net'
    url = new URL(`https://${host}/releases/net/neoforged/neoforge/${version}/neoforge-${version}-installer.jar`)
    checksum = (await (await responseFor(fetcher, `${url}.sha1`)).text()).trim().split(/\s+/)[0]
  } else if (type === 'fabric') {
    host = 'maven.fabricmc.net'
    const installers = fabricInstallers.parse(await (await responseFor(fetcher, 'https://meta.fabricmc.net/v2/versions/installer')).json())
    const installer = installers.find(entry => entry.stable)
    if (!installer) throw new Error('No stable Fabric installer is available')
    url = new URL(installer.url)
    if (url.protocol !== 'https:' || url.hostname !== host || url.port || url.username || url.password) {
      throw new Error('Fabric installer metadata points to an unexpected host')
    }
    checksum = (await (await responseFor(fetcher, `${url}.sha1`)).text()).trim().split(/\s+/)[0]
  } else {
    host = 'maven.quiltmc.org'
    const installers = quiltInstallers.parse(await (await responseFor(fetcher, 'https://meta.quiltmc.org/v3/versions/installer')).json())
    const installer = installers[0]
    if (!installer) throw new Error('No Quilt installer is available')
    url = new URL(installer.url)
    checksum = installer.hashes.sha1
  }
  return downloadVerifiedServerInstaller(url, host, checksum, options)
}
