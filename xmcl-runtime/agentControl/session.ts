import {
  AGENT_CONTROL_DENYLIST,
  agentError,
  failure,
  isDeniedCommandName,
  type CommandResult,
} from '@xmcl/runtime-api'
import type { LauncherPort } from './port'
import { agentCommands, commandByName, type ControlDeps } from './registry'
import type { RenderModelPreviewFn } from './studioCommands'
import { TaskBook } from './tasks'

/**
 * Loopback tool host. There is no pairing step and no bearer token.
 * Any client that can open the loopback socket can call the tools while the server is enabled.
 */
export class AgentControlHost {
  private abort = new AbortController()
  readonly tasks = new TaskBook()

  constructor(
    readonly port: LauncherPort,
    readonly changesRoot: string,
    readonly renderModelPreview?: RenderModelPreviewFn,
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
