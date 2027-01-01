import { createServer } from 'node:net'

/** The port a vanilla dedicated server listens on when unset. */
export const DEFAULT_SERVER_PORT = 25565

/**
 * Parse a Java-style properties document (e.g. `server.properties`) into a
 * record. Comment lines (`#`, `!`) and blank lines are skipped, keys and
 * values are trimmed, and only the first `=` separates them so values may
 * contain further `=` characters (MOTDs, for example).
 */
export function parseServerProperties(content: string): Record<string, string> {
  const result: Record<string, string> = {}
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue
    const separator = trimmed.indexOf('=')
    if (separator <= 0) continue
    const key = trimmed.slice(0, separator).trim()
    if (!key) continue
    result[key] = trimmed.slice(separator + 1).trim()
  }
  return result
}

/** Keys in Java properties files conventionally avoid exotic characters. */
const PROPERTY_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/**
 * Replace `key`'s value in a properties document, preserving comments,
 * ordering, and every other line, or append the key when it is missing.
 * Values must be single-line; a missing file simply starts a new document.
 */
export function setServerPropertyInContent(content: string, key: string, value: string): string {
  if (!PROPERTY_KEY_PATTERN.test(key)) {
    throw new TypeError(`Invalid server property key: ${key}`)
  }
  if (/[\r\n]/.test(value)) {
    throw new TypeError('Server property values must be a single line')
  }
  const endsWithNewline = content === '' || content.endsWith('\n')
  const lines = content.split(/\r?\n/)
  if (endsWithNewline && lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  let replaced = false
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue
    const separator = trimmed.indexOf('=')
    if (separator <= 0) continue
    if (trimmed.slice(0, separator).trim() !== key) continue
    lines[i] = `${key}=${value}`
    replaced = true
    break
  }
  if (!replaced) lines.push(`${key}=${value}`)
  return lines.join('\n') + '\n'
}

/** Resolve the listen port from parsed properties, clamped to the valid range. */
export function getServerPort(properties: Record<string, string>): number {
  const port = Number.parseInt(properties['server-port'] ?? '', 10)
  if (!Number.isFinite(port)) return DEFAULT_SERVER_PORT
  return Math.min(65535, Math.max(1, port))
}

/**
 * True when `port` can be bound right now. Used to warn about conflicts
 * before a dedicated server is spawned. Any bind failure (port in use,
 * privileged port without permission, ...) is reported as unavailable,
 * because the server process would hit the same wall.
 */
export function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer()
    server.once('error', () => resolve(false))
    server.once('listening', () => server.close(() => resolve(true)))
    server.listen(port)
  })
}
