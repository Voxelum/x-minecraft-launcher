import { lstat, realpath } from 'fs/promises'
import { dirname, extname, isAbsolute, join, relative, resolve } from 'path'

async function resolveExistingDirectory(directory: string): Promise<string> {
  const missing: string[] = []
  let current = resolve(directory)
  while (true) {
    try {
      const canonical = await realpath(current)
      const info = await lstat(canonical)
      if (!info.isDirectory() || info.isSymbolicLink()) {
        throw new Error('Screenshot directory contains a link or incompatible file type')
      }
      return missing.length ? join(canonical, ...missing.reverse()) : canonical
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      const parent = dirname(current)
      if (parent === current) return resolve(directory)
      missing.push(relative(parent, current))
      current = parent
    }
  }
}

/** Require an existing regular image immediately inside the selected screenshot root. */
export async function safeScreenshotPath(instancePath: string, url: string): Promise<string> {
  const parsed = new URL(url)
  const requested = parsed.searchParams.get('path')
  if (parsed.origin !== 'http://launcher' || parsed.pathname !== '/media' || !requested || !isAbsolute(requested)) {
    throw new Error('Invalid screenshot URL')
  }
  const root = resolve(instancePath, 'screenshots')
  const target = resolve(requested)
  const name = relative(root, target)
  if (!name || name.includes('/') || name.includes('\\') || name.includes(':') || name.includes('\0') || name === '..' || isAbsolute(name) ||
    !['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp'].includes(extname(name).toLowerCase())) {
    throw new Error('Screenshot is outside the selected instance')
  }
  await assertScreenshotDirectory(root)
  const info = await lstat(target)
  if (!info.isFile() || info.isSymbolicLink()) throw new Error('Screenshot is not a regular file')
  return target
}

/** Check the screenshots directory itself and its canonical ancestor chain. */
export async function assertScreenshotDirectory(directory: string): Promise<void> {
  const target = resolve(directory)
  const parent = await resolveExistingDirectory(dirname(target))
  const canonicalTarget = join(parent, relative(dirname(target), target))
  const info = await lstat(canonicalTarget).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return undefined
    throw e
  })
  if (info && (!info.isDirectory() || info.isSymbolicLink())) {
    throw new Error('Screenshot directory contains a link or incompatible file type')
  }
}
