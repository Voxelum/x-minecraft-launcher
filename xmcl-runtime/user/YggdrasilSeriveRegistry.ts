import { UserException, YggdrasilApi, YggdrasilSchema } from '@xmcl/runtime-api'
import { readJson, writeJson } from 'fs-extra'
import { join } from 'path'
import { InjectionKey, LauncherApp } from '~/app'
import { kFlights, Logger } from '~/infra'
import { loadYggdrasilApiProfile } from './user'

const BUILTIN_CLIENT = {
  'open.littleskin.cn': '393'
} as Record<string, string>

export const kYggdrasilSeriveRegistry: InjectionKey<YggdrasilSeriveRegistry> = Symbol('YggdrasilSeriveRegistry')

export class YggdrasilSeriveRegistry {
  private yggdrasilServices: YggdrasilApi[] = []

  private yggdrasilJsonPath: string

  private logger: Logger

  constructor(private app: LauncherApp) {
    this.logger = app.getLogger('YggdrasilSeriveRegistry')
    this.yggdrasilJsonPath = join(app.appDataPath, 'yggdrasil.json')

    app.protocol.registerHandler('authlib-injector', ({ request }) => this.addYggdrasilService(request.url.pathname))

    app.registry.get(kFlights).then((flights) => {
      const clients = flights['yggdrasilClients']
      if (clients && typeof clients === 'object') {
        for (const [host, clientId] of Object.entries(clients)) {
          if (typeof clientId === 'string') {
            BUILTIN_CLIENT[host] = clientId
          }
        }
      }
    })
  }

  private async getDefaultYggdrasilServices(): Promise<YggdrasilSchema> {
    const yggdrasilServices = await Promise.all([
      loadYggdrasilApiProfile('https://littleskin.cn/api/yggdrasil', this.app.fetch),
      loadYggdrasilApiProfile('https://authserver.ely.by/api/authlib-injector', this.app.fetch),
    ])
    return { yggdrasilServices }
  }

  async load() {
    let apis: YggdrasilSchema
    try {
      apis = YggdrasilSchema.parse(await readJson(this.yggdrasilJsonPath))
    } catch (e) {
      this.logger.warn('Failed to load Yggdrasil services. Falling back to defaults.', e)
      apis = await this.getDefaultYggdrasilServices()
    }
    const litteSkin = apis.yggdrasilServices.find(a => new URL(a.url).host === 'littleskin.cn')
    if (litteSkin && (!litteSkin.authlibInjector || !litteSkin.ocidConfig)) {
      apis.yggdrasilServices.splice(apis.yggdrasilServices.indexOf(litteSkin), 1)
      apis.yggdrasilServices.push(await loadYggdrasilApiProfile('https://littleskin.cn/api/yggdrasil', this.app.fetch))
    }
    const ely = apis.yggdrasilServices.find(a => new URL(a.url).host === 'authserver.ely.by')
    if (ely && !ely.authlibInjector) {
      apis.yggdrasilServices.splice(apis.yggdrasilServices.indexOf(ely), 1)
      apis.yggdrasilServices.push(await loadYggdrasilApiProfile('https://authserver.ely.by/api/authlib-injector', this.app.fetch))
    }

    this.yggdrasilServices.push(...apis.yggdrasilServices)
  }

  getYggdrasilServices(): YggdrasilApi[] {
    return this.yggdrasilServices
  }

  getClientId(authServer: string) {
    const host = new URL(authServer).host
    return BUILTIN_CLIENT[host]
  }

  async addYggdrasilService(url: string): Promise<void> {
    const parsed = parseYggdrasilServiceUrl(url)
    url = parsed.url
    const domain = parsed.host

    this.logger.log(`Add ${url} as yggdrasil (authlib-injector) api service ${domain}`)

    const api = await loadYggdrasilApiProfile(url)
    // check dup
    const existed = this.yggdrasilServices.find(a => new URL(a.url).host === new URL(url).host)
    if (existed) {
      if (existed.authlibInjector && !api.authlibInjector) {
        return
      }
      if (!existed.authlibInjector && api.authlibInjector) {
        this.yggdrasilServices = this.yggdrasilServices.filter(a => new URL(a.url).host !== new URL(url).host)
      }
    }

    this.yggdrasilServices.push(api)
    const data = YggdrasilSchema.parse({ yggdrasilServices: this.yggdrasilServices })
    await writeJson(this.yggdrasilJsonPath, data, { spaces: 2 })
  }

  async removeYggdrasilService(url: string): Promise<void> {
    this.yggdrasilServices = this.yggdrasilServices.filter(a => a.url !== url)
    const data = YggdrasilSchema.parse({ yggdrasilServices: this.yggdrasilServices })
    await writeJson(this.yggdrasilJsonPath, data, { spaces: 2 })
  }
}

export function parseYggdrasilServiceUrl(url: string) {
  try {
    const decoded = decodeURIComponent(url.replace(/^authlib-injector:/, '').replace(/^yggdrasil-server:/, ''))
    const parsed = new URL(decoded)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return { url: decoded, host: parsed.host }
  } catch {
    // Invalid input is a user-facing validation failure, not a service bug.
  }
  throw new UserException({ type: 'invalidYggdrasilServiceUrl' }, 'Invalid Yggdrasil service URL: enter an HTTP or HTTPS URL.')
}
