import type { AgentUiConfirmDecision, AgentUiConfirmPayload } from '@xmcl/runtime-api'

/**
 * MCP tools that delete or irreversibly discard data. Calls to these tools from an MCP client
 * wait for the launcher user to accept them in the launcher window before they run.
 */
export const CONFIRMED_COMMANDS: ReadonlySet<string> = new Set([
  'instances_delete',
  'vfs_delete',
  'vfs_rm',
  'version_delete',
  'dedicated_server_world_reset',
  'dedicated_server_cancel',
])

export type AgentControlConfirm = (payload: AgentUiConfirmPayload) => Promise<AgentUiConfirmDecision>

const MAX_DETAIL_LENGTH = 200

/**
 * Build the confirmation dialog for a destructive MCP call. Only plain scalar arguments are shown,
 * so nothing like a credential from the arguments is echoed back unexpectedly.
 */
export function buildConfirmationPayload(
  name: string,
  args: unknown,
  description: string,
): AgentUiConfirmPayload {
  const details: string[] = []
  if (args && typeof args === 'object' && !Array.isArray(args)) {
    for (const [key, value] of Object.entries(args as Record<string, unknown>)) {
      if (value === undefined || value === null) continue
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        const text = String(value)
        details.push(`${key}: ${text.length > MAX_DETAIL_LENGTH ? `${text.slice(0, MAX_DETAIL_LENGTH)}…` : text}`)
      }
    }
  }
  return {
    title: `An external agent wants to run ${name}`,
    description,
    details,
    confirmLabel: 'Allow',
    risk: 'high',
    actionId: `agent-control:${name}`,
  }
}

/**
 * Ask the launcher user. Anything other than an explicit `accept` (decline, no window, timeout,
 * or an error) is treated as a refusal.
 */
export async function askLauncherUser(
  confirm: AgentControlConfirm | undefined,
  payload: AgentUiConfirmPayload,
): Promise<boolean> {
  if (!confirm) return false
  try {
    return (await confirm(payload)) === 'accept'
  } catch {
    return false
  }
}
