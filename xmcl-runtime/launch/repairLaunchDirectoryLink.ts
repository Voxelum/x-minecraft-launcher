import { isSystemError } from '@xmcl/utils'
import { constants } from 'fs'
import { copyFile, link, lstat, mkdtemp, realpath, rename, rmdir } from 'fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'path'

function isChild(path: string) {
  return path !== '' && path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path)
}

/** Recover a hardlink fallback that hit a directory at a launcher cache file path. */
export async function repairLaunchDirectoryLink(error: unknown, sourceRoot: string, destinationRoot: string) {
  if (!isSystemError(error) || error.code !== 'EISDIR' || error.syscall !== 'link' || !error.path) return false
  const source = error.path
  const destination = (error as NodeJS.ErrnoException & { dest?: string }).dest
  if (!destination) return false

  const leaf = relative(sourceRoot, source)
  if (!isChild(leaf) || relative(destinationRoot, destination) !== leaf) return false
  const parent = dirname(destination)
  const [sourceStat, destinationStat, rootStat] = await Promise.all(
    [source, destination, destinationRoot].map(path => lstat(path).catch(() => undefined)),
  )
  // Do not touch source directories or follow links at either leaf, or at the
  // root of the fallback destination. A directory on the source side needs
  // to be repaired by the installer, not by a launch link retry.
  if (!sourceStat?.isFile() || !destinationStat?.isDirectory() || !rootStat?.isDirectory()) return false
  const [realSourceRoot, realDestinationRoot, realParent] = await Promise.all(
    [sourceRoot, destinationRoot, parent].map(path => realpath(path)),
  )
  // Do not move something through a nested junction/symlink, or from the
  // shared source tree. Move only the exact conflicting destination entry.
  const fromSource = relative(realSourceRoot, realParent)
  const expectedParent = dirname(leaf)
  if (!fromSource || isChild(fromSource) ||
      relative(realDestinationRoot, realParent) !== (expectedParent === '.' ? '' : expectedParent)) return false

  const backup = await mkdtemp(join(parent, '.launch-link-backup-'))
  try {
    await rename(destination, join(backup, basename(destination)))
  } catch (e) {
    // Only remove our still-empty backup container. Never delete user files.
    await rmdir(backup).catch(() => undefined)
    throw e
  }

  // Retry just this file. Other files in the directory walk may still be
  // running. Never replace a destination created by a concurrent writer.
  await link(source, destination).catch(async (e) => {
    if (!isSystemError(e) || (e.code !== 'EXDEV' && e.code !== 'EPERM')) throw e
    await copyFile(source, destination, constants.COPYFILE_EXCL)
  })
  return true
}
