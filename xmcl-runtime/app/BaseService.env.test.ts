import { describe, expect, test, vi } from 'vitest'
import { BaseService } from './BaseService'

describe('BaseService.getEnvironment', () => {
  test('falls back to gpu=false when host.getGPUInfo rejects', async () => {
    const service = Object.create(BaseService.prototype) as BaseService
    Object.assign(service, {
      app: {
        platform: { os: 'windows', arch: 'x64', osRelease: '10.0.22631' },
        env: 'raw',
        version: '0.75.0',
        build: 1582,
        systemLocale: 'en-US',
        registry: {
          get: vi.fn(async () => ({ inside: false })),
        },
        host: {
          getGPUInfo: vi.fn(async () => {
            throw new Error('GPU access not allowed. Reason: GPU access is disabled due to frequent crashes.')
          }),
        },
      },
    })

    const env = await service.getEnvironment()
    expect(env.gpu).toBe(false)
  })
})
