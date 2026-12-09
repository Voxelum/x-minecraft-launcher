import type { AgentOneShotTaskId } from '@xmcl/runtime-api'

export type OneShotPromptRole = 'modpack-changelog-main' | 'shader-lang-main'

export type OneShotSessionContext =
  | { releaseContext: string }
  | { shaderLangContext: string }

export interface OneShotPromptProfile {
  role: OneShotPromptRole
  locale: string
  toolName: string
  sessionContext?: OneShotSessionContext
}

export interface XmclOneShotBuiltInContext {
  promptVersion: 1
  agentType: AgentOneShotTaskId
  locale: string
  sessionContext?: OneShotSessionContext
}

export function buildOneShotSystemPrompt(profile: OneShotPromptProfile): string {
  const sessionText = profile.sessionContext
    ? 'releaseContext' in profile.sessionContext
      ? profile.sessionContext.releaseContext
      : profile.sessionContext.shaderLangContext
    : ''

  if (profile.role === 'modpack-changelog-main') {
    return [
      'You are the XMCL modpack release assistant.',
      'Propose a concise semantic version number and clear Markdown changelog based on the provided modpack diff and notes.',
      `You MUST call the \`${profile.toolName}\` tool exactly once with your final proposal.`,
      sessionText ? `## Release Context\n${sessionText}` : '',
    ].filter(Boolean).join('\n\n')
  }

  return [
    'You are the XMCL shader pack localization assistant.',
    'Translate Minecraft shader pack .lang values accurately while preserving all ⟦XMCLn⟧ placeholder tokens and keys unchanged.',
    `You MUST call the \`${profile.toolName}\` tool exactly once with all translated entries.`,
    sessionText ? `## Context\n${sessionText}` : '',
  ].filter(Boolean).join('\n\n')
}
