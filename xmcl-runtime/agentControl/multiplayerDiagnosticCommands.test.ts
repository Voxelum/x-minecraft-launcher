import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { commandByName, type ControlDeps } from './registry'
import { createServiceLauncherPort } from './servicePort'
import { TaskBook } from './tasks'

describe('agentControl multiplayer_* diagnostic commands', () => {
  it('registers multiplayer_status, multiplayer_network_diagnostics, and multiplayer_logs_read and redacts TURN credentials & SDP', async () => {
    const logsDir = await mkdtemp(join(tmpdir(), 'xmcl-mp-logs-'))
    try {
      await writeFile(
        join(logsDir, 'multiplayer.log'),
        [
          '[WebRTC] ICE candidate gathered',
          '[WebRTC] TURN relay timeout on turn:turn.xmcl.app:3478',
          '[WebRTC] Connection state changed to failed',
        ].join('\n'),
        'utf-8',
      )

      const refreshNatType = vi.fn().mockResolvedValue(undefined)
      const port = createServiceLauncherPort({
        instances: {
          getInstances: vi.fn().mockResolvedValue([]),
          getSelectedInstance: vi.fn().mockReturnValue(''),
          createInstance: vi.fn(),
          deleteInstance: vi.fn(),
          editInstance: vi.fn(),
          getInstance: vi.fn(),
        } as any,
        logs: {} as any,
        getGameDataPath: () => '/tmp/xmcl-test',
        multiplayer: {
          getPeerState: vi.fn().mockResolvedValue({
            group: 'room-xyz',
            groupRole: 'host',
            groupStatus: 'connected',
            groupState: 'connected',
            groupError: '',
            groupMembers: [{ id: 'u1', name: 'Alice', secretToken: 'SHOULD_NOT_LEAK' }],
            groupMaxPeers: 8,
            natType: 'Symmetric NAT',
            ips: ['192.168.1.5'],
            exposedPorts: [[25565, 25565]],
            validIceServers: ['stun:stun.xmcl.app:3478'],
            icsServersPings: { 'stun:stun.xmcl.app:3478': 35 },
            turnservers: [
              {
                name: 'XMCL Turn',
                urls: 'turn:turn.xmcl.app:3478',
                username: 'secret-user',
                credential: 'SUPER_SECRET_TURN_PASSWORD',
                region: 'ap-east',
              },
            ],
            connections: [
              {
                id: 'c1',
                remoteId: 'u2',
                userInfo: { name: 'Bob' },
                initiator: true,
                connectionState: 'failed',
                iceGatheringState: 'complete',
                signalingState: 'stable',
                ping: -1,
                localDescription: 'v=0\r\no=- 12345 SDP_SECRET',
                selectedCandidate: {
                  local: { type: 'relay', transport: 'udp' },
                  remote: { type: 'srflx', transport: 'udp' },
                },
                iceServer: {
                  urls: 'turn:turn.xmcl.app:3478',
                  credential: 'SUPER_SECRET_TURN_PASSWORD',
                },
                triedIceServers: [{ urls: 'stun:stun.xmcl.app:3478', credential: 'LEAK' }],
              },
            ],
          }),
          refreshNatType,
          getNetworkSettings: () => ({
            httpProxy: 'http://user:pass@127.0.0.1:7890',
            httpProxyEnabled: true,
            multiplayerTransport: 'webrtc',
          }),
          getTogetherOverview: vi.fn().mockResolvedValue({
            subscription: { status: 'active' },
            allowances: {
              turnEgressBytes: { included: 20_000_000_000, consumed: 0, remaining: 20_000_000_000, meteringStatus: 'active' },
              aiEscalations: { included: 10, consumed: 1, remaining: 9, meteringStatus: 'active' },
            },
          }),
          getLogsDir: async () => logsDir,
        },
      } as any)

      const deps: ControlDeps = {
        port,
        changesRoot: '/tmp/xmcl-test-changes',
        tasks: new TaskBook(),
        signal: new AbortController().signal,
      }

      const statusRes = await commandByName('multiplayer_status')!.run({}, deps)
      expect(statusRes.ok).toBe(true)
      const statusJson = JSON.stringify(statusRes)
      expect(statusJson).not.toContain('SUPER_SECRET_TURN_PASSWORD')
      expect(statusJson).not.toContain('SDP_SECRET')
      expect(statusJson).not.toContain('SHOULD_NOT_LEAK')
      expect(statusJson).toContain('room-xyz')
      expect(statusJson).toContain('Symmetric NAT')

      const netRes = await commandByName('multiplayer_network_diagnostics')!.run({ refreshNat: true }, deps)
      expect(netRes.ok).toBe(true)
      expect(refreshNatType).toHaveBeenCalledTimes(1)
      const netJson = JSON.stringify(netRes)
      expect(netJson).toContain('http://127.0.0.1:7890')
      expect(netJson).not.toContain('user:pass')

      const logRes = await commandByName('multiplayer_logs_read')!.run({ tailLines: 10, filter: 'turn' }, deps)
      expect(logRes.ok).toBe(true)
      expect((logRes as any).data.lines).toEqual(['[WebRTC] TURN relay timeout on turn:turn.xmcl.app:3478'])
    } finally {
      await rm(logsDir, { recursive: true, force: true })
    }
  })
})
