import type { AgentUiRequestEvent } from '@xmcl/runtime-api'
import { describe, expect, test, vi } from 'vitest'
import { requestAgentConfirmationDecision } from './confirm'
import { createAgentRendererBridgeHandler } from './rendererBridge'

vi.mock('./confirm', () => ({
  requestAgentConfirmationDecision: vi.fn().mockResolvedValue('accept'),
}))

vi.mock('./routeReturn', () => ({
  openRouteFromAgent: vi.fn(async (router: any, to: any) => {
    await router.push(to)
  }),
}))

function createMockAgentService() {
  return {
    on: vi.fn(),
    removeListener: vi.fn(),
    resolveUiRequest: vi.fn().mockResolvedValue(undefined),
  }
}

describe('Agent renderer bridge handler', () => {
  test('handles confirm requests and replies with decision', async () => {
    const agentService = createMockAgentService()
    const confirm = vi.fn().mockResolvedValue('accept')
    const handler = createAgentRendererBridgeHandler({ agentService, confirm })

    const event: AgentUiRequestEvent = {
      requestId: 'req-1',
      kind: 'confirm',
      payload: { title: 'Install mod', description: 'Install Sodium?', risk: 'low' },
    }
    await handler(event)

    expect(confirm).toHaveBeenCalledWith(event.payload, expect.any(AbortSignal))
    expect(agentService.resolveUiRequest).toHaveBeenCalledWith('req-1', 'accept')
  })

  test('defaultConfirm forwards details, confirmLabel, and allow_all decision', async () => {
    const agentService = createMockAgentService()
    vi.mocked(requestAgentConfirmationDecision).mockResolvedValueOnce('allow_all')
    const handler = createAgentRendererBridgeHandler({ agentService })

    await handler({
      requestId: 'req-details',
      kind: 'confirm',
      payload: {
        title: 'Duplicate instance',
        description: 'Duplicate "Main" to "Main Copy"?',
        details: ['Source: /instances/main', 'Target: Main Copy'],
        confirmLabel: 'Duplicate',
        risk: 'low',
      },
    })

    expect(requestAgentConfirmationDecision).toHaveBeenCalledWith(
      {
        action: 'confirm',
        title: 'Duplicate instance',
        message: 'Duplicate "Main" to "Main Copy"?',
        details: ['Source: /instances/main', 'Target: Main Copy'],
        confirmLabel: 'Duplicate',
        destructive: false,
        allowAll: true,
      },
      expect.any(AbortSignal),
    )
    expect(agentService.resolveUiRequest).toHaveBeenCalledWith('req-details', 'allow_all')
  })

  test('aborts in-flight confirmation when agent-ui-cancel fires', async () => {
    const agentService = createMockAgentService()
    let capturedSignal: AbortSignal | undefined
    const confirm = vi.fn((_payload, signal?: AbortSignal) => new Promise<'accept' | 'decline'>((resolve) => {
      capturedSignal = signal
      signal?.addEventListener('abort', () => resolve('decline'), { once: true })
    }))
    const handler = createAgentRendererBridgeHandler({ agentService, confirm })

    const pending = handler({
      requestId: 'req-cancel',
      kind: 'confirm',
      payload: { title: 'Delete instance', description: 'Confirm?', risk: 'high' },
    })

    expect(capturedSignal).toBeDefined()
    expect(capturedSignal?.aborted).toBe(false)
    handler.cancel({ requestId: 'req-cancel' })
    expect(capturedSignal?.aborted).toBe(true)

    await pending
    expect(agentService.resolveUiRequest).toHaveBeenCalledWith('req-cancel', 'decline')
  })

  test('handles navigate requests via router and replies ok', async () => {
    const agentService = createMockAgentService()
    const push = vi.fn().mockResolvedValue(undefined)
    const handler = createAgentRendererBridgeHandler({
      agentService,
      router: { push, currentRoute: { value: { fullPath: '/' } } } as any,
    })

    await handler({
      requestId: 'req-2',
      kind: 'navigate',
      payload: { path: '/mods' },
    })

    expect(push).toHaveBeenCalledWith('/mods')
    expect(agentService.resolveUiRequest).toHaveBeenCalledWith('req-2', { ok: true })
  })

  test('handles inspect-dom requests and forwards result', async () => {
    const agentService = createMockAgentService()
    const inspectDom = vi.fn().mockResolvedValue({ total: 2, elements: [] })
    const handler = createAgentRendererBridgeHandler({ agentService, inspectDom })

    await handler({
      requestId: 'req-3',
      kind: 'inspect-dom',
      payload: { op: 'query_dom', selector: '.v-btn', limit: 5 },
    })

    expect(inspectDom).toHaveBeenCalledWith(expect.objectContaining({
      action: 'query_dom',
      selector: '.v-btn',
      limit: 5,
    }))
    expect(agentService.resolveUiRequest).toHaveBeenCalledWith('req-3', { total: 2, elements: [] })
  })

  test('handles select-instance and select-account gracefully', async () => {
    const agentService = createMockAgentService()
    const selectInstance = vi.fn().mockReturnValue(true)
    const handler = createAgentRendererBridgeHandler({
      agentService,
      selectInstance,
    })

    await handler({
      requestId: 'req-4',
      kind: 'select-instance',
      payload: { path: '/instances/mc' },
    })
    expect(agentService.resolveUiRequest).toHaveBeenCalledWith('req-4', { ok: true })

    await handler({
      requestId: 'req-5',
      kind: 'select-account',
      payload: { accountId: 'acc-1' },
    })
    expect(agentService.resolveUiRequest).toHaveBeenCalledWith('req-5', { ok: false })
  })

  test('catches errors and resolves with error message so main never hangs', async () => {
    const agentService = createMockAgentService()
    const handler = createAgentRendererBridgeHandler({ agentService })

    await handler({
      requestId: 'req-err',
      kind: 'navigate',
      payload: { path: '' },
    })

    expect(agentService.resolveUiRequest).toHaveBeenCalledWith(
      'req-err',
      undefined,
      '"path" is required for navigate',
    )
  })
})
