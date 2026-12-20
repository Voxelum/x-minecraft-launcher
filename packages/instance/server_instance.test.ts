import { describe, expect, it } from 'vitest'
import { createServerInstance, ServerInstanceSchema } from './server_instance'

describe('standalone server instances', () => {
  it('requires the server discriminator and retains legacy fields', () => {
    expect(ServerInstanceSchema.safeParse({ name: 'client' }).success).toBe(false)
    expect(ServerInstanceSchema.parse({
      name: 'server',
      instanceType: 'serverInstance',
      serverConfig: { motd: 'A server' },
    })).toMatchObject({ instanceType: 'serverInstance', serverConfig: { motd: 'A server' } })
  })

  it('loads server metadata into compatible launcher state without resetting timestamps', () => {
    const instance = createServerInstance({
      name: 'server',
      instanceType: 'serverInstance',
      runtime: { minecraft: '1.20.1', forge: '47.2.0' },
      java: '/java',
      creationDate: 123,
    }, () => '/server', () => '1.21', false)
    expect(instance).toMatchObject({
      path: '/server',
      instanceType: 'serverInstance',
      runtime: { minecraft: '1.20.1', forge: '47.2.0' },
      java: '/java',
      creationDate: 123,
    })
  })
})
