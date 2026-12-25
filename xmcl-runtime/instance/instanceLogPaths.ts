import { join } from 'path'

/**
 * Candidate locations of a dedicated server's log file, in priority order:
 * standalone server instances keep the server tree at the instance root,
 * while a server launched inside a client instance lives under `server/`.
 */
export function serverLogCandidates(instancePath: string, name: string): string[] {
  return [join(instancePath, 'logs', name), join(instancePath, 'server', 'logs', name)]
}
