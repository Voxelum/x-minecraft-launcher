import { describe, expect, it } from 'vitest'
import { serverLogCandidates } from './instanceLogPaths'

describe('serverLogCandidates', () => {
  it('prefers the instance-root log tree', () => {
    const candidates = serverLogCandidates('/srv/instance', 'latest.log')
    expect(candidates[0].endsWith('/srv/instance/logs/latest.log')).toBe(true)
    expect(candidates[1].endsWith('/srv/instance/server/logs/latest.log')).toBe(true)
  })
})
