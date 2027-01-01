import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AgentControlStatus } from '@xmcl/runtime-api'
import type { EffectiveAgentControlConfig } from './agentControlConfig'
import { startAgentControlHttp, type AgentControlEndpoint } from './mcpHttp'
import type { LauncherPort } from './port'
import type { ControlDeps } from './registry'
import { AgentControlHost } from './session'
import type { RenderModelPreviewFn } from './studioCommands'
import { serveAgentControlStdio } from './stdio'

export const kAgentControl = Symbol('AgentControl')

/** Upper bound for closing the MCP endpoint during `silence()`. */
const ENDPOINT_CLOSE_TIMEOUT_MS = 5000

export interface AgentControlHandle {
  getStatus(config: EffectiveAgentControlConfig): Promise<AgentControlStatus>
  apply(config: EffectiveAgentControlConfig): Promise<void>
  stop(): Promise<void>
  getControlDeps(): Promise<ControlDeps>
}

export function createAgentControlRuntime(options: {
  directory: string
  logger: { log: (message: string) => void; warn: (message: string) => void; error: (error: Error) => void }
  createPort: () => Promise<LauncherPort>
  renderModelPreview?: RenderModelPreviewFn
  stdio?: { input: NodeJS.ReadableStream; output: NodeJS.WritableStream }
}): AgentControlHandle {
  let endpoint: AgentControlEndpoint | undefined
  let host: AgentControlHost | undefined
  let port: LauncherPort | undefined
  let requested: { host: string; port: number } | undefined
  let stopStdio: (() => Promise<void>) | undefined
  let stdioAttached = false
  let chain = Promise.resolve()

  const endpointPath = join(options.directory, 'endpoint')

  async function ensureHost() {
    if (!port) port = await options.createPort()
    if (!host) host = new AgentControlHost(port, join(options.directory, 'changes'), options.renderModelPreview)
    return host
  }

  async function clearLegacyAuthFiles() {
    await rm(join(options.directory, 'pairing-code'), { force: true })
    await rm(join(options.directory, 'session.json'), { force: true })
  }

  async function listen(config: EffectiveAgentControlConfig) {
    await mkdir(options.directory, { recursive: true, mode: 0o700 })
    await clearLegacyAuthFiles()
    const control = await ensureHost()
    endpoint = await startAgentControlHttp(control, {
      host: config.host,
      port: config.port,
    })
    requested = { host: config.host, port: config.port }
    await writeFile(endpointPath, endpoint.url, { mode: 0o600 })
    options.logger.log(`Agent control MCP listening on ${endpoint.url}`)
    if (config.stdio && options.stdio && !stdioAttached) {
      stopStdio = await serveAgentControlStdio(control, options.stdio.input, options.stdio.output)
      stdioAttached = true
      options.logger.log('Agent control stdio transport attached')
    }
  }

  async function silence() {
    host?.abortWork()
    await stopStdio?.()
    stopStdio = undefined
    stdioAttached = false
    // Bound the wait: a wedged close must not stall the apply chain forever,
    // otherwise re-enabling agent control would need an app restart.
    await Promise.race([
      endpoint?.close(),
      new Promise<void>((done) => {
        setTimeout(done, ENDPOINT_CLOSE_TIMEOUT_MS).unref()
      }),
    ])
    endpoint = undefined
    requested = undefined
    await rm(endpointPath, { force: true })
  }

  async function applyNow(config: EffectiveAgentControlConfig) {
    if (!config.enabled) {
      await silence()
      return
    }
    if (endpoint && requested && requested.host === config.host && requested.port === config.port) return
    await silence()
    await listen(config)
  }

  function enqueue(work: () => Promise<void>) {
    const run = chain.then(work, work)
    chain = run.then(() => undefined, () => undefined)
    return run
  }

  return {
    apply(config) {
      return enqueue(() => applyNow(config))
    },
    async stop() {
      await enqueue(() => silence())
    },
    async getStatus(config) {
      return {
        enabled: config.enabled,
        enabledSource: config.enabledSource,
        listening: !!endpoint,
        host: config.host,
        port: endpoint?.port ?? config.port,
        portSource: config.portSource,
        endpoint: endpoint?.url ?? '',
      }
    },
    async getControlDeps() {
      const control = await ensureHost()
      return control.getDeps()
    },
  }
}
