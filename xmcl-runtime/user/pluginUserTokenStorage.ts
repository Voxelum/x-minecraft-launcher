import { AUTHORITY_DEV, AUTHORITY_MICROSOFT, AUTHORITY_MOJANG } from '@xmcl/runtime-api'
import { newToken } from '@xmcl/user'
import { LauncherAppPlugin } from '~/app'
import { UserTokenStorage, kUserTokenStorage } from './userTokenStore'

export const pluginUserTokenStorage: LauncherAppPlugin = (app) => {
  const cache: Record<string, string> = {}
  const getStorageKey = (url: string) => {
    if (url === AUTHORITY_DEV) return 'dev'
    if (url === AUTHORITY_MICROSOFT) return 'microsoft'
    if (url === AUTHORITY_MOJANG) return 'mojang'
    try {
      const parsed = new URL(url)
      return parsed.host
    } catch {
      return url
    }
  }
  // The built-in offline profile uses a random launch placeholder, not a
  // provider credential. It must not require a working system keychain.
  let offlinePlaceholder: string | undefined
  const storage: UserTokenStorage = {
    put: async (user, token) => {
      if (user.authority === AUTHORITY_DEV) {
        offlinePlaceholder = token || undefined
        return
      }
      await app.secretStorage.put(`xmcl/${getStorageKey(user.authority)}`, user.id, token)
      cache[`xmcl/${getStorageKey(user.authority)}/${user.id}`] = token
    },
    get: async (user) => {
      if (user.authority === AUTHORITY_DEV) return offlinePlaceholder ??= newToken()
      const cached = cache[`xmcl/${getStorageKey(user.authority)}/${user.id}`]
      if (cached) return cached
      const token = await app.secretStorage.get(`xmcl/${getStorageKey(user.authority)}`, user.id)
      if (token) {
        const isValidJWT = /^[\w-]+\.[\w-]+\.[\w-]+$/g.test(token)
        if (!isValidJWT && user.authority === AUTHORITY_MICROSOFT) {
          return undefined
        }
        cache[`xmcl/${getStorageKey(user.authority)}/${user.id}`] = token
      }
      return token || undefined
    },
  }
  app.registry.register(kUserTokenStorage, storage)
}
