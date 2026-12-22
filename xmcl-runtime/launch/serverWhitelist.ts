import type { ServerWhitelistPlayer } from '@xmcl/runtime-api'

/**
 * Parse a `whitelist.json` document into player entries. Malformed JSON
 * throws so callers can surface the problem instead of silently discarding
 * the file; unknown entry shapes are skipped.
 */
export function parseServerWhitelist(content: string): ServerWhitelistPlayer[] {
  const parsed = JSON.parse(content) as { entries?: unknown }
  const entries = Array.isArray(parsed?.entries) ? parsed.entries : []
  return entries
    .filter((entry): entry is { name: string; uuid?: unknown } =>
      typeof entry === 'object' && entry !== null && typeof (entry as { name?: unknown }).name === 'string')
    .map(entry => ({ name: entry.name, uuid: typeof entry.uuid === 'string' ? entry.uuid : '' }))
}

/** Serialize player entries into a `whitelist.json` document. */
export function serializeServerWhitelist(players: ServerWhitelistPlayer[]): string {
  return `${JSON.stringify(
    { entries: players.map(player => ({ uuid: player.uuid, name: player.name })), version: 1 },
    null,
    2,
  )}\n`
}
