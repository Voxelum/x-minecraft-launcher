import { kAgentSkillDirectory } from '@xmcl/runtime/agent/skills'
import { IS_DEV } from '@xmcl/runtime/constant'
import { join } from 'path'
import type { LauncherAppPlugin } from '~/app'

export function resolveAgentSkillDirectory(isDev: boolean, resourcesPath = process.resourcesPath) {
  return isDev
    ? join(__dirname, '..', 'main', 'agent-skills')
    : join(resourcesPath, 'agent-skills')
}

export const pluginAgentSkills: LauncherAppPlugin = (app) => {
  app.registry.register(kAgentSkillDirectory, resolveAgentSkillDirectory(IS_DEV))
}
