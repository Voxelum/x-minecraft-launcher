import { describe, expect, test } from 'vitest'
import { ignoredAgentControlHost, resolveAgentControlConfig } from './agentControlConfig'

const settings = {
  agentControlEnabled: true,
  agentControlPort: 32123,
}

describe('agent control settings', () => {
  test('a non-loopback host is ignored', () => {
    const config = resolveAgentControlConfig(settings, { XMCL_AGENT_CONTROL_HOST: '0.0.0.0' })
    expect(config.host).toBe('127.0.0.1')
    expect(ignoredAgentControlHost({ XMCL_AGENT_CONTROL_HOST: '0.0.0.0' })).toBe('0.0.0.0')
    expect(config.enabledSource).toBe('setting')
    expect(config.port).toBe(32123)
  })

  test('environment enable and port override the saved setting', () => {
    const config = resolveAgentControlConfig(settings, {
      XMCL_AGENT_CONTROL_ENABLED: 'false',
      XMCL_AGENT_CONTROL_PORT: '32129',
    })
    expect(config.enabled).toBe(false)
    expect(config.enabledSource).toBe('env')
    expect(config.port).toBe(32129)
    expect(config.portSource).toBe('env')
  })

  test('localhost is accepted as the listen host', () => {
    const config = resolveAgentControlConfig(settings, { XMCL_AGENT_CONTROL_HOST: 'localhost' })
    expect(config.host).toBe('localhost')
  })
})
