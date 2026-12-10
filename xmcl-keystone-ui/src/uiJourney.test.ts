import { describe, expect, it, vi } from 'vitest'
import { createUiJourneyTracker, normalizeJourneyAction, normalizeJourneyRoute } from './uiJourney'

describe('ui-journey telemetry', () => {
  it('normalizes routes without leaking dynamic project ids or query strings', () => {
    expect(normalizeJourneyRoute('/')).toBe('home')
    expect(normalizeJourneyRoute('/mods?search=sodium')).toBe('mods')
    expect(normalizeJourneyRoute('/store/modrinth/AANobbMI')).toBe('store:modrinth')
    expect(normalizeJourneyRoute('/store/curseforge/238222')).toBe('store:curseforge')
    expect(normalizeJourneyRoute('/store/ftb/123')).toBe('store:ftb')
    expect(normalizeJourneyRoute('/base-setting')).toBe('instance-setting')
    expect(normalizeJourneyRoute('/unknown/private/path')).toBe('other')
  })

  it('normalizes renderer action names cleanly', () => {
    expect(normalizeJourneyAction('user_action.instance.launch')).toBe('instance.launch')
    expect(normalizeJourneyAction('modpack.import')).toBe('modpack.import')
    expect(normalizeJourneyAction('bad/action/with spaces')).toBeUndefined()
  })

  it('aggregates deduplicated routes and action counts into a single event on flush', async () => {
    const send = vi.fn()
    let time = 1000
    const tracker = createUiJourneyTracker(send, () => time)

    tracker.recordRoute('/')
    tracker.recordRoute('/')
    tracker.recordRoute('/mods')
    tracker.recordRoute('/store/modrinth/abc123')
    tracker.recordAction('user_action.modpack.import')
    tracker.recordAction('user_action.instance.launch')
    tracker.recordAction('user_action.instance.launch')

    time = 6500
    const flushed = await tracker.flush('beforeunload')

    expect(flushed).toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith({
      name: 'ui-journey',
      properties: {
        seq: 1,
        reason: 'beforeunload',
        path: 'home>mods>store:modrinth',
        actions: 'modpack.import:1,instance.launch:2',
        lastRoute: 'store:modrinth',
        stepCount: 3,
        actionCount: 3,
      },
      measurements: {
        durationMs: 5500,
      },
    })

    // Empty second flush is a no-op
    expect(await tracker.flush('manual')).toBe(false)
    expect(send).toHaveBeenCalledTimes(1)
  })
})
