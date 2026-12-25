import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { getMediaIconPath } from '../instance/instanceIcon'

/** Which input wins when materializing `server-icon.png` before a launch. */
export type ServerIconSource = 'picker' | 'preserve' | undefined

/** Host capabilities the icon write paths need: fetch for remote icons plus
 *  an optional converter for formats the vanilla server cannot decode. */
export type ServerIconApp = {
  fetch: (url: string) => Promise<Response>
  toPng?: (bytes: Buffer) => Promise<Buffer | undefined>
}

/**
 * Priority chain for the in-game server list icon:
 * 1. an explicit picker selection always wins (user intent);
 * 2. otherwise a `server-icon.png` already on disk (bundled with the server
 *    pack, seeded from the instance icon at install time, or placed manually)
 *    is preserved untouched;
 * 3. otherwise nothing is written and the client shows its default icon.
 */
export function pickServerIconSource(options: {
  serverIcon?: string
  serverIconFileExists: boolean
}): ServerIconSource {
  if (options.serverIcon) return 'picker'
  if (options.serverIconFileExists) return 'preserve'
  return undefined
}

function hasScheme(icon: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(icon)
}

/**
 * Read the bytes behind an icon reference: an in-folder (relative or absolute)
 * file, a `http://launcher/media?path=` URL, a `data:image/` URL, or a remote
 * http(s) URL fetched through the app.
 */
export async function readIconBytes(
  app: { fetch: (url: string) => Promise<Response> },
  icon: string,
  instancePath: string,
): Promise<Buffer | undefined> {
  try {
    const mediaPath = getMediaIconPath(icon)
    if (mediaPath) return await readFile(mediaPath)
    if (!hasScheme(icon)) {
      return await readFile(isAbsolute(icon) ? icon : join(instancePath, icon))
    }
    if (icon.startsWith('data:image/')) {
      const comma = icon.indexOf(',')
      if (comma < 0) return undefined
      return Buffer.from(icon.substring(comma + 1), 'base64')
    }
    const response = await app.fetch(icon)
    if (!response.ok) return undefined
    return Buffer.from(await response.arrayBuffer())
  } catch {
    return undefined
  }
}

/** Vanilla servers (1.12.2 validates it strictly) require a 64x64 icon. */
export const SERVER_ICON_SIZE = 64

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/**
 * Whether the bytes start with the PNG signature. Vanilla only decodes PNGs
 * for `server-icon.png` and logs `Couldn't load server icon` when the file is
 * present but undecodable, so nothing else may ever be planted there.
 */
export function isPngBytes(bytes: Buffer): boolean {
  return bytes.length >= PNG_MAGIC.length && PNG_MAGIC.every((byte, index) => bytes[index] === byte)
}

/**
 * Parse the PNG IHDR header for the pixel size; undefined when the bytes are
 * not a PNG with a readable header.
 */
export function pngSize(bytes: Buffer): { width: number; height: number } | undefined {
  if (bytes.length < 24 || !isPngBytes(bytes)) return undefined
  const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15])
  if (chunk !== 'IHDR') return undefined
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

/**
 * Resolve icon bytes to something the vanilla server accepts: a PNG that is
 * already exactly {@link SERVER_ICON_SIZE} squared passes through untouched;
 * anything else (wrong size, other format) goes through the host converter,
 * which must return a 64x64 PNG, otherwise the write is skipped.
 */
export async function toServerIconPng(app: ServerIconApp, bytes: Buffer): Promise<Buffer | undefined> {
  const size = pngSize(bytes)
  if (size && size.width === SERVER_ICON_SIZE && size.height === SERVER_ICON_SIZE) return bytes
  if (!app.toPng) return undefined
  const converted = await app.toPng(bytes)
  if (!converted || !isPngBytes(converted)) return undefined
  const convertedSize = pngSize(converted)
  if (!convertedSize || convertedSize.width !== SERVER_ICON_SIZE || convertedSize.height !== SERVER_ICON_SIZE) {
    return undefined
  }
  return converted
}

/**
 * Write the picker selection to `<gameDirectory>/server-icon.png` following
 * {@link pickServerIconSource}. Returns whether a file was written. Never
 * deletes an existing file; only the picker selection may overwrite it.
 * Sources that are not a 64x64 PNG are converted through
 * {@link ServerIconApp.toPng} when the host provides a converter, and
 * skipped otherwise; an existing file the server cannot use is repaired the
 * same way instead of being preserved.
 */
export async function materializeServerIcon(
  app: ServerIconApp,
  instance: { path: string; serverConfig?: { serverIcon?: string } },
  gameDirectory: string,
): Promise<boolean> {
  const target = join(gameDirectory, 'server-icon.png')
  const source = pickServerIconSource({
    serverIcon: instance.serverConfig?.serverIcon,
    serverIconFileExists: existsSync(target),
  })
  if (source === 'picker') {
    const value = instance.serverConfig?.serverIcon
    if (!value) return false
    const bytes = await readIconBytes(app, value, instance.path)
    const plantable = bytes ? await toServerIconPng(app, bytes) : undefined
    if (!plantable) return false
    await writeFile(target, plantable)
    return true
  }
  // Preserve: keep only files the server can actually use. Wrong-sized or
  // undecodable ones get repaired through the host converter when possible.
  if (source === 'preserve') {
    const existing = await readFile(target)
    const repaired = await toServerIconPng(app, existing)
    if (!repaired || repaired === existing) return false
    await writeFile(target, repaired)
    return true
  }
  return false
}


/**
 * Copy the instance icon into `<gameDirectory>/server-icon.png` right after
 * install when the pack does not bundle one, so the in-game server list icon
 * is on disk before the first launch instead of only after it. Sources that
 * are not a 64x64 PNG are converted through {@link ServerIconApp.toPng} when
 * the host provides a converter, and skipped otherwise.
 */
export async function seedServerIconFromInstanceIcon(
  app: ServerIconApp,
  instancePath: string,
  instanceIcon: string | undefined,
): Promise<boolean> {
  const target = join(instancePath, 'server-icon.png')
  if (existsSync(target)) return false
  if (!instanceIcon) return false
  const bytes = await readIconBytes(app, instanceIcon, instancePath)
  const plantable = bytes ? await toServerIconPng(app, bytes) : undefined
  if (!plantable) return false
  await writeFile(target, plantable)
  return true
}
