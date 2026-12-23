import { describe, expect, it } from 'vitest'
import { dedicatedServerAdvanceSchema } from './schemas'

describe('dedicated_server_advance', () => {
  it('allows normal release but rejects emergency release', () => {
    const input = { serviceId: 'dsvc_1', action: 'release' }
    expect(dedicatedServerAdvanceSchema.safeParse(input).success).toBe(true)
    expect(dedicatedServerAdvanceSchema.safeParse({ ...input, forceEmergency: false }).success).toBe(true)
    expect(dedicatedServerAdvanceSchema.safeParse({ ...input, forceEmergency: true }).success).toBe(false)
  })
})
