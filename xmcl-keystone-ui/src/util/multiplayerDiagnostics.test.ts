import { describe, expect, it } from 'vitest'
import { formatP2pDiagnosticPrompt } from './multiplayerDiagnostics'

describe('multiplayerDiagnostics', () => {
  it('formats a structured P2P diagnostic prompt with peer connections, NAT, ICE, and TURN allowance', () => {
    const prompt = formatP2pDiagnosticPrompt({
      kind: 'high_ping_relay',
      hasActiveTogetherHome: true,
      turnAllowance: {
        included: 20 * 1024 * 1024 * 1024,
        consumed: 2 * 1024 * 1024 * 1024,
        remaining: 18 * 1024 * 1024 * 1024,
        meteringStatus: 'active',
      },
      peerState: {
        group: 'room-abc',
        groupRole: 'master',
        groupStatus: 'open',
        groupState: 'connected',
        groupError: new Error('ice_disconnected'),
        groupMembers: [
          { peerId: 'u1', accountId: 'a1', displayName: 'Alice', status: 'connected' },
          { peerId: 'u2', accountId: 'a2', displayName: 'Bob', status: 'connected' },
        ] as any,
        groupMaxPeers: 8,
        natType: 'Symmetric NAT',
        ips: ['192.168.1.10'],
        exposedPorts: [[25565, 25565]],
        validIceServers: ['stun:stun.xmcl.app:3478'],
        icsServersPings: { 'stun:stun.xmcl.app:3478': 42 },
        connections: [
          {
            id: 'c1',
            remoteId: 'u2',
            userInfo: { name: 'Bob', avatar: '', id: 'u2', textures: { SKIN: { url: '' } } },
            initiator: true,
            connectionState: 'connected',
            iceGatheringState: 'complete',
            signalingState: 'stable',
            ping: 240,
            selectedCandidate: {
              local: { type: 'relay', transport: 'udp', address: '1.2.3.4', port: 5000, id: 'l1', candidateType: 'relay', protocol: 'udp' } as any,
              remote: { type: 'srflx', transport: 'udp', address: '5.6.7.8', port: 6000, id: 'r1', candidateType: 'srflx', protocol: 'udp' } as any,
            },
            sharing: undefined,
            triedIceServers: [],
            iceServer: { urls: 'turn:turn.xmcl.app:3478' },
          } as any,
        ],
      },
    })

    expect(prompt).toContain('high ping or TURN relay')
    expect(prompt).toContain('Group: room-abc (role=master, status=open, state=connected)')
    expect(prompt).toContain('ice_disconnected')
    expect(prompt).toContain('NAT Type: Symmetric NAT')
    expect(prompt).toContain('stun:stun.xmcl.app:3478 (42ms)')
    expect(prompt).toContain('TURN Relay Allowance: 18432 MiB remaining / 20480 MiB included')
    expect(prompt).toContain('Bob (initiator): conn=connected, ice=complete, sig=stable, ping=240ms, cand=relay/udp -> srflx/udp')
    expect(prompt).toContain('multiplayer_logs_read')
  })
})
