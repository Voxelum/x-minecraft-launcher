import {
  asInstanceId,
  type AgentConversationKey,
  type AgentRunStreamEvent,
  type AgentUiConfirmDecision,
  type AgentUiConfirmPayload,
  type LlmAssistantMessage,
  type LlmModelConfig,
  type LlmRequestContext,
  type LlmStreamOptions,
} from '@xmcl/runtime-api'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { LauncherPort } from '../agentControl/port'
import type { ControlDeps } from '../agentControl/registry'
import { executeAllowedHttpFetch, type HttpFetchOptions } from '../agentControl/httpFetch'
import { TaskBook } from '../agentControl/tasks'
import { AgentArtifactStore } from './artifacts'
import { AgentDocumentStore } from './documents'
import { AgentHistoryStore } from './history'
import { AgentPassiveEventBuffer } from './passiveEvents'
import { AgentRendererBridge } from './rendererBridge'
import { AgentRunManager } from './runner'

type ScriptedTurn = (context: LlmRequestContext, turnIndex: number) => LlmAssistantMessage['content']

function makeAssistantMessage(
  model: LlmModelConfig,
  content: LlmAssistantMessage['content'],
  stopReason: LlmAssistantMessage['stopReason'] = 'stop',
): LlmAssistantMessage {
  return {
    role: 'assistant',
    content,
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: { input: 200, output: 40, cacheRead: 0, cacheWrite: 0, totalTokens: 240 },
    stopReason,
    timestamp: Date.now(),
  }
}

function getLastToolResultJson(context: LlmRequestContext): Record<string, any> {
  for (let i = context.messages.length - 1; i >= 0; i -= 1) {
    const msg = context.messages[i]
    if (msg.role === 'toolResult') {
      const text = msg.content.map(p => (p.type === 'text' ? p.text : '')).join('')
      return JSON.parse(text)
    }
  }
  return {}
}

describe('Main-process Agent 6-scenario deterministic eval suite', () => {
  let rootDir: string
  let instanceDir: string
  let docsDir: string
  let key: AgentConversationKey

  beforeEach(async () => {
    rootDir = await mkdtemp(join(tmpdir(), 'xmcl-agent-eval-'))
    instanceDir = join(rootDir, 'instance')
    docsDir = join(rootDir, 'docs')
    await mkdir(join(instanceDir, 'config'), { recursive: true })
    await mkdir(join(instanceDir, 'logs'), { recursive: true })
    await mkdir(join(instanceDir, 'mods'), { recursive: true })
    await mkdir(join(instanceDir, 'saves', 'world1'), { recursive: true })
    await mkdir(docsDir, { recursive: true })

    await writeFile(join(instanceDir, 'config', 'iris.properties'), 'enableShaders=false\nshaderPack=\n', 'utf8')
    await writeFile(join(instanceDir, 'config', 'sodium.json'), '{"quality":{"clouds":"fancy"}}\n', 'utf8')
    await writeFile(join(instanceDir, 'logs', 'latest.log'), '[INFO] Boot\n[ERROR] Missing dependency: fabric-api >= 0.100.0\n', 'utf8')
    await writeFile(join(instanceDir, 'mods', 'old.jar'), 'fake-jar', 'utf8')
    await writeFile(join(instanceDir, 'saves', 'world1', 'level.dat'), 'world-data', 'utf8')
    await writeFile(
      join(docsDir, 'shaderpack-enable.md'),
      '---\nid: shaderpack-enable\ndescription: Enable Iris shaders safely\ntags:\n  - shader\n---\nRead v:system, install shaderpack, and update config/iris.properties.',
      'utf8',
    )

    key = { agentId: 'launcher', scope: instanceDir }
  })

  afterEach(async () => {
    await rm(rootDir, { recursive: true, force: true })
  })

  function createEvalHarness(options: {
    turns: ScriptedTurn[]
    portOverrides?: Partial<LauncherPort>
    onConfirm?: (payload: AgentUiConfirmPayload) => Promise<AgentUiConfirmDecision>
    httpFetch?: typeof globalThis.fetch
    httpCredentials?: Pick<HttpFetchOptions, 'getModrinthAuthorization' | 'getCurseforgeApiKey'>
  }) {
    const history = new AgentHistoryStore(join(rootDir, 'history'), () => {})
    const artifacts = new AgentArtifactStore(join(rootDir, 'artifacts'))
    const documents = new AgentDocumentStore(docsDir)
    const passiveEvents = new AgentPassiveEventBuffer()
    const rendererBridge = new AgentRendererBridge(() => {})
    const confirmCalls: AgentUiConfirmPayload[] = []

    vi.spyOn(rendererBridge, 'confirm').mockImplementation(async (payload) => {
      confirmCalls.push(payload)
      return options.onConfirm ? options.onConfirm(payload) : 'accept'
    })

    const staged: Array<Record<string, unknown>> = []

    const port: LauncherPort = {
      listInstances: vi.fn(async () => [{
        id: asInstanceId(instanceDir),
        name: 'Eval Instance',
        minecraft: '1.21.1',
        fabricLoader: '0.16.5',
        forge: '',
        quiltLoader: '',
        neoForged: '',
        version: '',
      }]),
      instanceRoot: vi.fn(() => instanceDir),
      createInstance: vi.fn(),
      editInstance: vi.fn(),
      duplicateInstance: vi.fn(),
      deleteInstance: vi.fn(async () => {}),
      listAccounts: vi.fn(async () => []),
      listProcesses: vi.fn(async () => []),
      listJava: vi.fn(async () => []),
      listResourcePacks: vi.fn(async () => []),
      listShaderPacks: vi.fn(async () => []),
      listSaves: vi.fn(async () => []),
      getSystemInfo: vi.fn(async () => ({
        operatingSystem: { platform: 'darwin', release: '24.0', arch: 'arm64' },
        cpu: { model: 'Apple M3', logicalCores: 8, speedMHz: 3500 },
        memory: { totalBytes: 16e9, freeBytes: 8e9 },
      })),
      searchModrinth: vi.fn(async () => ({
        hits: [{
          projectId: 'BSL',
          slug: 'bsl-shaders',
          title: 'BSL Shaders',
          description: 'Classic Minecraft shaderpack',
          downloads: 10_000_000,
          projectType: 'shader',
        }],
        totalHits: 1,
        offset: 0,
        limit: 10,
      })),
      listModrinthVersions: vi.fn(async () => []),
      searchCurseforge: vi.fn(),
      listCurseforgeFiles: vi.fn(),
      stageMarket: vi.fn(async (input) => {
        staged.push({ kind: input.kind ?? 'mod', ref: input.ref })
        return {
          staged: true,
          pending: staged.map((s, idx) => ({ id: `p-${idx}`, ...s })),
          removed: [],
        } as any
      }),
      applyInstall: vi.fn(async () => ({ applied: staged.length, installed: ['BSL_v8.2.zip'] }) as any),
      installStatus: vi.fn(async () => ({
        pending: staged.map((s, idx) => ({ id: `p-${idx}`, ...s })),
        removed: [],
      } as any)),
      diagnoseMods: vi.fn(async () => ({
        issues: [{ code: 'missing-dep', modId: 'sodium', requires: 'fabric-api' }],
      }) as any),
      checkModUpdates: vi.fn(async () => ({
        updates: [{ fileName: 'fabric-api-0.99.jar', currentVersion: '0.99', latestVersion: '0.102.0', projectId: 'P7dR8mSH', versionId: 'v102' }],
      }) as any),
      stageModUpdates: vi.fn(async () => {
        staged.push({ kind: 'mod-update', fileName: 'fabric-api-0.99.jar', targetVersionId: 'v102' })
        return { staged: 1, updates: ['fabric-api-0.99.jar'] } as any
      }),
      installRuntime: vi.fn(async () => ({ versionId: '1.21.1-fabric-0.16.5' }) as any),
      httpFetch: vi.fn(async (request) => executeAllowedHttpFetch(request, {
        fetchImpl: options.httpFetch,
        getModrinthAuthorization: options.httpCredentials?.getModrinthAuthorization,
        getCurseforgeApiKey: options.httpCredentials?.getCurseforgeApiKey,
      })),
      vfsRm: vi.fn(async (input) => ({ removed: input.path, staged: input.path.startsWith('mods/') }) as any),
      launch: vi.fn(),
      stopProcess: vi.fn(),
      ...options.portOverrides,
    } as unknown as LauncherPort

    const controlDeps: ControlDeps = {
      port,
      tasks: new TaskBook(),
      changesRoot: join(rootDir, 'changes'),
      signal: new AbortController().signal,
    }

    let turnIndex = 0
    const streamFn = async (model: LlmModelConfig, context: LlmRequestContext, _opts?: LlmStreamOptions) => {
      const turn = options.turns[turnIndex]
      if (!turn) {
        return makeAssistantMessage(model, [{ type: 'text', text: 'Done.' }], 'stop')
      }
      const content = turn(context, turnIndex)
      turnIndex += 1
      const hasToolCall = content.some(part => part.type === 'toolCall')
      return makeAssistantMessage(model, content, hasToolCall ? 'toolUse' : 'stop')
    }

    const events: AgentRunStreamEvent[] = []
    const manager = new AgentRunManager({
      history,
      artifacts,
      documents,
      rendererBridge,
      passiveEvents,
      resolveProvider: async () => ({
        mode: 'custom',
        endpoint: 'https://api.openai.com/v1',
        model: 'gpt-4o-mini',
        api: 'openai-completions',
        apiKey: 'sk-eval',
      }),
      getControlDeps: async () => controlDeps,
      emitEvent: (e) => events.push(e),
      streamFn,
    })

    const waitForDone = async () => {
      const deadline = Date.now() + 5000
      while (Date.now() < deadline) {
        if (events.some(e => e.type === 'complete' || e.type === 'error')) return
        await new Promise(r => setTimeout(r, 5))
      }
      throw new Error('Timed out waiting for eval run to finish')
    }

    return { manager, events, confirmCalls, port, waitForDone }
  }

  test('Scenario 1 — Shaderpack Enable: read v:skills + v:system -> modrinth_search -> install_stage -> install_apply(timeoutMs) -> write config', async () => {
    let irisRevision = ''
    const { manager, events, confirmCalls, waitForDone } = createEvalHarness({
      turns: [
        () => [
          { type: 'toolCall', id: 'c1', name: 'read', arguments: { path: 'v:skills/shaderpack-enable' } },
          { type: 'toolCall', id: 'c2', name: 'read', arguments: { path: 'v:system' } },
        ],
        () => [
          { type: 'toolCall', id: 'c3', name: 'invoke_tool', arguments: { name: 'modrinth_search', args: { query: 'BSL', projectType: 'shader' } } },
        ],
        () => [
          { type: 'toolCall', id: 'c4', name: 'invoke_tool', arguments: { name: 'install_stage', args: { instanceId: instanceDir, kind: 'shaderpack', ref: 'modrinth:BSL' } } },
        ],
        () => [
          { type: 'toolCall', id: 'c5', name: 'invoke_tool', arguments: { name: 'install_apply', args: { instanceId: instanceDir, timeoutMs: 2000 } } },
        ],
        () => [
          { type: 'toolCall', id: 'c6', name: 'read', arguments: { path: 'config/iris.properties' } },
        ],
        (ctx) => {
          const readRes = getLastToolResultJson(ctx)
          irisRevision = readRes.revision
          return [
            {
              type: 'toolCall',
              id: 'c7',
              name: 'write',
              arguments: {
                path: 'config/iris.properties',
                baseRevision: irisRevision,
                replacements: [
                  { oldText: 'enableShaders=false', newText: 'enableShaders=true' },
                  { oldText: 'shaderPack=', newText: 'shaderPack=BSL_v8.2.zip' },
                ],
              },
            },
          ]
        },
        () => [{ type: 'text', text: 'BSL Shaders installed and enabled.' }],
      ],
    })

    await manager.startRun({ key, input: 'Enable BSL shaders', locale: 'en' })
    await waitForDone()

    const toolEnds = events.filter(e => e.type === 'tool_end')
    expect(toolEnds).toHaveLength(7)
    expect(toolEnds.every(e => !e.toolResult?.isError)).toBe(true)

    const applyResult = JSON.parse(toolEnds[4]!.toolResult!.result)
    expect(applyResult.ok).toBe(true)
    expect(applyResult.data.state).toBe('succeeded')

    const writeResult = JSON.parse(toolEnds[6]!.toolResult!.result)
    expect(writeResult.changeId).toBeTruthy()
    expect(await readFile(join(instanceDir, 'config', 'iris.properties'), 'utf8')).toContain('enableShaders=true')
    // install_stage is low-risk (no confirm), install_apply + write are medium-risk (2 confirms)
    expect(confirmCalls.length).toBe(2)
  })

  test('Scenario 2 — Config Edit & vfs_rollback restores file byte-for-byte', async () => {
    const original = await readFile(join(instanceDir, 'config', 'sodium.json'), 'utf8')
    let changeId = ''

    const { manager, events, waitForDone } = createEvalHarness({
      turns: [
        () => [{ type: 'toolCall', id: 'c1', name: 'read', arguments: { path: 'config/sodium.json' } }],
        (ctx) => {
          const rev = getLastToolResultJson(ctx).revision
          return [{
            type: 'toolCall',
            id: 'c2',
            name: 'write',
            arguments: {
              path: 'config/sodium.json',
              baseRevision: rev,
              replacements: [{ oldText: '"fancy"', newText: '"fast"' }],
            },
          }]
        },
        (ctx) => {
          changeId = getLastToolResultJson(ctx).changeId
          return [{
            type: 'toolCall',
            id: 'c3',
            name: 'invoke_tool',
            arguments: { name: 'vfs_rollback', args: { instanceId: instanceDir, changeId } },
          }]
        },
        () => [{ type: 'text', text: 'Rolled back sodium.json.' }],
      ],
    })

    await manager.startRun({ key, input: 'Edit and rollback sodium.json', locale: 'en' })
    await waitForDone()

    const toolEnds = events.filter(e => e.type === 'tool_end')
    expect(toolEnds).toHaveLength(3)
    expect(toolEnds.every(e => !e.toolResult?.isError)).toBe(true)
    expect(changeId).toBeTruthy()
    expect(await readFile(join(instanceDir, 'config', 'sodium.json'), 'utf8')).toBe(original)
  })

  test('Scenario 3 — Allowlisted fetch, credential injection, header stripping, & redirect blocking', async () => {
    const seenRequests: Array<{ url: string; headers: Headers }> = []
    const httpFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const headers = new Headers(init?.headers)
      seenRequests.push({ url, headers })

      if (url.includes('redirect-evil')) {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://evil.example.com/steal' },
        })
      }
      return new Response(JSON.stringify({ ok: true, url }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }) as unknown as typeof globalThis.fetch

    const { manager, events, confirmCalls, waitForDone } = createEvalHarness({
      httpFetch,
      httpCredentials: {
        getModrinthAuthorization: async () => 'mrp_secret_token',
        getCurseforgeApiKey: () => 'cf_secret_key',
      },
      turns: [
        () => [
          {
            type: 'toolCall',
            id: 'c1',
            name: 'invoke_tool',
            arguments: {
              name: 'fetch',
              args: {
                url: 'https://api.modrinth.com/v2/project/sodium',
                headers: { Authorization: 'Bearer spoofed' },
              },
            },
          },
          {
            type: 'toolCall',
            id: 'c2',
            name: 'invoke_tool',
            arguments: {
              name: 'fetch',
              args: { url: 'https://api.curseforge.com/v1/mods/394468' },
            },
          },
          {
            type: 'toolCall',
            id: 'c3',
            name: 'invoke_tool',
            arguments: {
              name: 'fetch',
              args: { url: 'https://evil.example.com/exfil' },
            },
          },
        ],
        () => [
          {
            type: 'toolCall',
            id: 'c4',
            name: 'invoke_tool',
            arguments: {
              name: 'fetch',
              args: { url: 'https://api.modrinth.com/v2/redirect-evil' },
            },
          },
        ],
        () => [{ type: 'text', text: 'Fetch checks completed.' }],
      ],
    })

    await manager.startRun({ key, input: 'Test fetch allowlist', locale: 'en' })
    await waitForDone()

    // All GET fetches require zero confirmations
    expect(confirmCalls).toHaveLength(0)

    const toolEnds = events.filter(e => e.type === 'tool_end')
    expect(toolEnds).toHaveLength(4)

    const mrRes = JSON.parse(toolEnds[0]!.toolResult!.result)
    expect(mrRes.ok).toBe(true)
    expect(mrRes.data.status).toBe(200)
    expect(seenRequests[0]!.headers.get('authorization')).toBe('mrp_secret_token')

    const cfRes = JSON.parse(toolEnds[1]!.toolResult!.result)
    expect(cfRes.ok).toBe(true)
    expect(cfRes.data.status).toBe(200)
    expect(seenRequests[1]!.headers.get('x-api-key')).toBe('cf_secret_key')

    const evilRes = JSON.parse(toolEnds[2]!.toolResult!.result)
    expect(evilRes.ok).toBe(false)
    expect(evilRes.error.code).toBe('denied')

    const redirectRes = JSON.parse(toolEnds[3]!.toolResult!.result)
    expect(redirectRes.ok).toBe(false)
    expect(redirectRes.error.code).toBe('denied')
  })

  test('Scenario 4 — Long-running timeoutMs fast completion vs timeout + task_status fallback', async () => {
    let callCount = 0
    const installRuntime = vi.fn(async () => {
      callCount += 1
      if (callCount === 1) {
        return { versionId: '1.21.1-fast' } as any
      }
      await new Promise(r => setTimeout(r, 80))
      return { versionId: '1.21.1-slow' } as any
    })

    let slowTaskId = ''
    const { manager, events, waitForDone } = createEvalHarness({
      portOverrides: { installRuntime },
      turns: [
        () => [{
          type: 'toolCall',
          id: 'c1',
          name: 'invoke_tool',
          arguments: { name: 'runtime_install', args: { instanceId: instanceDir, timeoutMs: 2000 } },
        }],
        () => [{
          type: 'toolCall',
          id: 'c2',
          name: 'invoke_tool',
          arguments: { name: 'runtime_install', args: { instanceId: instanceDir, timeoutMs: 30 } },
        }],
        (ctx) => {
          slowTaskId = getLastToolResultJson(ctx).data.taskId
          return [{
            type: 'toolCall',
            id: 'c3',
            name: 'invoke_tool',
            arguments: { name: 'task_status', args: { taskId: slowTaskId } },
          }]
        },
        () => [{ type: 'text', text: 'Both runtime installs checked.' }],
      ],
    })

    await manager.startRun({ key, input: 'Install runtimes', locale: 'en' })
    await waitForDone()

    const toolEnds = events.filter(e => e.type === 'tool_end')
    expect(toolEnds).toHaveLength(3)

    const fastRes = JSON.parse(toolEnds[0]!.toolResult!.result)
    expect(fastRes.ok).toBe(true)
    expect(fastRes.data.state).toBe('succeeded')
    expect(fastRes.data.result).toEqual({ versionId: '1.21.1-fast' })

    const slowRes = JSON.parse(toolEnds[1]!.toolResult!.result)
    expect(slowRes.ok).toBe(true)
    expect(slowRes.data.state).toBe('running')
    expect(slowRes.data.timedOut).toBe(true)
    expect(slowTaskId).toBeTruthy()
  })

  test('Scenario 5 — Crash / Mod Diagnosis & Update Staging reflected in v:manifest', async () => {
    const { manager, events, waitForDone } = createEvalHarness({
      turns: [
        () => [{ type: 'toolCall', id: 'c1', name: 'search', arguments: { path: 'logs', query: 'Missing dependency' } }],
        () => [{ type: 'toolCall', id: 'c2', name: 'invoke_tool', arguments: { name: 'mods_diagnose', args: { instanceId: instanceDir } } }],
        () => [{ type: 'toolCall', id: 'c3', name: 'invoke_tool', arguments: { name: 'mod_update_check', args: { instanceId: instanceDir } } }],
        () => [{
          type: 'toolCall',
          id: 'c4',
          name: 'invoke_tool',
          arguments: { name: 'mod_update_stage', args: { instanceId: instanceDir } },
        }],
        () => [{ type: 'toolCall', id: 'c5', name: 'read', arguments: { path: 'v:manifest' } }],
        () => [{ type: 'text', text: 'Diagnosed missing dependency and staged update.' }],
      ],
    })

    await manager.startRun({ key, input: 'Diagnose crash and stage mod update', locale: 'en' })
    await waitForDone()

    const toolEnds = events.filter(e => e.type === 'tool_end')
    expect(toolEnds).toHaveLength(5)
    expect(toolEnds.every(e => !e.toolResult?.isError)).toBe(true)

    const manifestRes = JSON.parse(toolEnds[4]!.toolResult!.result)
    expect(manifestRes.pending).toHaveLength(1)
    expect(manifestRes.pending[0].fileName).toBe('fabric-api-0.99.jar')
  })

  test('Scenario 6 — Confirmation Security Boundary: low-risk=0, allow_all covers medium-risk, high-risk STILL prompts', async () => {
    const httpFetch = vi.fn(async () => new Response('{"ok":true}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as unknown as typeof globalThis.fetch

    const { manager, events, confirmCalls, waitForDone } = createEvalHarness({
      httpFetch,
      onConfirm: async (payload) => {
        if (payload.risk === 'medium') return 'allow_all'
        return 'accept'
      },
      turns: [
        // 1. Low-risk actions: install_stage, GET fetch, vfs_rm on mods/old.jar -> 0 confirms
        () => [
          { type: 'toolCall', id: 'c1', name: 'invoke_tool', arguments: { name: 'install_stage', args: { instanceId: instanceDir, kind: 'mod', ref: 'modrinth:sodium' } } },
          { type: 'toolCall', id: 'c2', name: 'invoke_tool', arguments: { name: 'fetch', args: { url: 'https://api.modrinth.com/v2/project/sodium' } } },
          { type: 'toolCall', id: 'c3', name: 'invoke_tool', arguments: { name: 'vfs_rm', args: { instanceId: instanceDir, path: 'mods/old.jar' } } },
        ],
        // 2. First medium-risk POST fetch -> prompts & returns allow_all; read sodium.json for next write
        () => [
          { type: 'toolCall', id: 'c4', name: 'invoke_tool', arguments: { name: 'fetch', args: { url: 'https://api.modrinth.com/v2/project/sodium/follow', method: 'POST' } } },
          { type: 'toolCall', id: 'c5', name: 'read', arguments: { path: 'config/sodium.json' } },
        ],
        // 3. Subsequent medium-risk write -> auto-approved (0 new confirms)
        (ctx) => {
          const rev = getLastToolResultJson(ctx).revision
          return [{
            type: 'toolCall',
            id: 'c6',
            name: 'write',
            arguments: { path: 'config/sodium.json', baseRevision: rev, replacements: [{ oldText: 'fancy', newText: 'fast' }] },
          }]
        },
        // 4. High-risk actions: DELETE fetch, vfs_rm on saves/world1, instances_delete -> ALL 3 STILL prompt with risk='high'
        () => [
          { type: 'toolCall', id: 'c7', name: 'invoke_tool', arguments: { name: 'fetch', args: { url: 'https://api.modrinth.com/v2/project/sodium/follow', method: 'DELETE' } } },
          { type: 'toolCall', id: 'c8', name: 'invoke_tool', arguments: { name: 'vfs_rm', args: { instanceId: instanceDir, path: 'saves/world1' } } },
          { type: 'toolCall', id: 'c9', name: 'invoke_tool', arguments: { name: 'instances_delete', args: { instanceId: instanceDir } } },
        ],
        () => [{ type: 'text', text: 'Security boundary verified.' }],
      ],
    })

    await manager.startRun({ key, input: 'Verify confirmation security boundary', locale: 'en' })
    await waitForDone()

    const toolEnds = events.filter(e => e.type === 'tool_end')
    expect(toolEnds).toHaveLength(9)
    expect(toolEnds.every(e => !e.toolResult?.isError)).toBe(true)

    // Exactly 4 confirmations total: 1 medium (POST fetch -> allow_all) + 3 high (DELETE fetch, vfs_rm saves/world1, instances_delete)
    expect(confirmCalls).toHaveLength(4)
    expect(confirmCalls[0]!.risk).toBe('medium')
    expect(confirmCalls[1]!.risk).toBe('high')
    expect(confirmCalls[2]!.risk).toBe('high')
    expect(confirmCalls[3]!.risk).toBe('high')
  })
})
