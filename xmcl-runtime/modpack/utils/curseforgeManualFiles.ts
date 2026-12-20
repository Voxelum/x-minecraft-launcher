import type { ModpackMissingFile } from '@xmcl/runtime-api'

/**
 * Minimal shape of a CurseForge file that we need to decide whether it must be downloaded by hand.
 */
export interface CurseforgeFileLike {
  id: number
  fileName: string
  /**
   * Present only when the author allows third-party download. CurseForge leaves it empty otherwise.
   */
  downloadUrl?: string | null
}

/**
 * Minimal shape of a CurseForge mod (project) that we need for the manual-download decision.
 */
export interface CurseforgeModLike {
  id: number
  name?: string
  /**
   * `false` means the author disabled third-party distribution (launchers cannot download the file).
   * `null` or `true` means distribution is allowed or unknown.
   */
  allowModDistribution: boolean | null
  links?: { websiteUrl?: string | null }
}

/**
 * Whether a CurseForge file can only be obtained by the user through the browser.
 *
 * We only treat a file as manual when CurseForge explicitly disallows distribution AND
 * no direct download url is provided. Unknown cases keep the previous behaviour (guessed CDN urls).
 */
export function isCurseforgeFileManualOnly(file: CurseforgeFileLike, mod: CurseforgeModLike | undefined): boolean {
  if (!mod) return false
  return !file.downloadUrl && mod.allowModDistribution === false
}

/**
 * Build the user-facing description of a file that must be downloaded manually.
 */
export function createCurseforgeMissingFile(
  path: string,
  file: CurseforgeFileLike,
  mod: CurseforgeModLike,
): ModpackMissingFile {
  return {
    path,
    fileName: file.fileName,
    projectId: mod.id,
    fileId: file.id,
    projectName: mod.name || undefined,
    projectUrl: mod.links?.websiteUrl || undefined,
  }
}
