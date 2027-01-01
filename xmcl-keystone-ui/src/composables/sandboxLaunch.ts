import type { SandboxFallbackRequest } from '@xmcl/runtime-api'

/** Continue only the prepared launch. Never rerun the command, auth refresh or install workflow. */
export async function finishInteractiveLaunch(
  result: number | SandboxFallbackRequest | undefined,
  ask: (request: SandboxFallbackRequest) => Promise<boolean>,
  respond: (id: string, allow: boolean) => Promise<number | undefined>,
) {
  if (typeof result !== 'object') return result
  let allow = false
  try { allow = await ask(result) } finally {
    if (!allow) await respond(result.requestId, false)
  }
  return allow ? respond(result.requestId, true) : undefined
}
