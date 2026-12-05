import { lstat, realpath } from 'fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'path'

async function resolveExistingBase(path: string): Promise<string> {
  const missing: string[] = []
  let current = resolve(path)
  while (true) {
    try {
      const canonical = await realpath(current)
      return missing.length ? join(canonical, ...missing.reverse()) : canonical
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      const parent = dirname(current)
      if (parent === current) return resolve(path)
      missing.push(relative(parent, current))
      current = parent
    }
  }
}

/** Resolve an untrusted archive name without following existing links below root. */
export async function safeBackupPath(root: string, name: string, type: 'file' | 'directory' = 'file'): Promise<string> {
  const parts = name.split(/[\\/]/)
  if (!name || isAbsolute(name) || parts.some(p => !p || p === '.' || p === '..' || (p.includes(':') || p.includes('\0')))) {
    throw new Error('Invalid backup path')
  }
  const base = await resolveExistingBase(root)
  const rootStat = await lstat(base).catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return undefined
    throw e
  })
  if (rootStat && (!rootStat.isDirectory() || rootStat.isSymbolicLink())) {
    throw new Error('Backup target contains a link or incompatible file type')
  }
  const target = resolve(base, ...parts)
  const rel = relative(base, target)
  if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`)) {
    throw new Error('Backup path escapes its root')
  }
  let current = base
  for (let i = 0; i < parts.length; i++) {
    current = join(current, parts[i])
    const info = await lstat(current).catch((e: NodeJS.ErrnoException) => {
      if (e.code === 'ENOENT') return undefined
      throw e
    })
    if (!info) continue
    if (info.isSymbolicLink() || (i < parts.length - 1 || type === 'directory' ? !info.isDirectory() : !info.isFile())) {
      throw new Error('Backup target contains a link or incompatible file type')
    }
  }
  return target
}

export function validateInstanceFolder(name: string): void {
  if (!name || (/[\\/:<>"|?*]/.test(name) || [...name].some(c => c.charCodeAt(0) < 32)) || /[. ]$/.test(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) || name === '.' || name === '..') {
    throw new Error('Invalid backup instance folder')
  }
}
