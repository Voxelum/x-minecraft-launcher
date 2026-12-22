import { Socket } from 'net'
import { setTimeout as timeout } from 'timers/promises'
import {
  Agent,
  Client,
  Dispatcher,
  Pool,
  buildConnector,
  errors,
  util
} from 'undici'
import { kClients } from 'undici/lib/core/symbols'

type DispatchHandlers = Dispatcher.DispatchHandler
const { InvalidArgumentError, RequestAbortedError } = errors

// Chromium orders PAC alternatives. Never silently skip an unsupported first
// hop (e.g. SOCKS) to reach a DIRECT fallback.
export function parseSystemProxy(result: string) {
  const first = result.split(';')[0].trim()
  if (/^DIRECT$/i.test(first)) return undefined
  const match = /^(PROXY|HTTP|HTTPS)\s+([\w.-]+|\[[\da-f:]+\]):([1-9]\d{0,4})$/i.exec(first)
  if (!match || Number(match[3]) > 65535) throw new InvalidArgumentError('Unsupported system proxy route')
  return new URL(`${match[1].toUpperCase() === 'HTTPS' ? 'https' : 'http'}://${match[2]}:${match[3]}`)
}

function defaultProtocolPort(protocol: string) {
  return protocol === 'https:' ? 443 : 80
}

/**
 * Implement mutable proxy
 */
export class NetworkAgent extends Dispatcher {
  agent: Agent
  private createAgent: () => Agent

  private systemResolver?: (origin: string) => Promise<string>

  setSystemProxyResolver(resolve?: (origin: string) => Promise<string>) {
    if (resolve === this.systemResolver) return
    this.systemResolver = resolve
    this.refreshAgent()
  }

  private isProxyEnabled = false
  private proxyUri?: URL
  private proxyClient?: Client
  private proxyHeader?: Record<string, string>

  private pConnect: buildConnector.connector
  private rConnect: buildConnector.connector
  private requestTls?: buildConnector.BuildOptions
  private proxyTls?: buildConnector.BuildOptions

  #dispatcher: Dispatcher
  #userAgent: string
  #activated = false

  async setProxy(uri?: URL, auth?: string) {
    const oldClient = this.proxyClient
    this.proxyClient = uri ? new Client(uri, { connect: this.pConnect }) : undefined
    this.proxyUri = uri
    this.proxyHeader = auth ? { 'proxy-authorization': `Basic ${auth}` } : undefined
    if (this.isProxyEnabled) this.refreshAgent()
    if (oldClient) {
      await oldClient.close()
    }
  }

  setProxyEnabled(enabled: boolean) {
    if (this.isProxyEnabled === enabled) return
    this.isProxyEnabled = enabled
    if (this.proxyClient) this.refreshAgent()
  }

  setConnectTimeout(timeout: number) {
    this.pConnect = buildConnector({ timeout, ...this.proxyTls })
    this.rConnect = buildConnector({ timeout, ...this.requestTls })
    const oldClient = this.proxyClient
    if (this.proxyUri) {
      this.proxyClient = new Client(this.proxyUri, { connect: this.pConnect })
    }
    if (oldClient) {
      oldClient.close()
    }
  }

  constructor(
    opts: {
      userAgent: string
      factory: (connect: buildConnector.connector) => Agent
      requestTls?: buildConnector.BuildOptions
      proxyTls?: buildConnector.BuildOptions
    },
    private onActivityChanged: (active: boolean) => void,
  ) {
    super()

    this.#userAgent = opts.userAgent
    this.requestTls = opts.requestTls
    this.proxyTls = opts.proxyTls

    this.pConnect = buildConnector(opts.proxyTls ?? {})
    this.rConnect = buildConnector(opts.requestTls ?? {})

    const connect = async (opts: any, callback: buildConnector.Callback) => {
      let client = this.isProxyEnabled ? this.proxyClient : undefined
      let temporary: Client | undefined
      let requestedHost = opts.host
      if (!opts.port) {
        requestedHost += `:${defaultProtocolPort(opts.protocol)}`
      }
      try {
        const resolve = this.systemResolver
        if (!client && resolve) {
          // Never send paths, query strings or request headers to PAC.
          const origin = new URL(`${opts.protocol}//${opts.host}`).origin
          const route = parseSystemProxy(await resolve(origin))
          if (resolve !== this.systemResolver) throw new RequestAbortedError('Proxy settings changed')
          if (route) {
            temporary = new Client(route, { connect: this.pConnect })
            client = temporary
          }
        }
        if (!client) return this.rConnect(opts, callback)
        const { socket, statusCode } = await client.connect({
          path: requestedHost,
          signal: opts.signal,
          headers: {
            ...(temporary ? undefined : this.proxyHeader),
            host: opts.host,
          },
        })
        if (statusCode !== 200) {
          socket.on('error', () => {}).destroy()
          callback(new RequestAbortedError('Proxy response !== 200 when HTTP Tunneling'), null)
          return
        }
        if (opts.protocol !== 'https:') {
          callback(null, socket as Socket)
          return
        }
        const servername = opts.servername
        this.rConnect(
          {
            ...opts,
            servername,
            httpSocket: socket,
          },
          callback,
        )
      } catch (err) {
        callback(err as Error, null)
      } finally {
        void temporary?.close().catch(() => {})
      }
    }

    this.createAgent = () => {
      const agent = opts.factory(connect as any)
      agent.on('connect', () => {
        if (agent === this.agent && !this.#activated) {
          this.#activated = true
          this.onActivityChanged(true)
        }
      })
      agent.on('drain', (url) => {
        setTimeout(() => {
          if (agent === this.agent) this.#cleanup(url)
        }, 60_000).unref()
      })
      return agent
    }
    this.agent = this.createAgent()
    this.#dispatcher = this.agent
  }

  private refreshAgent() {
    // Existing keep-alive sockets retain their original route. Drain them
    // without interrupting downloads, and submit new requests to fresh pools.
    const previous = this.agent
    this.agent = this.createAgent()
    this.#dispatcher = this.agent
    void previous.close().catch(() => {})
  }

  #cleanup(url: URL) {
    const clients = this.getClients()
    const dispatcher = clients.get(url.origin)?.dispatcher
    if (dispatcher instanceof Pool) {
      const stats = dispatcher?.stats
      if (
        !stats?.connected &&
        !stats?.pending &&
        !stats?.running &&
        !stats?.queued &&
        !stats?.free
      ) {
        dispatcher?.close()
        clients.delete(url.origin)
      }
    } else {
      // @ts-ignore
      const running = dispatcher?.[kRunning]

      if (typeof running === 'number' && running === 0) {
        dispatcher?.close()
        clients.delete(url.origin)
      }
    }
    if (clients.size === 0 && this.#activated) {
      this.#activated = false
      this.onActivityChanged(false)
    }
  }

  async destroyClient(origin: string) {
    const clients = this.getClients()
    const client = clients.get(origin)
    await Promise.race([
      client?.dispatcher?.close().then(() => true),
      timeout(500).then(() => false),
    ]).then((closed) => {
      if (!closed) return client?.dispatcher?.destroy()
    })
    clients.delete(origin)
  }

  getClients() {
    // @ts-ignore
    const clients = this.agent[kClients] as Map<string, { dispatcher: Dispatcher }>
    if (clients.size === 0 && this.#activated) {
      this.#activated = false
      this.onActivityChanged(false)
    }
    return clients
  }

  async close() {
    await Promise.all([
      this.proxyClient?.close(),
      this.agent.close(),
    ])
  }

  dispatch(opts: Agent.DispatchOptions, handler: DispatchHandlers) {
    // const { host } = new URL(opts.origin as string)
    const headers = opts.headers
      ? opts.headers instanceof Array
        ? util.parseHeaders(opts.headers as any)
        : (opts.headers as any)
      : {}
    if (!headers['user-agent']) {
      headers['user-agent'] = this.#userAgent
    }

    throwIfProxyAuthIsSent(headers)

    return this.#dispatcher.dispatch(
      {
        ...opts,
        // OS/PAC rules can change without a settings event. In system mode
        // retire each HTTP/1 socket after its response so even same-origin
        // requests must resolve again before sending any bytes.
        reset: this.systemResolver && !this.isProxyEnabled ? true : opts.reset,
        method: opts.method,
        headers,
      },
      handler,
    )
  }
}

/**
 * Previous versions of ProxyAgent suggests the Proxy-Authorization in request headers
 * Nevertheless, it was changed and to avoid a security vulnerability by end users
 * this check was created.
 * It should be removed in the next major version for performance reasons
 */
function throwIfProxyAuthIsSent(headers: Record<string, any>) {
  const existProxyAuth =
    headers && Object.keys(headers).find((key) => key.toLowerCase() === 'proxy-authorization')
  if (existProxyAuth) {
    throw new InvalidArgumentError('Proxy-Authorization should be sent in ProxyAgent constructor')
  }
}
