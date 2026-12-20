import { randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage } from 'node:http'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js'
import { agentError, failure } from '@xmcl/runtime-api'
import { agentCommands } from './registry'
import type { AgentControlHost } from './session'
import type { StudioToolImageAttachment, StudioVisualToolData } from './studioCommands'

/**
 * Constant-time check of an `Authorization: Bearer <token>` header.
 */
export function isAuthorizedBearer(header: string | undefined, token: string): boolean {
  if (typeof header !== 'string') return false
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  if (!match) return false
  const given = Buffer.from(match[1])
  const expected = Buffer.from(token)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export interface AgentControlEndpoint {
  url: string
  port: number
  close(): Promise<void>
}

function readBody(request: IncomingMessage) {
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

export function createAgentMcpServer(host: AgentControlHost) {
  const server = new McpServer({ name: 'xmcl-agent-control', version: '1' })
  for (const command of agentCommands) {
    server.registerTool(
      command.name,
      {
        description: command.description,
        inputSchema: command.inputSchema,
      },
      async (args) => {
        const result = await host.call(command.name, args)
        if (result.ok && result.data && typeof result.data === 'object' && Array.isArray((result.data as StudioVisualToolData).__images)) {
          const rawData = result.data as StudioVisualToolData
          const attachments = rawData.__images as StudioToolImageAttachment[]
          const sanitizedData: Record<string, unknown> = { ...rawData }
          delete sanitizedData.__images
          const sanitizedResult = { ...result, data: sanitizedData }
          return {
            content: [
              { type: 'text' as const, text: JSON.stringify(sanitizedResult) },
              ...attachments.map(img => ({
                type: 'image' as const,
                data: img.data,
                mimeType: img.mimeType,
              })),
            ],
            structuredContent: sanitizedResult,
            isError: false,
          }
        }
        return {
          content: [{ type: 'text' as const, text: JSON.stringify(result) }],
          structuredContent: result,
          isError: !result.ok,
        }
      },
    )
  }
  return server
}

/**
 * Official MCP Streamable HTTP transport. JSON responses are enabled because
 * this server does not push. Host and Origin checks are the SDK's DNS-rebinding
 * guard. The socket itself is bound to loopback by the caller.
 */
export function startAgentControlHttp(
  host: AgentControlHost,
  options: {
    host?: string
    port?: number
    token?: string
  } = {},
): Promise<AgentControlEndpoint> {
  const sessions = new Map<string, StreamableHTTPServerTransport>()
  const hostname = options.host ?? '127.0.0.1'
  const server = createServer(async (request, response) => {
    try {
      if (options.token !== undefined && !isAuthorizedBearer(request.headers.authorization, options.token)) {
        response.writeHead(401, { 'content-type': 'application/json', 'www-authenticate': 'Bearer' })
        response.end(
          JSON.stringify(failure(agentError('denied', 'A valid bearer token is required', { retryable: false }))),
        )
        return
      }
      const url = new URL(request.url ?? '/', `http://${hostname}`)
      if (url.pathname !== '/mcp') {
        response.writeHead(404, { 'content-type': 'application/json' })
        response.end(
          JSON.stringify(failure(agentError('not_found', 'Not found', { retryable: false }))),
        )
        return
      }
      const raw = request.method === 'POST' ? await readBody(request) : undefined
      const parsed = raw ? JSON.parse(raw || 'null') : undefined
      const header = request.headers['mcp-session-id']
      const sessionId = typeof header === 'string' ? header : undefined
      let transport = sessionId ? sessions.get(sessionId) : undefined
      if (!transport && request.method === 'POST' && isInitializeRequest(parsed)) {
        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          enableJsonResponse: true,
          enableDnsRebindingProtection: true,
          allowedHosts: [`${hostname}:${boundPort()}`, `localhost:${boundPort()}`],
          allowedOrigins: [`http://${hostname}:${boundPort()}`, `http://localhost:${boundPort()}`],
          onsessioninitialized: (id) => {
            if (transport) sessions.set(id, transport)
          },
          onsessionclosed: (id) => {
            sessions.delete(id)
          },
        })
        await createAgentMcpServer(host).connect(transport)
      }
      if (!transport) {
        response.writeHead(sessionId ? 404 : 400, { 'content-type': 'application/json' })
        response.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32000, message: 'MCP session was not initialized' },
          }),
        )
        return
      }
      await transport.handleRequest(request, response, parsed)
    } catch (error) {
      if (!response.headersSent) {
        response.writeHead(400, { 'content-type': 'application/json' })
        response.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: {
              code: -32700,
              message: error instanceof Error ? error.message : 'Parse error',
            },
          }),
        )
      }
    }
  })

  function boundPort() {
    const address = server.address()
    return typeof address === 'object' && address ? address.port : (options.port ?? 0)
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port ?? 0, hostname, () => {
      const port = boundPort()
      resolve({
        url: `http://${hostname}:${port}/mcp`,
        port,
        close: () =>
          new Promise((done, fail) => {
            for (const transport of sessions.values()) void transport.close()
            server.close((error) => (error ? fail(error) : done()))
          }),
      })
    })
  })
}
