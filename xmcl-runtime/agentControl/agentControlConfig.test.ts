import { describe, expect, test } from 'vitest'
import { resolveAgentControlConfig } from './agentControlConfig'

const settings = {
  agentControlEnabled: true,
  agentControlPort: 32123,
  agentControlAllowNewInstances: true,
  agentControlWritableRoots: ['config', 'mods'],
  agentControlInstanceIds: [],
}

describe('agent control settings', () => {
  test('a non-loopback host is ignored and roots outside the grant are dropped', () => {
    const config = resolveAgentControlConfig(settings, { XMCL_AGENT_CONTROL_HOST: '0.0.0.0' })
    expect(config.host).toBe('127.0.0.1')
    expect(config.writableRoots).toEqual(['config'])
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
})
