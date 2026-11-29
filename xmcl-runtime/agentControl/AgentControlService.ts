import { AgentControlServiceKey, type AgentControlService as IAgentControlService } from '@xmcl/runtime-api'
import { Inject, LauncherAppKey, type LauncherApp } from '~/app'
import { AbstractService, ExposeServiceKey } from '~/service'
import { kSettings } from '~/settings'
import { resolveAgentControlConfig } from './agentControlConfig'
import { kAgentControl, type AgentControlHandle } from './runtime'

@ExposeServiceKey(AgentControlServiceKey)
export class AgentControlService extends AbstractService implements IAgentControlService {
  constructor(@Inject(LauncherAppKey) app: LauncherApp) {
    super(app)
  }

  private async context() {
    const settings = await this.app.registry.get(kSettings)
    const handle = await this.app.registry.get(kAgentControl) as AgentControlHandle
    return { settings, handle, config: resolveAgentControlConfig(settings) }
  }

  async getStatus() {
    const { handle, config } = await this.context()
    return handle.getStatus(config)
  }

  async revokeSession() {
    const { handle, config } = await this.context()
    await handle.revokeSession(config)
    return handle.getStatus(config)
  }
}
