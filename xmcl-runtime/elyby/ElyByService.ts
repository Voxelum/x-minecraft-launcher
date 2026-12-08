import { LibraryInfo, Version } from '@xmcl/core'
import { ElyByServiceKey, type ElyByService as IElyByService } from '@xmcl/runtime-api'
import { open, openEntryReadStream, walkEntriesGenerator } from '@xmcl/unzip'
import { createHash } from 'crypto'
import { ensureDir, readFile, readJSON, stat, writeFile, writeJSON } from 'fs-extra'
import { dirname, isAbsolute, join, relative } from 'path'
import { Writable } from 'stream'
import { pipeline } from 'stream/promises'
import { type ResourceWorker, kResourceWorker } from '~/resource'
import { AnyError } from '@xmcl/utils'
import { Inject, LauncherApp, LauncherAppKey, type PathResolver, kGameDataPath } from '../app'
import { kFlights } from '~/infra'
import {
  resolveXmclApiBaseUrl,
  XMCL_API_ENVIRONMENT_FLIGHT,
} from '~/app/xmclApiBaseUrl'
import { AbstractService, ExposeServiceKey } from '../service'

@ExposeServiceKey(ElyByServiceKey)
export class ElyByService extends AbstractService implements IElyByService {
  constructor(@Inject(LauncherAppKey) app: LauncherApp,
    @Inject(kGameDataPath) private getPath: PathResolver,
    @Inject(kResourceWorker) private resourceWorker: ResourceWorker,
  ) {
    super(app)
    this.#init().catch(e => this.warn('Failed to init elyby authlib', e))
  }

  async #init() {
    const cachePath = join(this.app.appDataPath, 'ely-authlib.cache.json')
    const content = await readJSON(cachePath, 'utf-8').catch(() => undefined)
    const etag = content?.etag
    const flights = await this.app.registry.get(kFlights).catch((): Record<string, any> => ({}))
    const apiBaseUrl = resolveXmclApiBaseUrl(
      flights.xmclApiBaseUrl,
      this,
      flights[XMCL_API_ENVIRONMENT_FLIGHT],
    )
    const resp = await this.app.fetch(`${apiBaseUrl}/elyby/authlib`, {
      headers: etag ? {
        'If-None-Match': etag,
      } : {},
    })
    if (!resp.ok) {
      return
    }
    const data = await resp.json()
    await writeJSON(cachePath, {
      etag: resp.headers.get('etag'),
      data,
    })
  }

  async #getCache() {
    const cachePath = join(this.app.appDataPath, 'ely-authlib.cache.json')
    const cache = await readJSON(cachePath, 'utf-8').then((content) => {
      return content.data
    }).catch(() => import('./cache.json'))
    return cache as Array<{
      minecraft: string
      id: string
    }>
  }

  async uncacheElyLibrary(minecraftVersion: string, exact: boolean) {
    const jsonPath = this.getAppDataPath('ely-authlib.json')
    const content: Record<string, any> = await readFile(jsonPath, 'utf-8').then(JSON.parse).catch(() => ({}))
    if (content[minecraftVersion] && !exact) {
      delete content[minecraftVersion]
    }
    await writeFile(jsonPath, JSON.stringify(content, null, 2))
  }

  async installAuthlib(minecraftVersion: string) {
    interface RecordVersion { path: string; sha1: string; version: string; deny?: boolean; exact?: boolean }

    const jsonPath = this.getAppDataPath('ely-authlib.json')

    const content: Record<string, RecordVersion> = await readFile(jsonPath, 'utf-8').then(JSON.parse).catch(() => ({}))
    const record = content[minecraftVersion]
    for (const key in content) {
      const val = content[key]
      if (isAbsolute(val.path)) {
        continue
      }
      val.path = this.getPath(val.path)
    }

    if (record) {
      const path = record.path
      const sha1 = record.sha1
      const version = record.version

      const actualSha1 = await this.resourceWorker.checksum(path, 'sha1').catch(() => '')
      if (actualSha1 === sha1) {
        const info = LibraryInfo.resolve('com.mojang:authlib:' + version + ':elyby')
        return [Version.resolveLibrary({
          name: info.name,
          downloads: {
            artifact: {
              url: '',
              path: info.path,
              sha1,
              size: (await stat(path)).size,
            },
          },
        }), !!record.exact] as const
      }
    }

    const entries = await this.#getCache()
    const primaryMinecraftVersion = minecraftVersion.split('.').slice(0, 2).join('.')
    const primaryMatched = entries.filter(e => e.minecraft.startsWith(primaryMinecraftVersion))
    const exact = primaryMatched.find(e => e.minecraft === minecraftVersion)
    const resolvedVersion = exact ||
      (primaryMatched.length > 0 ? primaryMatched[0] : undefined)

    if (!resolvedVersion) {
      return [undefined, false] as const
    }

    const url = `https://ely.by/minecraft/system/${resolvedVersion.id}.zip`
    const errors = [] as any[]
    for (let i = 0; i < 3; i++) {
      try {
        const resp = await this.app.fetch(url)
        if (!resp.ok) {
          if (resp.status === 404) {
            throw new AnyError('ElyAuthlibNotFoundError', 'Failed to download authlib', undefined, { url })
          }
          this.warn('Failed to download authlib', resp.statusText)
          continue
        }
        const buf = await resp.arrayBuffer()
        const zip = await open(Buffer.from(buf))
        for await (const e of walkEntriesGenerator(zip)) {
          if (e.fileName.endsWith('.jar')) {
            const name = e.fileName.split('/').pop()!
            const actualVersion = name.split('-')[1].split('.jar')[0]

            const stream = await openEntryReadStream(zip, e)
            const hasher = createHash('sha1')
            const info = LibraryInfo.resolve('com.mojang:authlib:' + actualVersion + ':elyby')

            const buffers: Buffer[] = []
            await pipeline(stream, new Writable({
              write(chunk, _, callback) {
                hasher.update(chunk)
                buffers.push(chunk)
                callback()
              },
            }))
            const path = this.getPath('libraries', info.path)
            await ensureDir(dirname(path))
            await writeFile(path, Buffer.concat(buffers))
            const sha1 = hasher.digest('hex')
            content[minecraftVersion] = {
              path: relative(this.getPath(), path),
              sha1,
              exact: exact === resolvedVersion,
              version: actualVersion,
            }
            await writeFile(jsonPath, JSON.stringify(content, null, 4))

            // ResolvedLibrary
            const lib = Version.resolveLibrary({
              name: info.name,
              downloads: {
                artifact: {
                  url: '',
                  path: info.path,
                  sha1,
                  size: e.uncompressedSize,
                },
              },
            })
            return [lib, !!record.exact] as const
          }
        }

        break
      } catch (e) {
        errors.push(e)
        this.warn('Failed to download authlib', e)
      }
    }

    if (errors.length > 0) {
      if (errors.length === 1) {
        throw errors[0]
      }
      throw new AggregateError(errors.flatMap(e => e instanceof AggregateError ? e.errors : e))
    }
    throw new AnyError('ElyAuthlibInstallError', 'Failed to install authlib', undefined, { url })
  }
}
