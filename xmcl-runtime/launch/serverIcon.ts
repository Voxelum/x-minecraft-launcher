import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { getMediaIconPath } from '../instance/instanceIcon'

/** Which input wins when materializing `server-icon.png` before a launch. */
export type ServerIconSource = 'picker' | 'preserve' | 'instance' | undefined

/**
 * Priority chain for the in-game server list icon:
 * 1. an explicit picker selection always wins (user intent);
 * 2. otherwise a `server-icon.png` already on disk (bundled with the server
 *    pack, or placed manually) is preserved untouched;
 * 3. otherwise the instance icon seeds a fresh file;
 * 4. otherwise nothing is written and the client shows its default icon.
 */
export function pickServerIconSource(options: {
  serverIcon?: string
  instanceIcon?: string
  serverIconFileExists: boolean
}): ServerIconSource {
  if (options.serverIcon) return 'picker'
  if (options.serverIconFileExists) return 'preserve'
  if (options.instanceIcon) return 'instance'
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

/**
 * Seed `<gameDirectory>/server-icon.png` following {@link pickServerIconSource}.
 * Returns whether a file was written. Never deletes an existing file.
 */
export async function materializeServerIcon(
  app: { fetch: (url: string) => Promise<Response> },
  instance: { path: string; icon?: string; serverConfig?: { serverIcon?: string } },
  gameDirectory: string,
): Promise<boolean> {
  const target = join(gameDirectory, 'server-icon.png')
  const source = pickServerIconSource({
    serverIcon: instance.serverConfig?.serverIcon,
    instanceIcon: instance.icon,
    serverIconFileExists: existsSync(target),
  })
  if (!source || source === 'preserve') return false
  const value = source === 'picker' ? instance.serverConfig?.serverIcon : instance.icon
  if (!value) return false
  const bytes = await readIconBytes(app, value, instance.path)
  if (!bytes || bytes.length === 0) return false
  await writeFile(target, bytes)
  return true
}
