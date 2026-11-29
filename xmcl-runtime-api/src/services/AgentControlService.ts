import type { ServiceKey } from './Service'

export interface AgentControlGrantView {
  instanceIds: string[]
  allowNewInstances: boolean
  writableRoots: string[]
}

export interface AgentControlStatus {
  enabled: boolean
  enabledSource: 'setting' | 'env'
  listening: boolean
  host: string
  port: number
  portSource: 'setting' | 'env'
  endpoint: string
  pairingCodePath: string
  pairingCodePresent: boolean
  session: 'none' | 'unpaired' | 'pairing' | 'paired' | 'revoked'
  grant: AgentControlGrantView | null
}

export interface AgentControlService {
  getStatus(): Promise<AgentControlStatus>
  revokeSession(): Promise<AgentControlStatus>
}

export const AgentControlServiceKey: ServiceKey<AgentControlService> = 'AgentControlService'
