import { describe, expect, it } from 'vitest'
import { sanitizeCorrelationId, sanitizeRendererEvent } from './rendererEventSanitizer'

describe('sanitizeRendererEvent (export boundary privacy & cardinality)', () => {
  it('strips URLs, query strings, filenames, and unknown extras/measurements from funnel-step', () => {
    const out = sanitizeRendererEvent({
      name: 'funnel-step',
      properties: {
        funnel: 'market_modpack',
        step: 'import_modpack',
        outcome: 'failed',
        flowId: '0123456789abcdef0123456789abcdef',
        source: 'modrinth',
        minecraft: 'https://private.example.com/pack?token=secret123',
        reason: 'private-pack.jar',
        secretPath: 'C:\\Users\\alice\\pack.zip',
        accountToken: 'ghp_secret',
        isUpdate: true,
      },
      measurements: {
        durationMs: 1200,
        'private-pack.jar': 99,
        bad: Number.NaN,
      },
    })

    expect(out).toEqual({
      name: 'funnel-step',
      operationId: '0123456789abcdef0123456789abcdef',
      properties: {
        funnel: 'market_modpack',
        step: 'import_modpack',
        outcome: 'failed',
        flowId: '0123456789abcdef0123456789abcdef',
        source: 'modrinth',
        minecraft: 'custom',
        reason: 'other',
        isUpdate: true,
      },
      measurements: { durationMs: 1200 },
    })
    const json = JSON.stringify(out)
    expect(json).not.toContain('secret')
    expect(json).not.toContain('alice')
    expect(json).not.toContain('private-pack.jar')
  })

  it('rejects malformed or degenerate correlation IDs and unknown event names', () => {
    const badFlow = sanitizeRendererEvent({
      name: 'launch-attempt',
      properties: {
        side: 'client',
        edition: 'java',
        flowId: '----------------',
        operationId: 'private-pack.jar',
      },
    })
    expect(badFlow?.properties).toEqual({ side: 'client', edition: 'java' })
    expect(badFlow?.operationId).toBeUndefined()

    expect(sanitizeCorrelationId('----------------')).toBeUndefined()
    expect(sanitizeCorrelationId('private-pack.jar')).toBeUndefined()
    expect(sanitizeCorrelationId('0123456789abcdef0123456789abcdef')).toBe('0123456789abcdef0123456789abcdef')
    expect(sanitizeCorrelationId('550e8400-e29b-41d4-a716-446655440000')).toBe('550e8400-e29b-41d4-a716-446655440000')

    expect(sanitizeRendererEvent({ name: 'arbitrary-unlisted-event', properties: { leak: 'secret' } })).toBeUndefined()
  })

  it('strictly allowlists ui-journey route tokens, action tokens, and measurement keys', () => {
    const out = sanitizeRendererEvent({
      name: 'ui-journey',
      properties: {
        seq: 1,
        reason: 'beforeunload',
        path: 'home>https://host/?token=FAKETEST>mods>private-pack.jar>store:modrinth',
        actions: 'minecraft.launch:2,private-pack.jar:5,modpack.install:1',
        lastRoute: 'private-pack.jar',
        stepCount: 5,
        actionCount: 3,
      },
      measurements: {
        durationMs: 2500,
        'private-pack.jar': 1,
      },
    })

    expect(out).toEqual({
      name: 'ui-journey',
      operationId: undefined,
      properties: {
        seq: 1,
        reason: 'beforeunload',
        path: 'home>other>mods>other>store:modrinth',
        actions: 'minecraft.launch:2,modpack.install:1',
        lastRoute: 'other',
        stepCount: 5,
        actionCount: 3,
      },
      measurements: { durationMs: 2500 },
    })
    const json = JSON.stringify(out)
    expect(json).not.toContain('FAKETEST')
    expect(json).not.toContain('private-pack.jar')
  })

  it('preserves all production setupPresets vocabulary while rejecting private strings', () => {
    for (const layoutId of ['lightweight', 'multi_instance', 'modrinth_pro'] as const) {
      const out = sanitizeRendererEvent({
        name: 'setup-wizard-layout-select',
        properties: {
          layoutId,
          recommendedLayout: layoutId,
          followedRecommendation: true,
        },
      })
      expect(out?.properties).toEqual({
        layoutId,
        recommendedLayout: layoutId,
        followedRecommendation: true,
      })
    }

    const complete = sanitizeRendererEvent({
      name: 'setup-wizard-complete',
      properties: {
        sourceLauncher: 'new_player',
        hasSourceFolder: false,
        intents: 'vanilla_play,modded_play,private_secret_intent',
        intentCount: 2,
        layoutId: 'lightweight',
        recommendedLayout: 'modrinth_pro',
        skippedAccount: false,
        hasAccount: true,
      },
      measurements: {
        totalDurationMs: 12345,
        'private-pack.jar': 1,
      },
    })
    expect(complete).toEqual({
      name: 'setup-wizard-complete',
      operationId: undefined,
      properties: {
        sourceLauncher: 'new_player',
        hasSourceFolder: false,
        intents: 'vanilla_play,modded_play',
        intentCount: 2,
        layoutId: 'lightweight',
        recommendedLayout: 'modrinth_pro',
        skippedAccount: false,
        hasAccount: true,
      },
      measurements: {
        totalDurationMs: 12345,
      },
    })
    expect(JSON.stringify(complete)).not.toContain('private')
  })

  it('allows valid stage:reason pairs and early-exit codes while clamping unknown reasons', () => {
    const stageReason = sanitizeRendererEvent({
      name: 'funnel-step',
      properties: {
        funnel: 'direct_play',
        step: 'launch_start',
        outcome: 'failed',
        reason: 'spawning-process:launchNoProperJava',
      },
    })
    expect(stageReason?.properties.reason).toBe('spawning-process:launchNoProperJava')

    const earlyExit = sanitizeRendererEvent({
      name: 'funnel-step',
      properties: {
        funnel: 'direct_play',
        step: 'window_ready',
        outcome: 'failed',
        reason: 'early-exit-1',
      },
    })
    expect(earlyExit?.properties.reason).toBe('early-exit-1')

    const unknownStageReason = sanitizeRendererEvent({
      name: 'funnel-step',
      properties: {
        funnel: 'direct_play',
        step: 'launch_start',
        outcome: 'failed',
        reason: 'spawning-process:C_Users_bob_secret',
      },
    })
    expect(unknownStageReason?.properties.reason).toBe('other')
  })
})
