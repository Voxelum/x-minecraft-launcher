import { UserException, type UserProfile } from '@xmcl/runtime-api'
import { describe, expect, it, vi } from 'vitest'
import { parseYggdrasilServiceUrl } from '../YggdrasilSeriveRegistry'
import { YggdrasilAccountSystem } from './YggdrasilAccountSystem'

const authority = 'https://yggdrasil.example.invalid'

function setup() {
  const fetch = vi.fn<typeof globalThis.fetch>()
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const storage = { get: vi.fn().mockResolvedValue('access-token'), put: vi.fn() }
  const registry = { getYggdrasilServices: () => [] }
  const account = new YggdrasilAccountSystem({ fetch } as any, logger, 'client-token', storage as any, registry as any, {} as any)
  const user: UserProfile = {
    id: 'user', username: 'user', invalidated: false, authority, expiredAt: Date.now() + 1000,
    profiles: { player: { id: 'player', name: 'Player', textures: { SKIN: { url: 'previous-skin' } } } },
    selectedProfile: 'player',
  }
  return { account, user, storage, fetch, logger }
}

describe('Yggdrasil account refresh', () => {
  it.each([408, 429, 500])('does not confuse validation HTTP %i with invalid credentials', async (status) => {
    const { account, user, storage, fetch } = setup()
    fetch.mockResolvedValueOnce(new Response(null, { status }))
    const refresh = account.refresh(user, new AbortController().signal, {})
    await expect(refresh).rejects.toBeInstanceOf(UserException)
    await expect(refresh).rejects.toMatchObject({
      message: `Yggdrasil service could not validate the account (HTTP ${status}).`, exception: { type: 'loginGeneral' },
    })
    expect(user.invalidated).toBe(false)
    expect(storage.put).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('keeps the account and cached texture when lookup returns an upstream 500', async () => {
    const { account, user, fetch, logger } = setup()
    fetch.mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ name: 'Internal Server Error' }, { status: 500 }))
    await expect(account.refresh(user, new AbortController().signal, {})).resolves.toMatchObject({
      invalidated: false, profiles: { player: { textures: { SKIN: { url: 'previous-skin' } } } },
    })
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('HTTP 500'))
    expect(logger.error).not.toHaveBeenCalled()
  })
})

it('does not present shared MSAL error codes as Microsoft login failures for Yggdrasil OIDC users', async () => {
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const registry = { getYggdrasilServices: () => [{ url: authority, ocidConfig: { issuer: authority } }], getClientId: () => 'client-id' }
  const error = Object.assign(new Error('post_request_failed: expired_token'), { name: 'AuthError' })
  const oauth = { authenticate: vi.fn().mockRejectedValue(error) }
  const account = new YggdrasilAccountSystem({} as any, logger, 'client-token', {} as any, registry as any, oauth as any)
  await expect(account.login({ authority, username: 'player', properties: { mode: 'device' } })).rejects.toMatchObject({
    name: 'UserException', message: error.message, cause: error, exception: { type: 'loginGeneral' },
  })
})

describe('Yggdrasil service URL validation', () => {
  it.each(['not a URL', 'authlib-injector:%ZZ', 'ftp://yggdrasil.example.invalid', 'https://'])('rejects %s without exposing the URL parser failure', (input) => {
    expect(() => parseYggdrasilServiceUrl(input)).toThrow(UserException)
    expect(() => parseYggdrasilServiceUrl(input)).toThrow('Invalid Yggdrasil service URL')
  })

  it('still accepts encoded authlib-injector links and bare HTTP(S) URLs', () => {
    expect(parseYggdrasilServiceUrl(`authlib-injector:${encodeURIComponent(authority)}`)).toMatchObject({ url: authority })
    expect(parseYggdrasilServiceUrl(`yggdrasil-server:${authority}`)).toMatchObject({ url: authority })
    expect(parseYggdrasilServiceUrl(authority)).toMatchObject({ url: authority })
  })
})
