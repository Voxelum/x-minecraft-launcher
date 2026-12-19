import { AUTHORITY_DEV } from '@xmcl/runtime-api'
import { posix } from 'path'
import { Readable } from 'stream'
import { describe, expect, it, vi } from 'vitest'

const services = vi.hoisted(() => ({
  peer: Symbol('kPeerFacade'),
  UserService: class {},
}))

vi.mock('~/peer', () => ({ kPeerFacade: services.peer }))
vi.mock('~/user', () => ({ UserService: services.UserService }))

import { pluginYggdrasilHandler } from './pluginYggdrasilHandler'

describe('pluginYggdrasilHandler', () => {
  function setup(textures = {}) {
    const profile = {
      id: '12345678-1234-1234-1234-123456789abc',
      name: 'reter',
      textures,
    }
    const app = {
      getLogger: vi.fn(() => ({ log: vi.fn() })),
      serverPort: Promise.resolve(25555),
      registry: {
        get: vi.fn(async () => ({
          state: {
            users: {
              offline: {
                authority: AUTHORITY_DEV,
                profiles: { [profile.id]: profile },
              },
            },
          },
        })),
      },
      protocol: { registerHandler: vi.fn() },
    }
    pluginYggdrasilHandler(app as any, {} as any)
    const handler = app.protocol.registerHandler.mock.calls[0]![1]
    return { handler, profile }
  }

  it('changes the Authlib cache key when an offline skin changes and still serves the selected texture', async () => {
    const first = `http://launcher/image/${'a'.repeat(40)}`
    const second = `http://launcher/image/${'b'.repeat(40)}`
    const skin = { url: first, metadata: { model: 'slim' } }
    const { handler, profile } = setup({ SKIN: skin })
    const url = new URL(`xmcl://launcher/yggdrasil/sessionserver/session/minecraft/profile/${profile.id.replaceAll('-', '')}?unsigned=false`)

    async function getSkin() {
      const response: Record<string, any> = { headers: {} }
      await handler({ request: { method: 'GET', url, headers: {} }, response, handle: vi.fn() })
      const { properties } = JSON.parse(response.body)
      const property = properties.find((p: { name: string }) => p.name === 'textures')
      const { textures } = JSON.parse(Buffer.from(property.value, 'base64').toString())
      expect(textures.SKIN.metadata).toEqual(skin.metadata)
      return new URL(textures.SKIN.url)
    }

    const a = await getSkin()
    skin.url = second
    const b = await getSkin()
    // MinecraftProfileTexture.getHash() uses the path basename, ignoring the query.
    expect(posix.parse(b.pathname).name).not.toBe(posix.parse(a.pathname).name)
    skin.url = first
    expect((await getSkin()).pathname).toBe(a.pathname)

    const handle = vi.fn()
    await handler({ request: { method: 'GET', url: b, headers: {} }, response: { headers: {} }, handle })
    expect(handle.mock.calls[0][0].request.url.href).toBe(second)
  })

  it('returns resolved unsigned profile UUIDs from Yggdrasil endpoints', async () => {
    const { handler, profile } = setup()
    const response: Record<string, any> = { headers: {} }

    await handler({
      request: {
        method: 'GET',
        url: new URL('xmcl://launcher/yggdrasil/sessionserver/session/minecraft/hasJoined?username=reter'),
        headers: {},
      },
      response,
      handle: vi.fn(),
    })

    expect(response.status).toBe(200)
    const payload = JSON.parse(response.body)
    expect(payload).toMatchObject({
      id: '12345678123412341234123456789abc',
      name: profile.name,
    })
    const textureProperty = payload.properties.find((property: { name: string }) => property.name === 'textures')
    const textureInfo = JSON.parse(Buffer.from(textureProperty.value, 'base64').toString())
    expect(textureInfo.profileId).toBe('12345678123412341234123456789abc')
    expect(textureInfo.profileName).toBe(profile.name)

    const profileResponse: Record<string, any> = { headers: {} }
    await handler({
      request: {
        method: 'GET',
        url: new URL('xmcl://launcher/yggdrasil/sessionserver/session/minecraft/profile/12345678123412341234123456789abc?unsigned=false'),
        headers: {},
      },
      response: profileResponse,
      handle: vi.fn(),
    })

    expect(profileResponse.status).toBe(200)
    expect(JSON.parse(profileResponse.body)).toMatchObject({
      id: '12345678123412341234123456789abc',
      name: profile.name,
    })

    const joinResponse: Record<string, any> = { headers: {} }
    await handler({
      request: {
        method: 'POST',
        url: new URL('xmcl://launcher/yggdrasil/sessionserver/session/minecraft/join'),
        headers: {},
        body: Readable.from('{"accessToken":"token"}'),
      },
      response: joinResponse,
      handle: vi.fn(),
    })

    expect(joinResponse.status).toBe(240)
  })
})