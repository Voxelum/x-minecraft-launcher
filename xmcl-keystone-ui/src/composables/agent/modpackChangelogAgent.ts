import { Type } from '@earendil-works/pi-ai'
import { ref } from 'vue'
import { runOneShotToolCall } from './oneShot'
import { useAgentSettings } from './settings'

export interface ModpackReleaseProposal {
  version: string
  changelog: string
}

const PROPOSE_MODPACK_RELEASE_TOOL = {
  name: 'propose_modpack_release',
  description: 'Submit the final proposed version number and changelog for this modpack release. Call this exactly once, as the last step.',
  parameters: Type.Object({
    version: Type.String({ description: 'The proposed semantic version number for this release, e.g. 1.2.3.' }),
    changelog: Type.String({ description: 'The final changelog text, in Markdown.' }),
  }),
}

/**
 * A dedicated, stateless one-tool helper used to propose a version number and
 * changelog for a new modpack release, based on a mod/file diff and any
 * existing draft notes. Reuses the configured AI provider/model without
 * persisting conversation history or running compaction.
 */
export function useModpackChangelogAgent() {
  const settings = useAgentSettings()
  const running = ref(false)

  /**
   * Ask the AI to propose a version number and changelog.
   * @param _scopeKey Kept for call-site compatibility.
   * @param context Freeform context: instance info, current version, mod diff, and any existing draft notes.
   * @param instruction The user-facing instruction sent as the chat message.
   */
  async function generate(_scopeKey: string, context: string, instruction: string): Promise<ModpackReleaseProposal> {
    if (running.value) {
      throw new Error('Agent: a request is already in flight')
    }
    running.value = true
    try {
      const args = await runOneShotToolCall<{ version?: unknown; changelog?: unknown }>({
        agentId: 'modpack-changelog',
        role: 'modpack-changelog-main',
        locale: 'en',
        sessionContext: { releaseContext: context },
        tool: PROPOSE_MODPACK_RELEASE_TOOL,
        userPrompt: instruction,
        settings,
      })
      return {
        version: String(args.version ?? ''),
        changelog: String(args.changelog ?? ''),
      }
    } finally {
      running.value = false
    }
  }

  return {
    running,
    generate,
  }
}
