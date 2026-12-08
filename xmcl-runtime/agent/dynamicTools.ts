import type {
  AgentDynamicToolResult,
  AgentDynamicToolSummary,
  AgentUiConfirmDecision,
  AgentUiConfirmPayload,
} from '@xmcl/runtime-api'
import { toJSONSchema, type ZodType } from 'zod'
import { agentCommands, commandByName, type ControlDeps } from '../agentControl/registry'
import { formatInputError } from '../agentControl/schemas'

export const MUTATING_DYNAMIC_TOOLS = new Set<string>([
  'instances_create',
  'instances_edit',
  'instances_duplicate',
  'instances_delete',
  'vfs_write',
  'vfs_rollback',
  'vfs_delete',
  'install_stage',
  'install_discard',
  'install_apply',
  'import_modpack',
  'runtime_install',
  'launch',
  'process_stop',
  'task_cancel',
  'custom_css_set',
  'resource_toggle',
  'worlds_import',
  'worlds_export',
  'worlds_clone',
])

const HIGH_RISK_TOOLS = new Set<string>([
  'instances_delete',
  'vfs_delete',
  'process_stop',
])

export function isMutatingDynamicTool(name: string): boolean {
  return MUTATING_DYNAMIC_TOOLS.has(name)
}

export function toToolJsonSchema(schema: ZodType): Record<string, unknown> {
  return toJSONSchema(schema) as Record<string, unknown>
}

export function listTools(options?: { includeSchema?: boolean }): AgentDynamicToolSummary[] {
  const includeSchema = options?.includeSchema === true
  return agentCommands.map((command) => {
    const summary: AgentDynamicToolSummary = {
      name: command.name,
      description: command.description,
      mutating: isMutatingDynamicTool(command.name),
    }
    if (includeSchema) {
      summary.inputSchema = toToolJsonSchema(command.inputSchema)
    }
    return summary
  })
}

export interface InvokeDynamicToolOptions {
  deps: ControlDeps
  confirm?: (payload: AgentUiConfirmPayload) => Promise<AgentUiConfirmDecision>
  skipConfirm?: boolean
}

export async function invokeTool(
  name: string,
  args: Record<string, unknown>,
  options: InvokeDynamicToolOptions,
): Promise<AgentDynamicToolResult> {
  const command = commandByName(name)
  if (!command) {
    return {
      ok: false,
      error: {
        code: 'not_found',
        message: `Unknown tool: ${name}`,
        retryable: false,
      },
    }
  }

  const parsed = command.inputSchema.safeParse(args ?? {})
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: 'validation',
        message: formatInputError(name, command.inputSchema, parsed.error),
        retryable: true,
      },
      schema: toToolJsonSchema(command.inputSchema),
    }
  }

  if (isMutatingDynamicTool(name) && !options.skipConfirm && options.confirm) {
    const risk = HIGH_RISK_TOOLS.has(name) ? 'high' : 'medium'
    const decision = await options.confirm({
      title: `Run ${name}`,
      description: command.description,
      risk,
      actionId: name,
    })
    if (decision === 'decline') {
      return {
        ok: false,
        error: {
          code: 'denied',
          message: 'User declined action',
          retryable: false,
        },
      }
    }
  }

  const result = await command.run(args ?? {}, options.deps)
  if (result.ok) {
    return {
      ok: true,
      data: result.data,
    }
  }
  return {
    ok: false,
    error: {
      code: result.error.code,
      message: result.error.message,
      retryable: result.error.retryable,
    },
  }
}
