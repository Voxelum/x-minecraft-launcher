import { describe, expect, test, vi } from 'vitest'
import type { AgentUiRequestEvent } from '@xmcl/runtime-api'
import { AgentRendererBridge } from './rendererBridge'

describe('AgentRendererBridge', () => {
  test('resolves a pending request with the renderer result', async () => {
    const events: AgentUiRequestEvent[] = []
    const bridge = new AgentRendererBridge((event) => events.push(event))

    const promise = bridge.request<{ ok: boolean }>('navigate', { path: '/mods' })
    expect(events).toHaveLength(1)
    expect(events[0].kind).toBe('navigate')
    expect(events[0].payload).toEqual({ path: '/mods' })

    expect(bridge.resolve(events[0].requestId, { ok: true })).toBe(true)
    expect(bridge.resolve(events[0].requestId, { ok: false })).toBe(false)
    await expect(promise).resolves.toEqual({ ok: true })
  })

  test('rejects a pending request when resolved with an error', async () => {
    const events: AgentUiRequestEvent[] = []
    const bridge = new AgentRendererBridge((event) => events.push(event))

    const promise = bridge.request('navigate', { path: '/bad' })
    expect(bridge.resolve(events[0].requestId, undefined, 'Navigation failed')).toBe(true)
    await expect(promise).rejects.toThrow('Navigation failed')
  })

  test('confirm safely defaults to decline on timeout and notifies onCancel', async () => {
    vi.useFakeTimers()
    try {
      const events: AgentUiRequestEvent[] = []
      const cancelled: string[] = []
      const bridge = new AgentRendererBridge((event) => events.push(event), {
        onCancel: (requestId) => cancelled.push(requestId),
      })
      const promise = bridge.confirm({ title: 'Delete instance' }, { timeoutMs: 100 })
      vi.advanceTimersByTime(100)
      await expect(promise).resolves.toBe('decline')
      expect(cancelled).toEqual([events[0].requestId])
    } finally {
      vi.useRealTimers()
    }
  })

  test('confirm safely defaults to decline on abort and notifies onCancel', async () => {
    const events: AgentUiRequestEvent[] = []
    const cancelled: string[] = []
    const bridge = new AgentRendererBridge((event) => events.push(event), {
      onCancel: (requestId) => cancelled.push(requestId),
    })
    const controller = new AbortController()
    const promise = bridge.confirm({ title: 'Install mod', risk: 'medium' }, { signal: controller.signal })
    controller.abort()
    await expect(promise).resolves.toBe('decline')
    expect(cancelled).toEqual([events[0].requestId])
  })

  test('confirm returns accept / allow_all when resolved by renderer', async () => {
    const events: AgentUiRequestEvent[] = []
    const bridge = new AgentRendererBridge((event) => events.push(event))

    const p1 = bridge.confirm({ title: 'Action 1' })
    bridge.resolve(events[0].requestId, 'accept')
    await expect(p1).resolves.toBe('accept')

    const p2 = bridge.confirm({ title: 'Action 2' })
    bridge.resolve(events[1].requestId, 'allow_all')
    await expect(p2).resolves.toBe('allow_all')
  })

  test('navigate and inspectDom emit expected payloads and resolve', async () => {
    const events: AgentUiRequestEvent[] = []
    const bridge = new AgentRendererBridge((event) => events.push(event))

    const nav = bridge.navigate('/instances')
    expect(events[0].kind).toBe('navigate')
    expect(events[0].payload).toEqual({ path: '/instances' })
    bridge.resolve(events[0].requestId, { ok: true })
    await expect(nav).resolves.toEqual({ ok: true })

    const dom = bridge.inspectDom('query_dom', { selector: '.v-btn', limit: 5 })
    expect(events[1].kind).toBe('inspect-dom')
    expect(events[1].payload).toEqual({ op: 'query_dom', selector: '.v-btn', limit: 5 })
    bridge.resolve(events[1].requestId, { total: 1, elements: [] })
    await expect(dom).resolves.toEqual({ total: 1, elements: [] })
  })

  test('dispose rejects all pending requests and notifies onCancel', async () => {
    const events: AgentUiRequestEvent[] = []
    const cancelled: string[] = []
    const bridge = new AgentRendererBridge((event) => events.push(event), {
      onCancel: (requestId) => cancelled.push(requestId),
    })
    const p1 = bridge.navigate('/a')
    const p2 = bridge.selectInstance('/instances/foo')

    bridge.dispose()

    await expect(p1).rejects.toThrow('disposed')
    await expect(p2).rejects.toThrow('disposed')
    expect(cancelled).toEqual([events[0].requestId, events[1].requestId])
  })
})
