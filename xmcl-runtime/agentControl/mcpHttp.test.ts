import { connect } from 'node:net'
import { afterEach, describe, expect, test } from 'vitest'
import type { AgentControlHost } from './session'
import { startAgentControlHttp, type AgentControlEndpoint } from './mcpHttp'

function stubHost() {
  return {
    abortWork: () => {},
    getDeps: async () => ({}),
    call: async () => ({ ok: true, data: null }),
  } as unknown as AgentControlHost
}

describe('agent control http endpoint close', () => {
  let endpoint: AgentControlEndpoint | undefined
  let closed = false

  afterEach(async () => {
    if (!closed) await endpoint?.close()
    endpoint = undefined
    closed = false
  })

  test('close() resolves while a client socket is held open', async () => {
    endpoint = await startAgentControlHttp(stubHost(), {})
    // MCP clients keep sockets alive; a bare `server.close()` waits for them
    // and would wedge the shutdown chain forever.
    const held = connect(endpoint.port, '127.0.0.1')
    held.on('error', () => {})
    await new Promise((resolve) => held.once('connect', resolve))
    await new Promise((resolve) => setTimeout(resolve, 50))

    const hung = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('close() hung with an open client socket')), 4000).unref()
    })
    await Promise.race([endpoint.close(), hung])
    closed = true
    held.destroy()
  }, 10000)
})