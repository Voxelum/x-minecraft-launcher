import type { AgentUiConfirmDecision, AgentUiConfirmPayload } from '@xmcl/runtime-api'

/**
 * MCP tools that always delete or irreversibly discard data. `vfs_rm`, `fetch` and the rest are
 * handled by `requiresMcpConfirmation`, because only some of their calls need confirmation.
 */
export const CONFIRMED_COMMANDS: ReadonlySet<string> = new Set([
  'instances_delete',
  'vfs_delete',
  'version_delete',
  'dedicated_server_world_reset',
  'dedicated_server_cancel',
])

/**
 * Paths under these roots are staged into the install manifest by `vfs_rm`, so nothing is deleted
 * until `install_apply`. Other `vfs_rm` paths are deleted at once and need confirmation.
 */
const STAGED_VFS_RM_PREFIXES = ['mods/', 'resourcepacks/', 'shaderpacks/']

function normalizeVfsRmPath(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(/^\/+/, '').replace(/\\/g, '/')
}

/**
 * Whether an MCP call must wait for the launcher user. Covers the deletion tools, any `fetch`
 * that is not a GET, and `vfs_rm` on paths that are deleted immediately.
 */
export function requiresMcpConfirmation(name: string, args: Record<string, unknown> = {}): boolean {
  if (CONFIRMED_COMMANDS.has(name)) return true
  if (name === 'fetch') {
    const method = (typeof args.method === 'string' ? args.method : 'GET').toUpperCase()
    return method !== 'GET'
  }
  if (name === 'vfs_rm') {
    const normalized = normalizeVfsRmPath(args.path)
    // A path with `..` is never trusted as staged, even if its prefix looks staged.
    if (normalized.split('/').includes('..')) return true
    return !STAGED_VFS_RM_PREFIXES.some((prefix) => normalized.startsWith(prefix))
  }
  return false
}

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
