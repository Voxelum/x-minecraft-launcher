import {
  asInstanceId,
  type AgentConversationKey,
  type AgentRunStreamEvent,
  type AgentUiConfirmPayload,
  type LlmAssistantMessage,
  type LlmModelConfig,
  type LlmRequestContext,
  type LlmStreamOptions,
} from '@xmcl/runtime-api'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { LauncherPort } from '../agentControl/port'
import type { ControlDeps } from '../agentControl/registry'
import { TaskBook } from '../agentControl/tasks'
import { AgentArtifactStore } from './artifacts'
import { AgentDocumentStore } from './documents'
import { AgentHistoryStore } from './history'
import { AgentPassiveEventBuffer } from './passiveEvents'
import { AgentRendererBridge } from './rendererBridge'
import { AgentRunManager } from './runner'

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
    usage: { input: 100, output: 20, cacheRead: 0, cacheWrite: 0, totalTokens: 120 },
    stopReason,
    timestamp: Date.now(),
  }
}

describe('AgentRunManager', () => {
  let rootDir: string
  let instanceDir: string
  let key: AgentConversationKey

  beforeEach(async () => {
    rootDir = await mkdtemp(join(tmpdir(), 'xmcl-runner-'))
    instanceDir = join(rootDir, 'instance')
    await mkdir(join(instanceDir, 'config'), { recursive: true })
    await writeFile(join(instanceDir, 'config', 'a.txt'), 'a=1\n', 'utf8')
    await writeFile(join(instanceDir, 'config', 'b.txt'), 'b=1\n', 'utf8')
    key = { agentId: 'launcher', scope: instanceDir }
  })

  afterEach(async () => {
    await rm(rootDir, { recursive: true, force: true })
  })

  function createManager(options: {
    streamFn: (model: LlmModelConfig, context: LlmRequestContext, opts?: LlmStreamOptions) => Promise<LlmAssistantMessage>
    onConfirm?: (payload: AgentUiConfirmPayload) => Promise<'accept' | 'allow_all' | 'decline'>
  }) {
    const history = new AgentHistoryStore(join(rootDir, 'history'), () => {})
    const artifacts = new AgentArtifactStore(join(rootDir, 'artifacts'))
    const documents = new AgentDocumentStore(join(rootDir, 'docs'))
    const passiveEvents = new AgentPassiveEventBuffer()
    const rendererBridge = new AgentRendererBridge(() => {})
    const confirmSpy = vi.spyOn(rendererBridge, 'confirm').mockImplementation(async (payload) => {
      return options.onConfirm ? options.onConfirm(payload) : 'accept'
    })

    const port: LauncherPort = {
      listInstances: vi.fn(async () => [{
        id: asInstanceId(instanceDir),
        name: 'Test',
        minecraft: '1.21.1',
        fabricLoader: '',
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
      installStatus: vi.fn(async () => ({ pending: [], removed: [] } as any)),
      searchModrinth: vi.fn(),
      listModrinthVersions: vi.fn(),
      searchCurseforge: vi.fn(),
      listCurseforgeFiles: vi.fn(),
      launch: vi.fn(),
      stopProcess: vi.fn(),
      diagnoseMods: vi.fn(),
    } as unknown as LauncherPort

    const controlDeps: ControlDeps = {
      port,
      tasks: new TaskBook(),
      changesRoot: join(rootDir, 'changes'),
      signal: new AbortController().signal,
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
        endpoint: 'http://localhost:11434/v1',
        model: 'test-model',
        apiKey: 'local',
      }),
      getControlDeps: async () => controlDeps,
      emitEvent: (evt) => events.push(evt),
      streamFn: options.streamFn,
    })

    return { manager, events, history, confirmSpy }
  }

  async function waitForComplete(manager: AgentRunManager, k: AgentConversationKey) {
    for (let i = 0; i < 100; i++) {
      if (!manager.getRunState(k).running) return
      await new Promise(r => setTimeout(r, 10))
    }
    throw new Error('Timed out waiting for run to complete')
  }

  test('streams events, executes tools, and persists history', async () => {
    let callCount = 0
    const { manager, events, history } = createManager({
      streamFn: async (model, _ctx, opts) => {
        callCount += 1
        if (callCount === 1) {
          return makeAssistantMessage(model, [{
            type: 'toolCall',
            id: 'tc-1',
            name: 'read',
            arguments: { path: 'v:instances' },
          }], 'toolUse')
        }
        const partial = makeAssistantMessage(model, [{ type: 'text', text: 'Done!' }])
        opts?.onUpdate?.(partial)
        return partial
      },
    })

    const { runId } = await manager.startRun({
      key,
      input: 'List my instances',
      locale: 'en',
    })
    expect(runId).toBeTruthy()
    await waitForComplete(manager, key)

    const types = events.map(e => e.type)
    expect(types).toContain('state')
    expect(types).toContain('tool_start')
    expect(types).toContain('tool_end')
    expect(types).toContain('message_delta')
    expect(types).toContain('message_end')
    expect(types).toContain('complete')

    const conv = await history.load(key)
    expect(conv.messages.some(m => m.role === 'user' && m.content === 'List my instances')).toBe(true)
    expect(conv.messages.some(m => m.role === 'assistant' && m.content === 'Done!')).toBe(true)
  })

  test('per-run allow_all auto-approves medium-risk tools but still prompts for high-risk tools', async () => {
    let turn = 0
    const { manager, confirmSpy } = createManager({
      onConfirm: async (payload) => {
        if (payload.risk === 'medium') return 'allow_all'
        return 'decline'
      },
      streamFn: async (model) => {
        turn += 1
        if (turn === 1) {
          return makeAssistantMessage(model, [{
            type: 'toolCall',
            id: 'tc-w1',
            name: 'write',
            arguments: { path: 'config/a.txt', content: 'a=2\n' },
          }], 'toolUse')
        }
        if (turn === 2) {
          return makeAssistantMessage(model, [{
            type: 'toolCall',
            id: 'tc-w2',
            name: 'write',
            arguments: { path: 'config/b.txt', content: 'b=2\n' },
          }], 'toolUse')
        }
        if (turn === 3) {
          return makeAssistantMessage(model, [{
            type: 'toolCall',
            id: 'tc-del',
            name: 'invoke_tool',
            arguments: { name: 'instances_delete', args: { instanceId: instanceDir } },
          }], 'toolUse')
        }
        return makeAssistantMessage(model, [{ type: 'text', text: 'Finished' }])
      },
    })

    await manager.startRun({ key, input: 'Update configs and delete', locale: 'en' })
    await waitForComplete(manager, key)

    // Called twice: once for first medium-risk write (returned allow_all),
    // skipped for second medium-risk write, and called again for high-risk instances_delete!
    expect(confirmSpy).toHaveBeenCalledTimes(2)
    expect(confirmSpy.mock.calls[0]![0].risk).toBe('medium')
    expect(confirmSpy.mock.calls[1]![0].risk).toBe('high')
  })

  test('abortRun cancels an in-flight run cleanly', async () => {
    const { manager, events } = createManager({
      streamFn: async (model, _ctx, opts) => {
        return new Promise((resolve) => {
          opts?.signal?.addEventListener('abort', () => {
            resolve(makeAssistantMessage(model, [], 'aborted'))
          }, { once: true })
        })
      },
    })

    const { runId } = await manager.startRun({ key, input: 'Slow task', locale: 'en' })
    expect(manager.getRunState(key)).toEqual({ running: true, runId })

    await manager.abortRun(runId)
    await waitForComplete(manager, key)

    expect(manager.getRunState(key)).toEqual({ running: false })
    expect(events.some(e => e.type === 'complete' && e.state === 'aborted')).toBe(true)
  })

  test('refreshes single-use DPoP authorization headers on every LLM turn in multi-turn builtin runs', async () => {
    let dpopSeq = 0
    const seenDpop: string[] = []
    let callCount = 0

    const history = new AgentHistoryStore(join(rootDir, 'history-dpop'), () => {})
    const artifacts = new AgentArtifactStore(join(rootDir, 'artifacts-dpop'))
    const documents = new AgentDocumentStore(join(rootDir, 'docs-dpop'), () => {})
    const rendererBridge = new AgentRendererBridge(() => {})
    const passiveEvents = new AgentPassiveEventBuffer()

    const port = {
      listInstances: vi.fn(async () => [{
        id: instanceDir,
        name: 'Test',
        minecraft: '1.21.1',
        fabricLoader: '0.16.0',
        forge: '',
        quiltLoader: '',
        neoForged: '',
        version: '',
      }]),
      instanceRoot: vi.fn(() => instanceDir),
    } as unknown as LauncherPort

    const events: AgentRunStreamEvent[] = []
    const manager = new AgentRunManager({
      history,
      artifacts,
      documents,
      rendererBridge,
      passiveEvents,
      resolveProvider: async () => ({ mode: 'builtin' }),
      resolveXmclAuth: vi.fn(async () => ({
        accessToken: 'tok-123',
        accountId: 'acct-1',
        tokenType: 'DPoP' as const,
        dpopProof: `proof-${++dpopSeq}`,
      })),
      getBuiltinOrigin: async () => 'https://api-staging.xmcl.app',
      getControlDeps: async () => ({
        port,
        tasks: new TaskBook(),
        changesRoot: join(rootDir, 'changes-dpop'),
        signal: new AbortController().signal,
      }),
      emitEvent: (evt) => events.push(evt),
      streamFn: async (model) => {
        seenDpop.push(model.headers?.DPoP ?? '')
        callCount += 1
        if (callCount === 1) {
          return makeAssistantMessage(model, [{
            type: 'toolCall',
            id: 'tc-dpop',
            name: 'read',
            arguments: { path: 'v:instances' },
          }], 'toolUse')
        }
        return makeAssistantMessage(model, [{ type: 'text', text: 'All checked.' }])
      },
    })

    await manager.startRun({ key, input: 'Check instances', locale: 'en' })
    await waitForComplete(manager, key)

    expect(seenDpop).toHaveLength(2)
    expect(seenDpop[0]).toBeTruthy()
    expect(seenDpop[1]).toBeTruthy()
    expect(seenDpop[0]).not.toBe(seenDpop[1])
  })
})
