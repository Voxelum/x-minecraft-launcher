import type { ServiceKey } from './Service'

export interface AgentControlStatus {
  enabled: boolean
  enabledSource: 'setting' | 'env'
  listening: boolean
  host: string
  port: number
  portSource: 'setting' | 'env'
  endpoint: string
}

export interface AgentControlService {
  getStatus(): Promise<AgentControlStatus>
}

export const AgentControlServiceKey: ServiceKey<AgentControlService> = 'AgentControlService'
