import { describe, expect, it } from 'vitest'
import type { DedicatedRentalServiceRecord } from '@xmcl/runtime-api'
import { createAiEscalationId, formatDedicatedDiagnosticPrompt } from './dedicatedDiagnostics'

const sampleService: DedicatedRentalServiceRecord = {
  serviceId: 'dsvc_diag_1',
  accountId: 'acct_1',
  name: 'SMP World',
  hostname: 'smp.play.xmcl.app',
  status: 'active',
  generation: 2,
  currentPeriodStartedAt: '2026-04-01T00:00:00Z',
  currentPeriodEndsAt: '2026-05-01T00:00:00Z',
  createdAt: '2026-04-01T00:00:00Z',
  updatedAt: '2026-04-01T00:00:00Z',
  offer: {
    offerId: 'together-lodge-us-sv',
    version: 1,
    displayName: 'Together Lodge (Silicon Valley)',
    tier: 'lodge',
    provider: 'lightnode',
    regionCode: 'us-siliconvalley-2',
    regionName: 'Silicon Valley',
    zoneCode: 'us-siliconvalley-2-a',
    packageCode: 'pkg',
    vcpu: 4,
    memoryGiB: 8,
    maxStorageGiB: 20,
    currency: 'USD',
    monthlyBaseMinor: 399,
    hourlyMinor: 34,
    minimumSeconds: 3600,
  },
  modpack: {
    minecraftVersion: '1.21.1',
    loader: { kind: 'fabric', version: '0.16.9' },
    remoteMods: [{ filename: 'sodium.jar', url: 'https://example.com/sodium.jar', sha1: 'abc' }],
  } as unknown as DedicatedRentalServiceRecord['modpack'],
  activeAllocation: {
    allocationId: 'dalloc_1',
    serviceId: 'dsvc_diag_1',
    accountId: 'acct_1',
    generation: 2,
    offer: {} as DedicatedRentalServiceRecord['offer'],
    stage: 'failed',
    desiredState: 'running',
    authorizationId: 'auth_1',
    reservedMinor: 34,
    instanceName: 'xmcl-d1',
    ip: '1.2.3.4',
    mcPort: 25565,
    sshPort: 22,
    leaseExpiresAt: '2026-04-01T02:00:00Z',
    lastError: 'java.lang.OutOfMemoryError: Java heap space',
    consoleTail: ['line A', 'line B'],
    usage: {
      reachedReadiness: false,
      actualSeconds: 0,
      minimumAdjustmentSeconds: 0,
      exactNumerator: '0',
      denominator: 3600,
      chargedMinor: 0,
      finalized: false,
    },
    createdAt: '2026-04-01T00:00:00Z',
    updatedAt: '2026-04-01T00:00:00Z',
  },
}

describe('dedicatedDiagnostics', () => {
  it('generates unique esc_ escalation IDs', () => {
    const a = createAiEscalationId()
    const b = createAiEscalationId()
    expect(a).toMatch(/^esc_[a-z0-9]{10,}$/i)
    expect(a).not.toBe(b)
  })

  it('formats a structured diagnostic prompt with fresh console tail capped to maxConsoleLines', () => {
    const consoleLines = Array.from({ length: 80 }, (_, i) => `[INFO] console line ${i + 1}`)
    const prompt = formatDedicatedDiagnosticPrompt({
      kind: 'crash',
      service: sampleService,
      console: { allocationId: 'dalloc_1', stage: 'failed', lines: consoleLines },
      serverSettings: { viewDistance: 10, maxPlayers: 20, difficulty: 'hard', onlineMode: true },
      onlinePlayers: ['Alice', 'Bob'],
      localRuntime: { minecraft: '1.21.1', fabricLoader: '0.16.9' },
      maxConsoleLines: 15,
    })

    expect(prompt).toContain('crashed')
    expect(prompt).toContain('Service ID: dsvc_diag_1')
    expect(prompt).toContain('Together Lodge (Silicon Valley) (4 vCPU, 8 GiB RAM, 20 GiB storage)')
    expect(prompt).toContain('Last Error: java.lang.OutOfMemoryError: Java heap space')
    expect(prompt).toContain('Online Players (2): Alice, Bob')
    expect(prompt).toContain('Minecraft 1.21.1 (fabric 0.16.9), 1 remote mods')
    expect(prompt).toContain('viewDistance=10, maxPlayers=20, difficulty=hard, onlineMode=true')
    expect(prompt).toContain('last 15 lines')
    expect(prompt).not.toContain('console line 1\n')
    expect(prompt).toContain('[INFO] console line 80')
  })

  it('falls back to activeAllocation.consoleTail when live console is unavailable', () => {
    const prompt = formatDedicatedDiagnosticPrompt({
      kind: 'start_failed',
      service: sampleService,
    })
    expect(prompt).toContain('failed to start')
    expect(prompt).toContain('line A')
    expect(prompt).toContain('line B')
  })
})
