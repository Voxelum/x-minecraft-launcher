import type { FunnelContext } from '@/funnelTelemetry'
import { DialogKey } from './dialog'
import type { InstanceJavaIssue } from './instanceJavaDiagnose'

export type LaunchStatusParam = {
  isKill?: boolean
  javaIssue?: InstanceJavaIssue
  funnelContext?: FunnelContext
  instancePath?: string
}

export const LaunchStatusDialogKey: DialogKey<LaunchStatusParam> = 'launch-status'
