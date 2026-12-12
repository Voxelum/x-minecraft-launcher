import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  bindInstanceFunnelFlow,
  classifyRendererErrorReason,
  clearInstanceFunnelFlow,
  createFunnelFlowId,
  getInstanceFunnelFlow,
  resetFunnelFlows,
  setFunnelTelemetryEnabled,
  trackFunnelStep,
} from './funnelTelemetry'

describe('funnelTelemetry', () => {
  const trackEvent = vi.fn().mockResolvedValue(undefined)

  beforeEach(() => {
    trackEvent.mockClear()
    resetFunnelFlows()
    setFunnelTelemetryEnabled(true)
    vi.stubGlobal('rendererTelemetry', { trackEvent })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('generates 32-char hex flow IDs', () => {
    expect(createFunnelFlowId()).toMatch(/^[0-9a-f]{32}$/)
  })

  it('binds, respects platform case sensitivity, guards expectedFlowId on clear, expires, and clears on disable', () => {
    // Case-insensitive platform (Windows/macOS)
    bindInstanceFunnelFlow('C:\\Instances\\Pack\\', 'local_modpack', 'flow-1', 'drop', 1_000, true)
    expect(getInstanceFunnelFlow('c:/instances/pack', 2_000, true)).toEqual({
      funnel: 'local_modpack',
      flowId: 'flow-1',
      source: 'drop',
      createdAt: 1_000,
    })

    // Case-sensitive platform (Linux) does not merge distinct paths
    bindInstanceFunnelFlow('/instances/Pack', 'local_modpack', 'flow-upper', 'drop', 1_000, false)
    bindInstanceFunnelFlow('/instances/pack', 'market_modpack', 'flow-lower', 'modrinth', 1_000, false)
    expect(getInstanceFunnelFlow('/instances/Pack', 2_000, false)?.flowId).toBe('flow-upper')
    expect(getInstanceFunnelFlow('/instances/pack', 2_000, false)?.flowId).toBe('flow-lower')

    // Clearing with a stale expectedFlowId must not wipe a newer binding
    clearInstanceFunnelFlow('/instances/pack', 'stale-flow', false)
    expect(getInstanceFunnelFlow('/instances/pack', 2_000, false)?.flowId).toBe('flow-lower')
    clearInstanceFunnelFlow('/instances/pack', 'flow-lower', false)
    expect(getInstanceFunnelFlow('/instances/pack', 2_000, false)).toBeUndefined()

    // Expired after 1 hour
    expect(getInstanceFunnelFlow('C:\\Instances\\Pack', 1_000 + 60 * 60 * 1_000 + 1, true)).toBeUndefined()

    // Disabling telemetry clears existing bindings and ignores new bindings during disabled period
    bindInstanceFunnelFlow('/instances/x', 'market_modpack', 'flow-x', 'modrinth', 100, false)
    setFunnelTelemetryEnabled(false)
    bindInstanceFunnelFlow('/instances/y', 'local_modpack', 'flow-y', 'drop', 100, false)
    setFunnelTelemetryEnabled(true)
    expect(getInstanceFunnelFlow('/instances/x', 200, false)).toBeUndefined()
    expect(getInstanceFunnelFlow('/instances/y', 200, false)).toBeUndefined()
  })

  it('emits structured funnel-step events with sanitized minecraft versions and respects disabled state', async () => {
    await trackFunnelStep({
      funnel: 'market_modpack',
      step: 'download_archive',
      outcome: 'succeeded',
      flowId: '0123456789abcdef0123456789abcdef',
      source: 'modrinth',
      minecraft: 'https://private.example.com/pack?token=secret',
      durationMs: 421.7,
      extra: { isUpdate: false },
    })

    expect(trackEvent).toHaveBeenCalledWith({
      name: 'funnel-step',
      properties: {
        funnel: 'market_modpack',
        step: 'download_archive',
        outcome: 'succeeded',
        flowId: '0123456789abcdef0123456789abcdef',
        source: 'modrinth',
        minecraft: 'custom',
        isUpdate: false,
      },
      measurements: { durationMs: 422 },
    })

    trackEvent.mockClear()
    setFunnelTelemetryEnabled(false)
    await trackFunnelStep({
      funnel: 'direct_play',
      step: 'launch_start',
      outcome: 'started',
    })
    expect(trackEvent).not.toHaveBeenCalled()
  })

  it('classifies renderer errors strictly into bounded allowlisted reasons without leaking filenames or paths', () => {
    expect(classifyRendererErrorReason({ name: 'AbortError' })).toBe('cancelled')
    expect(classifyRendererErrorReason({ code: 'ENOSPC' })).toBe('disk-full')
    expect(classifyRendererErrorReason({ code: 'EPERM' })).toBe('permission')
    expect(classifyRendererErrorReason({ exception: { type: 'invalidModpack' } })).toBe('invalidModpack')
    expect(classifyRendererErrorReason({ name: 'private-pack.jar' })).toBe('unknown')
    expect(classifyRendererErrorReason({ exception: { type: 'private-pack.jar' } })).toBe('other')
    expect(classifyRendererErrorReason(new Error('secret C:\\Users\\foo'))).toBe('unknown')
  })
})
