import {
  AGENT_CONTROL_DENYLIST,
  agentError,
  failure,
  isDeniedCommandName,
  type CommandResult,
} from '@xmcl/runtime-api'
import { askLauncherUser, buildConfirmationPayload, requiresMcpConfirmation, type AgentControlConfirm } from './confirmation'
import type { LauncherPort } from './port'
import { agentCommands, commandByName, type ControlDeps } from './registry'
import type { RenderModelPreviewFn } from './studioCommands'
import { TaskBook } from './tasks'

/**
 * Loopback tool host. Destructive tools (see `CONFIRMED_COMMANDS`) need the launcher user to accept
 * the call in the launcher window. Without a confirm callback they are refused.
 */
export class AgentControlHost {
  private abort = new AbortController()
  readonly tasks = new TaskBook()

  constructor(
    readonly port: LauncherPort,
    readonly changesRoot: string,
    readonly renderModelPreview?: RenderModelPreviewFn,
    readonly confirm?: AgentControlConfirm,
  ) {}

  /** Abort in-flight tasks. Later calls use a fresh signal. */
  abortWork() {
    this.abort.abort()
    this.abort = new AbortController()
  }

  async call(name: string, raw: unknown): Promise<CommandResult<unknown>> {
    if (isDeniedCommandName(name) || (AGENT_CONTROL_DENYLIST as readonly string[]).includes(name)) {
      return failure(agentError('denied', `Command is denied: ${name}`, { retryable: false }))
    }
    const command = commandByName(name)
    if (!command)
      return failure(agentError('denied', `Unknown command: ${name}`, { retryable: false }))
    if (requiresMcpConfirmation(name, (raw ?? {}) as Record<string, unknown>)) {
      // Invalid arguments fail validation below without bothering the user.
      const valid = command.inputSchema.safeParse(raw ?? {}).success
      if (valid) {
        const accepted = await askLauncherUser(
          this.confirm,
          buildConfirmationPayload(name, raw ?? {}, command.description),
        )
        if (!accepted) {
          return failure(
            agentError(
              'denied',
              this.confirm
                ? `The launcher user did not allow ${name}. Nothing was changed.`
                : `${name} needs the launcher user to confirm it, but no confirmation is available. Nothing was changed.`,
              { retryable: false },
            ),
          )
        }
      }
    }
    return command.run(raw ?? {}, this.getDeps())
  }

  toolList() {
    return agentCommands.map((command) => ({
      name: command.name,
      description: command.description,
      inputSchema: command.inputSchema,
    }))
  }

  getDeps(): ControlDeps {
    return {
      port: this.port,
      changesRoot: this.changesRoot,
      tasks: this.tasks,
      signal: this.abort.signal,
      renderModelPreview: this.renderModelPreview,
    }
  }
}
