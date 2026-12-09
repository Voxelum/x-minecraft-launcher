import { createFailureServerStatus, UNKNOWN_STATUS } from '@xmcl/runtime-api'
import { describe, expect, it } from 'vitest'
import { isServerOffline, normalizeCachedServerStatus } from './serverStatus'

describe('server status display', () => {
  it('distinguishes a failed ping from unknown and online statuses', () => {
    expect(isServerOffline(createFailureServerStatus('Server refused!'))).toBe(true)
    expect(isServerOffline(UNKNOWN_STATUS)).toBe(false)
    expect(isServerOffline({ ...UNKNOWN_STATUS, players: { online: 0, max: 20 }, ping: 0 })).toBe(false)
  })

  it('removes legacy error coloring only from cached offline descriptions', () => {
    const failure = createFailureServerStatus('§4Server refused!')
    expect(normalizeCachedServerStatus(failure).description).toBe('Server refused!')
    expect(failure.description).toBe('§4Server refused!')

    const online = { ...UNKNOWN_STATUS, players: { online: 1, max: 20 }, ping: 50, description: '§4Red MOTD' }
    expect(normalizeCachedServerStatus(online)).toBe(online)
  })
})
