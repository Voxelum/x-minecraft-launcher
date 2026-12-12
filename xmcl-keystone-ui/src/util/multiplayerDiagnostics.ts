import type { PeerState, XmclTogetherAllowance } from '@xmcl/runtime-api'

export type P2pQuickDiagnosticKind = 'cant_connect' | 'friend_cant_join' | 'high_ping_relay'

export interface P2pDiagnosticSnapshotInput {
  kind: P2pQuickDiagnosticKind
  peerState?: Partial<Pick<
    PeerState,
    | 'group'
    | 'groupRole'
    | 'groupStatus'
    | 'groupState'
    | 'groupError'
    | 'groupMembers'
    | 'groupMaxPeers'
    | 'natType'
    | 'natDeviceInfo'
    | 'ips'
    | 'exposedPorts'
    | 'validIceServers'
    | 'icsServersPings'
    | 'connections'
  >> | null
  turnAllowance?: XmclTogetherAllowance | null
  hasActiveTogetherHome?: boolean
}

const P2P_KIND_HEADING: Record<P2pQuickDiagnosticKind, string> = {
  cant_connect: 'My XMCL Together Home P2P connection will not connect. Please inspect the live P2P status, network environment, and multiplayer logs to diagnose the root cause and tell me how to fix it.',
  friend_cant_join: 'My friend cannot join my XMCL Together Home P2P room / LAN world. Please diagnose why they cannot join and give me exact steps to fix it.',
  high_ping_relay: 'My XMCL Together Home P2P session has very high ping or TURN relay issues. Please inspect our ICE candidates, NAT type, and relay state to diagnose and suggest fixes.',
}

function summarizeConnection(conn: PeerState['connections'][number]): string {
  const name = conn.userInfo?.name || conn.remoteId || conn.id
  const localCand = conn.selectedCandidate?.local
    ? `${conn.selectedCandidate.local.type}/${(conn.selectedCandidate.local as { transport?: string; protocol?: string }).transport || (conn.selectedCandidate.local as { protocol?: string }).protocol || '?'}`
    : 'none'
  const remoteCand = conn.selectedCandidate?.remote
    ? `${conn.selectedCandidate.remote.type}/${(conn.selectedCandidate.remote as { transport?: string; protocol?: string }).transport || (conn.selectedCandidate.remote as { protocol?: string }).protocol || '?'}`
    : 'none'
  return `  - ${name} (${conn.initiator ? 'initiator' : 'responder'}): conn=${conn.connectionState}, ice=${conn.iceGatheringState}, sig=${conn.signalingState}, ping=${conn.ping ?? -1}ms, cand=${localCand} -> ${remoteCand}`
}

export function formatP2pDiagnosticPrompt(input: P2pDiagnosticSnapshotInput): string {
  const { kind, peerState, turnAllowance, hasActiveTogetherHome } = input
  const lines: string[] = [
    P2P_KIND_HEADING[kind],
    '',
    '### Together Home P2P Snapshot',
    `- Group: ${peerState?.group || '(none)'} (role=${peerState?.groupRole || 'none'}, status=${peerState?.groupStatus || 'none'}, state=${peerState?.groupState || 'closed'})`,
  ]

  if (peerState?.groupError) {
    lines.push(`- Group Error: ${peerState.groupError}`)
  }

  const members = peerState?.groupMembers ?? []
  if (members.length > 0) {
    lines.push(
      `- Group Members (${members.length}/${peerState?.groupMaxPeers ?? '?'}): ${members
        .map((m) => (m as { name?: string; peerId?: string; id?: string }).name || m.peerId || (m as { id?: string }).id || '?')
        .join(', ')}`,
    )
  }

  lines.push(`- NAT Type: ${peerState?.natType || 'Unknown'}`)
  if (peerState?.natDeviceInfo?.friendlyName) {
    lines.push(`- Router UPnP Device: ${peerState.natDeviceInfo.friendlyName}${peerState.natDeviceInfo.manufacturer ? ` (${peerState.natDeviceInfo.manufacturer})` : ''}`)
  }

  if (peerState?.ips?.length) {
    lines.push(`- Local IPs: ${peerState.ips.slice(0, 6).join(', ')}`)
  }

  if (peerState?.exposedPorts?.length) {
    lines.push(`- Exposed LAN Ports: ${peerState.exposedPorts.map((p) => `${p[0]}->${p[1]}`).join(', ')}`)
  }

  const iceServers = peerState?.validIceServers ?? []
  if (iceServers.length > 0) {
    const pings = peerState?.icsServersPings ?? {}
    lines.push(
      `- Valid ICE Servers (${iceServers.length}): ${iceServers
        .slice(0, 8)
        .map((url) => (typeof pings[url] === 'number' ? `${url} (${pings[url]}ms)` : url))
        .join(', ')}`,
    )
  }

  if (hasActiveTogetherHome !== undefined) {
    lines.push(`- Together Home Active: ${hasActiveTogetherHome ? 'yes' : 'no'}`)
  }
  if (turnAllowance) {
    const remMiB = Math.round(turnAllowance.remaining / (1024 * 1024))
    const incMiB = Math.round(turnAllowance.included / (1024 * 1024))
    lines.push(`- TURN Relay Allowance: ${remMiB} MiB remaining / ${incMiB} MiB included (${turnAllowance.meteringStatus})`)
  }

  const conns = peerState?.connections ?? []
  if (conns.length > 0) {
    lines.push(`- Active Peer Connections (${conns.length}):`)
    for (const c of conns.slice(0, 12)) {
      lines.push(summarizeConnection(c))
    }
  } else {
    lines.push('- Active Peer Connections: (none)')
  }

  lines.push(
    '',
    'Please also use `multiplayer_status`, `multiplayer_network_diagnostics`, and `multiplayer_logs_read` if you need deeper WebRTC/ICE/TURN details.',
  )

  return lines.join('\n')
}
