import { afterEach, describe, expect, it } from 'vitest'
import { resolveAgentControlConfig } from './agentControlConfig'
import { isAuthorizedBearer, startAgentControlHttp, type AgentControlEndpoint } from './mcpHttp'

const initializeBody = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'test', version: '1' },
  },
})

function postInitialize(endpoint: AgentControlEndpoint, authorization?: string) {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  }
  if (authorization !== undefined) headers.authorization = authorization
  return fetch(endpoint.url, { method: 'POST', headers, body: initializeBody })
}

describe('isAuthorizedBearer', () => {
  it('accepts the exact token in a Bearer header, case-insensitively for the scheme', () => {
    expect(isAuthorizedBearer('Bearer secret-token', 'secret-token')).toBe(true)
    expect(isAuthorizedBearer('bearer secret-token', 'secret-token')).toBe(true)
  })

  it('rejects a missing, malformed, or different token', () => {
    expect(isAuthorizedBearer(undefined, 'secret-token')).toBe(false)
    expect(isAuthorizedBearer('secret-token', 'secret-token')).toBe(false)
    expect(isAuthorizedBearer('Basic c2VjcmV0LXRva2Vu', 'secret-token')).toBe(false)
    expect(isAuthorizedBearer('Bearer secret-tokeN', 'secret-token')).toBe(false)
    expect(isAuthorizedBearer('Bearer secret', 'secret-token')).toBe(false)
  })
})

describe('agent control MCP bearer token', () => {
  let endpoint: AgentControlEndpoint | undefined

  afterEach(async () => {
    await endpoint?.close()
    endpoint = undefined
  })

  it('rejects requests without a token when a token is configured', async () => {
    endpoint = await startAgentControlHttp({} as any, { host: '127.0.0.1', port: 0, token: 'secret-token' })
    const response = await postInitialize(endpoint)
    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toBe('Bearer')
  })

  it('rejects a wrong token', async () => {
    endpoint = await startAgentControlHttp({} as any, { host: '127.0.0.1', port: 0, token: 'secret-token' })
    const response = await postInitialize(endpoint, 'Bearer not-the-token')
    expect(response.status).toBe(401)
  })

  it('accepts the configured token and starts an MCP session', async () => {
    endpoint = await startAgentControlHttp({} as any, { host: '127.0.0.1', port: 0, token: 'secret-token' })
    const response = await postInitialize(endpoint, 'Bearer secret-token')
    expect(response.status).toBe(200)
    expect(response.headers.get('mcp-session-id')).toBeTruthy()
  })

  it('keeps the open behaviour when no token is configured', async () => {
    endpoint = await startAgentControlHttp({} as any, { host: '127.0.0.1', port: 0 })
    const response = await postInitialize(endpoint)
    expect(response.status).toBe(200)
  })
})

describe('agent control token configuration', () => {
  const settings = { agentControlEnabled: true, agentControlPort: 0 }

  it('reads the token from XMCL_AGENT_CONTROL_TOKEN and trims it', () => {
    expect(resolveAgentControlConfig(settings, { XMCL_AGENT_CONTROL_TOKEN: '  abc  ' }).token).toBe('abc')
  })

  it('leaves the token unset when the variable is absent or blank', () => {
    expect(resolveAgentControlConfig(settings, {}).token).toBeUndefined()
    expect(resolveAgentControlConfig(settings, { XMCL_AGENT_CONTROL_TOKEN: '   ' }).token).toBeUndefined()
  })
})
