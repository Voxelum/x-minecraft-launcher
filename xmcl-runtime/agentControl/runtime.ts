import { access, chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { asInstanceId, type AgentControlStatus } from '@xmcl/runtime-api'
import type { EffectiveAgentControlConfig } from './agentControlConfig'
import { startAgentControlHttp, type AgentControlEndpoint } from './mcpHttp'
import type { LauncherPort } from './port'
import { AgentControlHost, type SessionSnapshot } from './session'
import { serveAgentControlStdio } from './stdio'

export const kAgentControl = Symbol('AgentControl')

export interface AgentControlHandle {
  getStatus(config: EffectiveAgentControlConfig): Promise<AgentControlStatus>
  revokeSession(config: EffectiveAgentControlConfig): Promise<void>
  apply(config: EffectiveAgentControlConfig): Promise<void>
  stop(): Promise<void>
}

export function createAgentControlRuntime(options: {
  directory: string
  logger: { log: (message: string) => void; warn: (message: string) => void; error: (error: Error) => void }
  createPort: () => Promise<LauncherPort>
  stdio?: { input: NodeJS.ReadableStream; output: NodeJS.WritableStream }
}): AgentControlHandle {
  let endpoint: AgentControlEndpoint | undefined
  let host: AgentControlHost | undefined
  let port: LauncherPort | undefined
  let requested: { host: string; port: number } | undefined
  let stopStdio: (() => Promise<void>) | undefined
  let stdioAttached = false
  let chain = Promise.resolve()

  const sessionPath = join(options.directory, 'session.json')
  const codePath = join(options.directory, 'pairing-code')
  const endpointPath = join(options.directory, 'endpoint')

  async function ensureHost() {
    if (!port) port = await options.createPort()
    if (!host) host = new AgentControlHost(port, join(options.directory, 'changes'))
    return host
  }

  async function persist(snapshot: SessionSnapshot | undefined) {
    if (!snapshot) {
      await rm(sessionPath, { force: true })
      return
    }
    await writeFile(sessionPath, JSON.stringify(snapshot), { mode: 0o600 })
    await chmod(sessionPath, 0o600)
  }

  async function writeCode(control: AgentControlHost, config: EffectiveAgentControlConfig) {
    const code = control.issuePairingCode({
      allowNewInstances: config.allowNewInstances,
      writableRoots: config.writableRoots,
      instanceIds: config.instanceIds?.map((id) => asInstanceId(id)),
    })
    await writeFile(codePath, code, { mode: 0o600 })
    await chmod(codePath, 0o600)
    options.logger.log(`Agent control pairing code written to ${codePath}`)
  }

  async function restoreOrPair(control: AgentControlHost, config: EffectiveAgentControlConfig) {
    const saved = await readFile(sessionPath, 'utf8').catch(() => undefined)
    if (saved) {
      control.restore(JSON.parse(saved) as SessionSnapshot)
      control.updateGrant({
        allowNewInstances: config.allowNewInstances,
        writableRoots: [...config.writableRoots],
        instanceIds: config.instanceIds,
      })
      await persist(control.exportSnapshot())
      await rm(codePath, { force: true })
      return
    }
    if (control.getPhase().status === 'paired') return
    await writeCode(control, config)
  }

  async function listen(config: EffectiveAgentControlConfig) {
    await mkdir(options.directory, { recursive: true, mode: 0o700 })
    const control = await ensureHost()
    await restoreOrPair(control, config)
    endpoint = await startAgentControlHttp(control, {
      host: config.host,
      port: config.port,
      onSession: async (snapshot) => {
        await persist(snapshot)
        if (snapshot) await rm(codePath, { force: true })
      },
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
    await stopStdio?.()
    stopStdio = undefined
    stdioAttached = false
    await endpoint?.close()
    endpoint = undefined
    requested = undefined
    await rm(endpointPath, { force: true })
  }

  async function applyNow(config: EffectiveAgentControlConfig) {
    if (!config.enabled) {
      await silence()
      return
    }
    if (endpoint && requested && requested.host === config.host && requested.port === config.port) {
      const control = await ensureHost()
      const changed = control.updateGrant({
        allowNewInstances: config.allowNewInstances,
        writableRoots: [...config.writableRoots],
        instanceIds: config.instanceIds,
      })
      if (changed) await persist(control.exportSnapshot())
      return
    }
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
    async revokeSession(config) {
      await enqueue(async () => {
        const control = host ?? await ensureHost().catch(() => undefined)
        if (control) {
          if (control.getPhase().status === 'paired') control.revoke()
          control.reopenForPairing()
        }
        await persist(undefined)
        if (config.enabled && endpoint && control) await writeCode(control, config)
        else await rm(codePath, { force: true })
      })
    },
    async getStatus(config) {
      const present = await access(codePath).then(() => true, () => false)
      const phase = host?.getPhase().status
      const grant = phase === 'paired' && host ? host.exportSnapshot()?.grant : undefined
      return {
        enabled: config.enabled,
        enabledSource: config.enabledSource,
        listening: !!endpoint,
        host: config.host,
        port: endpoint?.port ?? config.port,
        portSource: config.portSource,
        endpoint: endpoint?.url ?? '',
        pairingCodePath: codePath,
        pairingCodePresent: present,
        session: phase ?? 'none',
        grant: grant
          ? {
              instanceIds: [...grant.instanceIds],
              allowNewInstances: grant.allowNewInstances,
              writableRoots: [...grant.writableRoots],
            }
          : null,
      }
    },
  }
}
