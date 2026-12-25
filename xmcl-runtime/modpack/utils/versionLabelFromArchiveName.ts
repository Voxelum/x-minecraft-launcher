import { basename } from 'node:path'

/**
 * The version-like token carried by an archive basename, used as the pack
 * version label when the pack ships no manifest and the caller supplies no
 * label (e.g. "Break Out 2.21_server_files.zip" -> "2.21"). A token must
 * start outside a word/dot context and carry a dot, so embedded fragments
 * ("mc1.12.2") and bare builds ("17-26") are skipped.
 */
export function versionLabelFromArchiveName(archivePath: string): string | undefined {
  const base = basename(archivePath).replace(/\.(zip|mrpack|jar|7z|gz)$/i, '')
  const match = base.match(/(?<![A-Za-z0-9.])(\d+(?:\.\d+)+(?:[-+][0-9A-Za-z.]+)*)/)
  return match?.[1]
}