import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, test } from 'vitest'
import { AGENT_CONTROL_DENYLIST, asInstanceId, type InstanceId } from '@xmcl/runtime-api'
import { startAgentControlHttp } from './mcpHttp'
import type { LauncherPort } from './port'
import { AgentControlHost } from './session'
import { serveAgentControlStdio } from './stdio'

class FixturePort implements LauncherPort {
  launchDelay = 0
  holdRuntime = false
  readonly instances = new Map<string, string>()
  readonly staged = new Map<string, string[]>()
  readonly stagedBytes = new Map<string, string>()
  readonly processes = new Map<string, Array<{ pid: number; side: string; ready: boolean }>>()
  readonly sentinel = 'sentinel-token'

  constructor(readonly directory: string) {}

  async listInstances() {
    return [...this.instances].map(([id, name]) => ({
      id: asInstanceId(id),
      name,
      minecraft: '',
      fabricLoader: '',
      forge: '',
      quiltLoader: '',
      neoForged: '',
      version: '',
    }))
  }

  instanceRoot(id: InstanceId) {
    return this.instances.has(id) ? id : undefined
  }

  async createInstance(input: {
    name: string
    minecraft?: string
    fabricLoader?: string
    forge?: string
    quiltLoader?: string
    neoForged?: string
  }) {
    const path = await mkdtemp(join(this.directory, 'instance-'))
    for (const folder of [
      'config',
      'kubejs/server_scripts',
      'defaultconfigs',
      'scripts',
      'mods',
      'logs',
    ]) {
      await mkdir(join(path, folder), { recursive: true })
    }
    this.instances.set(path, input.name)
    return {
      id: asInstanceId(path),
      name: input.name,
      minecraft: input.minecraft ?? '',
      fabricLoader: input.fabricLoader ?? '',
      forge: input.forge ?? '',
      quiltLoader: input.quiltLoader ?? '',
      neoForged: input.neoForged ?? '',
      version: '',
    }
  }

  async deleteInstance(id: InstanceId, _deleteFiles = true) {
    this.instances.delete(id)
    await rm(id, { recursive: true, force: true })
  }

  async listAccounts() {
    return [
      {
        id: 'OFFLINE',
        username: 'XmclIsolated',
        authority: 'x://dev',
        profileId: 'profile',
        profileName: 'XmclIsolated',
        launchWillUse: true,
      },
    ]
  }

  async searchModrinth(input: { query: string }) {
    const hit = input.query.toLowerCase().includes('kubejs')
    return {
      query: input.query,
      context: { minecraft: '1.20.1', loaders: ['fabric'] },
      total: hit ? 1 : 0,
      hits: hit
        ? [
            {
              projectId: 'umyGl7zF',
              slug: 'kubejs',
              title: 'KubeJS',
              description: 'fixture',
              projectType: 'mod',
              best: {
                versionId: 'Pu0Ygbq6',
                versionNumber: '2001.6.5-build.26+fabric',
                gameVersions: ['1.20.1'],
                loaders: ['fabric'],
                ref: 'modrinth:umyGl7zF@Pu0Ygbq6',
              },
            },
          ]
        : [],
    }
  }

  async listModrinthVersions(input: { project: string }) {
    return {
      project: input.project,
      context: { minecraft: '1.20.1', loaders: ['fabric'] },
      versions: [
        {
          versionId: 'Pu0Ygbq6',
          versionNumber: '2001.6.5-build.26+fabric',
          gameVersions: ['1.20.1'],
          loaders: ['fabric'],
          ref: `modrinth:${input.project}@Pu0Ygbq6`,
        },
      ],
    }
  }

  planMarket() {
    return Promise.resolve({
      provider: 'other' as const,
      context: { minecraft: '', loaders: [] as string[] },
      root: null,
      dependencies: [],
      blocked: [
        {
          code: 'unresolved' as const,
          message: 'The fixture does not query a mod provider.',
        },
      ],
      truncated: false,
      limitation: 'The fixture does not query a mod provider.',
      install: [],
    })
  }

  async stageMarket(input: { instanceId: InstanceId; ref: string }) {
    const files = [`mods/${input.ref.replace(/[^a-z0-9._-]+/gi, '_')}.txt`]
    this.staged.set(input.instanceId, files)
    this.stagedBytes.set(input.instanceId, `staged:${input.ref}`)
    return { staged: true, policy: 'required' as const, files, plan: await this.planMarket() }
  }

  async installStatus(instanceId: InstanceId) {
    const files = this.staged.get(instanceId) ?? []
    return { pending: files.length > 0, files, oldFiles: [] }
  }

  async applyInstall(instanceId: InstanceId, signal: AbortSignal) {
    if (signal.aborted) throw Object.assign(new Error('task cancelled'), { code: 'task_cancelled', effect: 'none' })
    const files = this.staged.get(instanceId) ?? []
    for (const file of files) {
      await mkdir(join(instanceId, 'mods'), { recursive: true })
      await writeFile(join(instanceId, file), this.stagedBytes.get(instanceId) ?? '')
    }
    this.staged.set(instanceId, [])
    return { applied: files.length }
  }

  async importModpack(modpackPath: string) {
    await readFile(modpackPath)
    const created = await this.createInstance({ name: 'Imported' })
    await writeFile(join(created.id, 'config', 'imported.txt'), 'imported')
    return { instanceId: created.id }
  }

  async installRuntime(instanceId: InstanceId, signal: AbortSignal) {
    if (signal.aborted) throw new Error('task cancelled')
    if (this.holdRuntime) {
      const partial = join(instanceId, 'partial-download.txt')
      await writeFile(partial, 'partial')
      const cancelled = Object.assign(new Error('task cancelled'), {
        code: 'task_cancelled',
        effect: 'partial',
      })
      if (signal.aborted) throw cancelled
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 2000)
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer)
            reject(cancelled)
          },
          { once: true },
        )
      })
    }
    await writeFile(join(instanceId, 'runtime.txt'), '1.21.1')
    return { version: '1.21.1', side: 'client' as const }
  }

  async launch(instanceId: InstanceId, signal: AbortSignal) {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, this.launchDelay)
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer)
          reject(Object.assign(new Error('task cancelled'), { code: 'task_cancelled', effect: 'none' }))
        },
        { once: true },
      )
    })
    const processes = this.processes.get(instanceId) ?? []
    processes.push({ pid: 4242, side: 'client', ready: true })
    this.processes.set(instanceId, processes)
    return { pid: 4242 }
  }

  async listProcesses(instanceId: InstanceId) {
    return (this.processes.get(instanceId) ?? []).map((process) => ({
      ...process,
      phase: process.ready ? ('window-ready' as const) : ('running' as const),
      logUpdated: false,
    }))
  }

  async stopProcess(instanceId: InstanceId, pid: number) {
    const processes = (this.processes.get(instanceId) ?? []).filter(
      (process) => process.pid !== pid,
    )
    this.processes.set(instanceId, processes)
  }

  async readLog(instanceId: InstanceId, name: string) {
    try {
      return { exists: true, content: await readFile(join(instanceId, 'logs', name), 'utf8') }
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        return { exists: false, content: '' }
      }
      throw error
    }
  }
}

let directory = ''
let endpoint: { url: string; close(): Promise<void> } | undefined
let client: Client | undefined

afterEach(async () => {
  await client?.close().catch(() => undefined)
  client = undefined
  await endpoint?.close()
  endpoint = undefined
  if (directory) await rm(directory, { recursive: true, force: true })
})

async function boot() {
  directory = await mkdtemp(join(tmpdir(), 'xmcl-mcp-'))
  const port = new FixturePort(directory)
  // Destructive tools ask the launcher user. This test stands in for a user who accepts.
  const host = new AgentControlHost(port, join(directory, 'changes'), undefined, async () => 'accept')
  endpoint = await startAgentControlHttp(host)
  const origin = new URL(endpoint.url).origin
  client = new Client({ name: 'xmcl-agent-control-test', version: '0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(endpoint.url), {
      requestInit: { headers: { origin } },
    }),
  )
  return { port, token: '', session: 'sdk', host }
}

async function tool(
  _token: string,
  _session: string,
  name: string,
  args: Record<string, unknown> = {},
) {
  const result = await client!.callTool({ name, arguments: args })
  const content = Array.isArray(result.content) ? result.content : []
  const text =
    content.find((item: { type?: string; text?: string }) => item.type === 'text')?.text ?? ''
  if (!text.trim().startsWith('{')) {
    return {
      isError: true,
      text,
      data: undefined,
      error: { code: 'validation', message: text },
      raw: text,
    }
  }
  const structured = (result.structuredContent ?? JSON.parse(text)) as {
    ok: boolean
    data?: any
    error?: any
  }
  return {
    isError: Boolean(result.isError),
    text,
    data: structured.ok ? structured.data : undefined,
    error: structured.ok ? undefined : structured.error,
    raw: text,
  }
}

async function poll(token: string, session: string, taskId: string) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const status = await tool(token, session, 'task_status', { taskId })
    if (status.data?.state && status.data.state !== 'running') return status.data
    await new Promise((resolve) => setTimeout(resolve, 15))
  }
  throw new Error(`task ${taskId} stayed running`)
}

describe('MCP agent control loop', () => {
  test('tools/list schemas name the real fields and invalid input names the mistake', async () => {
    const { token, session } = await boot()
    const listed = await client!.listTools()
    const byName = new Map(listed.tools.map((entry) => [entry.name, entry.inputSchema]))
    const create = byName.get('instances_create') as {
      properties?: Record<string, { description?: string }>
      additionalProperties?: unknown
    }
    expect(create.properties?.minecraft?.description).toMatch(/1\.20\.1/)
    expect(create.properties?.fabricLoader?.description).toMatch(/0\.16\.14/)
    expect(create.properties?.fabricLoader?.description).toMatch(/latest/)
    expect(create.additionalProperties).toBe(false)
    const write = byName.get('vfs_write') as { properties?: Record<string, { description?: string }> }
    expect(write.properties?.kind?.description).toMatch(/content/)
    expect(write.properties?.expectedHash?.description).toMatch(/null/)
    expect(write.properties?.replacements?.description).toMatch(/match/)
    const plan = byName.get('install_plan') as { properties?: Record<string, { description?: string }> }
    expect(plan.properties?.ref?.description).toMatch(/modrinth_search/)
    expect(byName.get('modrinth_search')).toMatchObject({
      properties: { query: expect.any(Object) },
    })
    expect(byName.get('accounts_list')).toMatchObject({ type: 'object', additionalProperties: false })
    for (const tool of listed.tools) {
      const schema = tool.inputSchema as { type?: string; properties?: object; additionalProperties?: unknown }
      expect(schema.type).toBe('object')
      expect(schema.additionalProperties).not.toEqual({})
      if (
        ![
          'capabilities',
          'instances_list',
          'accounts_list',
          'java_list',
          'custom_css_get',
          'system_info',
          'versions_list',
          'dedicated_server_catalog',
          'dedicated_server_list',
          'multiplayer_status',
        ].includes(tool.name)
      ) {
        expect(Object.keys(schema.properties ?? {}).length).toBeGreaterThan(0)
      }
    }

    const guessed = await tool(token, session, 'instances_create', {
      name: 'Guess',
      version: '1.20.1',
      loader: 'fabric',
    })
    expect(guessed.error.code).toBe('validation')
    expect(guessed.error.message).toMatch(/unrecognized field "version"/)
    expect(guessed.error.message).toMatch(/minecraft/)
    expect(guessed.error.message).toMatch(/unrecognized field "loader"/)
    expect(guessed.error.message).toMatch(/fabricLoader/)
    const wrongType = await tool(token, session, 'instances_create', {
      name: 'Guess',
      fabricLoader: true,
    })
    expect(wrongType.error.message).toMatch(/fabricLoader/)
    expect(wrongType.error.message).toMatch(/expected string, received boolean/)
    expect(wrongType.error.message).not.toMatch(/name is required/)

    const created = await tool(token, session, 'instances_create', {
      name: 'Schema',
      minecraft: '1.20.1',
      fabricLoader: '0.16.14',
    })
    const instanceId = created.data.id as string
    const badSide = await tool(token, session, 'runtime_install', { instanceId, side: 'both' })
    expect(badSide.error.message).toMatch(/side/)
    expect(badSide.error.message).not.toMatch(/instanceId: Invalid input: expected string, received undefined/)
    const processes = await tool(token, session, 'processes_list', {})
    expect(processes.error.message).toMatch(/instanceId/)
    const log = await tool(token, session, 'logs_read', { instanceId, path: 'latest.log' })
    expect(log.error.message).toMatch(/unrecognized field "path"/)
    expect(log.error.message).toMatch(/Use "name"/)
    const writeMiss = await tool(token, session, 'vfs_write', {
      instanceId,
      path: 'kubejs/startup_scripts/marker.js',
      content: 'console.info("USABILITY_MARKER_ONE")\n',
    })
    expect(writeMiss.error.message).toMatch(/kind/)
    expect(writeMiss.error.message).toMatch(/expectedHash/)
    await rm(join(instanceId, 'kubejs'), { recursive: true, force: true })
    const wrote = await tool(token, session, 'vfs_write', {
      kind: 'content',
      instanceId,
      path: 'kubejs/startup_scripts/marker.js',
      expectedHash: null,
      content: 'console.info("USABILITY_MARKER_ONE")\n',
    })
    expect(wrote.isError, wrote.raw).toBe(false)
    expect(await readFile(join(instanceId, 'kubejs/startup_scripts/marker.js'), 'utf8')).toContain(
      'USABILITY_MARKER_ONE',
    )
    const found = await tool(token, session, 'modrinth_search', { query: 'kubejs', instanceId })
    expect(found.data.hits[0].best.ref).toBe('modrinth:umyGl7zF@Pu0Ygbq6')
    const accounts = await tool(token, session, 'accounts_list', {})
    expect(accounts.data.launchWillUse).toBe('OFFLINE')
    expect(accounts.raw).not.toMatch(/accessToken|password/)
    const removed = await tool(token, session, 'instances_delete', { instanceId })
    expect(removed.data.deleted).toBe(instanceId)
    const remaining = await tool(token, session, 'instances_list', {})
    expect(remaining.data.instances).toEqual([])
  })

  test('a client using only MCP tools customizes files and controls the instance', async () => {
    const { port, token, session } = await boot()
    const listed = await client!.listTools()
    const names = listed.tools.map((entry) => entry.name)
    for (const denied of AGENT_CONTROL_DENYLIST) expect(names).not.toContain(denied)

    const created = await tool(token, session, 'instances_create', { name: 'Custom Pack' })
    expect(created.isError).toBe(false)
    const instanceId = created.data.id as string
    const staged = await tool(token, session, 'install_stage', {
      instanceId,
      ref: 'modrinth:sodium@mc1.21.1-0.6.0',
    })
    expect(staged.data.files).toEqual(['mods/modrinth_sodium_mc1.21.1-0.6.0.txt'])
    const status = await tool(token, session, 'install_status', { instanceId })
    expect(status.data.pending).toBe(true)
    const apply = await tool(token, session, 'install_apply', { instanceId })
    const applied = await poll(token, session, apply.data.taskId)
    expect(applied.state).toBe('succeeded')
    expect(
      await readFile(join(instanceId, 'mods/modrinth_sodium_mc1.21.1-0.6.0.txt'), 'utf8'),
    ).toBe('staged:modrinth:sodium@mc1.21.1-0.6.0')

    const files = [
      ['config/pack.toml', 'name = "pack"\n'],
      ['kubejs/server_scripts/recipes.js', 'ServerEvents.recipes(event => {})\n'],
      ['defaultconfigs/common.json', '{"enabled":true}\n'],
      ['scripts/start.txt', 'hello scripts\n'],
    ] as const
    for (const [path, content] of files) {
      const wrote = await tool(token, session, 'vfs_write', {
        kind: 'content',
        instanceId,
        path,
        expectedHash: null,
        content,
      })
      expect(wrote.isError, wrote.raw).toBe(false)
      const read = await tool(token, session, 'vfs_read', { instanceId, path })
      expect(read.data.content).toBe(content)
      const conflict = await tool(token, session, 'vfs_write', {
        kind: 'content',
        instanceId,
        path,
        expectedHash: 'sha256:' + '0'.repeat(64),
        content: 'nope',
        validate: 'none',
      })
      expect(conflict.isError).toBe(true)
      expect(conflict.error.code).toBe('conflict')
      expect(conflict.error.currentHash).toBe(read.data.hash)
      const edited = await tool(token, session, 'vfs_write', {
        kind: 'replacements',
        instanceId,
        path,
        expectedHash: read.data.hash,
        replacements: [{ match: content.trim().slice(0, 4), replace: 'EDIT' }],
        validate: 'none',
      })
      expect(edited.isError, edited.raw).toBe(false)
      const rolled = await tool(token, session, 'vfs_rollback', {
        instanceId,
        changeId: edited.data.changeId,
      })
      expect(rolled.isError, rolled.raw).toBe(false)
      expect(await readFile(join(instanceId, path), 'utf8')).toBe(content)
    }
    const found = await tool(token, session, 'vfs_grep', {
      instanceId,
      pattern: 'hello scripts',
      path: 'scripts',
    })
    expect(found.data.matches[0].file).toBe('scripts/start.txt')

    const runtime = await tool(token, session, 'runtime_install', { instanceId })
    expect((await poll(token, session, runtime.data.taskId)).state).toBe('succeeded')
    const launched = await tool(token, session, 'launch', { instanceId })
    const running = await poll(token, session, launched.data.taskId)
    expect(running.state).toBe('succeeded')
    expect(running.result.pid).toBe(4242)
    const processes = await tool(token, session, 'processes_list', { instanceId })
    expect(processes.data.processes).toEqual([
      { pid: 4242, side: 'client', ready: true, phase: 'window-ready', logUpdated: false },
    ])
    const stopped = await tool(token, session, 'process_stop', { instanceId, pid: 4242 })
    expect(stopped.data.stopped).toBe(4242)
    expect((await tool(token, session, 'processes_list', { instanceId })).data.processes).toEqual(
      [],
    )

    port.launchDelay = 250
    const cancelling = await tool(token, session, 'launch', { instanceId, timeoutMs: 0 })
    const cancel = await tool(token, session, 'task_cancel', { taskId: cancelling.data.taskId })
    expect(cancel.data.cancellation).toBe('requested')
    const cancelled = await poll(token, session, cancelling.data.taskId)
    expect(cancelled.state).toBe('cancelled')
    expect(cancelled.cancellation).toBe('honored')
    expect(cancelled.effect).toBe('none')

    // timeoutMs waits for fast completion in a single call and falls back to running+timedOut when exceeded
    port.launchDelay = 20
    const fastLaunch = await tool(token, session, 'launch', { instanceId, timeoutMs: 5000 })
    expect(fastLaunch.isError).toBe(false)
    expect(fastLaunch.data.state).toBe('succeeded')
    expect(fastLaunch.data.result).toBeDefined()

    port.launchDelay = 200
    const timedOutLaunch = await tool(token, session, 'launch', { instanceId, timeoutMs: 25 })
    expect(timedOutLaunch.isError).toBe(false)
    expect(timedOutLaunch.data.state).toBe('running')
    expect(timedOutLaunch.data.timedOut).toBe(true)
    const finishedAfterTimeout = await poll(token, session, timedOutLaunch.data.taskId)
    expect(finishedAfterTimeout.state).toBe('succeeded')

    const lines = Array.from({ length: 50 }, (_, index) => `line-${index}`)
    await writeFile(join(instanceId, 'logs', 'latest.log'), lines.join('\n'))
    const log = await tool(token, session, 'logs_read', {
      instanceId,
      name: 'latest.log',
      tailLines: 5,
    })
    expect(log.data.exists).toBe(true)
    expect(log.data.lines).toEqual(lines.slice(-5))
    expect(log.data.truncated).toBe(true)
    const missing = await tool(token, session, 'logs_read', { instanceId, name: 'missing.log' })
    expect(missing.data.exists).toBe(false)
    expect(missing.data.lines).toEqual([])
    expect(missing.data.returned).toBe(0)
    expect(log.raw.includes(port.sentinel)).toBe(false)

    const denied = await client!.callTool({ name: 'getOfficialUserProfile', arguments: {} })
    expect(denied.isError).toBe(true)
    expect(JSON.stringify(denied)).toMatch(/not found|denied/i)
    expect(JSON.stringify(denied)).not.toContain(port.sentinel)
  })

  test('symlink follow, path escape, and hardlink overwrite are refused or broken', async () => {
    const { token, session } = await boot()
    const created = await tool(token, session, 'instances_create', { name: 'Links' })
    const instanceId = created.data.id as string
    const outside = await mkdtemp(join(directory, 'outside-'))
    const cache = await mkdtemp(join(directory, 'cache-'))
    await writeFile(join(outside, 'secret.txt'), 'secret')
    await symlink(join(outside, 'secret.txt'), join(instanceId, 'config', 'linked.txt'))
    await writeFile(join(cache, 'shared.toml'), 'cached = true\n')
    await link(join(cache, 'shared.toml'), join(instanceId, 'config', 'shared.toml'))

    const linked = await tool(token, session, 'vfs_write', {
      kind: 'content',
      instanceId,
      path: 'config/linked.txt',
      expectedHash: null,
      content: 'pwn',
    })
    expect(linked.error.code).toBe('denied')
    expect(await readFile(join(outside, 'secret.txt'), 'utf8')).toBe('secret')
    const escape = await tool(token, session, 'vfs_write', {
      kind: 'content',
      instanceId,
      path: 'config/../../outside.txt',
      expectedHash: null,
      content: 'pwn',
      validate: 'none',
    })
    expect(escape.error.code).toBe('denied')
    const current = await tool(token, session, 'vfs_read', {
      instanceId,
      path: 'config/shared.toml',
    })
    const broken = await tool(token, session, 'vfs_write', {
      kind: 'content',
      instanceId,
      path: 'config/shared.toml',
      expectedHash: current.data.hash,
      content: 'cached = false\n',
    })
    expect(broken.isError).toBe(false)
    expect(broken.data.brokeLink).toBe(true)
    expect(await readFile(join(cache, 'shared.toml'), 'utf8')).toBe('cached = true\n')
    expect(await readFile(join(instanceId, 'config', 'shared.toml'), 'utf8')).toBe(
      'cached = false\n',
    )
  })

  test('stopping the host aborts in-flight work and leaves its partial file', async () => {
    const { port, token, session, host } = await boot()
    port.holdRuntime = true
    const created = await tool(token, session, 'instances_create', { name: 'Stop' })
    const instanceId = created.data.id as string
    const runtime = await tool(token, session, 'runtime_install', { instanceId, timeoutMs: 0 })
    await new Promise((resolve) => setTimeout(resolve, 30))
    host.abortWork()
    let done = host.tasks.poll(runtime.data.taskId)
    for (let attempt = 0; attempt < 40 && done?.state === 'running'; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 15))
      done = host.tasks.poll(runtime.data.taskId)
    }
    expect(done?.state).toBe('cancelled')
    expect(done?.cancellation).toBe('honored')
    expect(done?.effect).toBe('partial')
    expect(await readFile(join(instanceId, 'partial-download.txt'), 'utf8')).toBe('partial')
    const again = await tool(token, session, 'instances_list', {})
    expect(again.isError).toBe(false)
  })

  test('a foreign Origin is rejected before initialize', async () => {
    directory = await mkdtemp(join(tmpdir(), 'xmcl-origin-'))
    const host = new AgentControlHost(new FixturePort(directory), join(directory, 'changes'))
    endpoint = await startAgentControlHttp(host)
    const response = await fetch(endpoint.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        origin: 'https://evil.example',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'x', version: '0' },
        },
      }),
    })
    expect(response.status).toBe(403)
  })

  test('stdio initialize returns the server info without a push channel', async () => {
    directory = await mkdtemp(join(tmpdir(), 'xmcl-stdio-'))
    const host = new AgentControlHost(new FixturePort(directory), join(directory, 'changes'))
    const input = new PassThrough()
    const output = new PassThrough()
    let text = ''
    output.on('data', (chunk) => {
      text += chunk.toString()
    })
    await serveAgentControlStdio(host, input, output)
    input.write(
      `${JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'stdio-test', version: '0' },
        },
      })}\n`,
    )
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(text).toContain('xmcl-agent-control')
  })
})
