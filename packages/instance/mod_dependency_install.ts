import type { InstanceFile } from './files'

export interface InstalledModDependencyTarget {
  enabled: boolean
  hash?: string
  path: string
  fileName?: string
  modId?: string
  provideRuntime?: Record<string, string>
  modrinth?: { projectId: string }
  curseforge?: { projectId: number }
}

export type ModDependencyInstallation<TMod extends InstalledModDependencyTarget = InstalledModDependencyTarget> = [
  InstanceFile,
  TMod,
]

const LOADER_OR_VERSION_BOUNDARY = /[-_+. ](?:v?\d|mc\d|fabric|forge|neoforge|quilt|liteloader|rift)/i

function normalizeModFileBaseName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/')
  const base = normalized.slice(normalized.lastIndexOf('/') + 1)
  return base.replace(/\.disabled$/i, '')
}

function canonicalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function extractModNameStem(filePath: string): string {
  const fileName = normalizeModFileBaseName(filePath).replace(/\.jar$/i, '')
  const match = fileName.search(LOADER_OR_VERSION_BOUNDARY)
  const base = match > 0 ? fileName.slice(0, match) : fileName
  return canonicalizeToken(base)
}

export function getModDependencyIdentity(file: InstanceFile): string {
  if (file.modrinth) return `modrinth:${file.modrinth.projectId}`
  if (file.curseforge) return `curseforge:${file.curseforge.projectId}`
  return `path:${normalizeModFileBaseName(file.path).toLocaleLowerCase()}`
}

function collectInstalledModIndex(installedMods: readonly InstalledModDependencyTarget[], enabled = true) {
  const hashes = new Set<string>()
  const modrinthIds = new Set<string>()
  const curseforgeIds = new Set<number>()
  const fileNames = new Set<string>()
  const stems = new Set<string>()

  installedMods.forEach((mod) => {
    if (mod.enabled !== enabled) return
    if (mod.hash) hashes.add(mod.hash.toLowerCase())
    if (mod.modrinth?.projectId) modrinthIds.add(mod.modrinth.projectId)
    if (mod.curseforge?.projectId) curseforgeIds.add(mod.curseforge.projectId)
    fileNames.add(normalizeModFileBaseName(mod.path).toLowerCase())

    const tokens = [
      mod.modId ? canonicalizeToken(mod.modId) : '',
      extractModNameStem(mod.fileName || mod.path),
      ...Object.keys(mod.provideRuntime ?? {}).map(canonicalizeToken),
    ]
    tokens.filter(t => t.length >= 4).forEach(t => stems.add(t))
  })

  return { hashes, modrinthIds, curseforgeIds, fileNames, stems }
}

function matchesInstalledMod(file: InstanceFile, index: ReturnType<typeof collectInstalledModIndex>): boolean {
  const sha1 = file.hashes?.sha1?.toLowerCase()
  const fileName = normalizeModFileBaseName(file.path).toLowerCase()
  const stem = extractModNameStem(file.path)

  return Boolean(
    (sha1 && index.hashes.has(sha1)) ||
    (file.modrinth?.projectId && index.modrinthIds.has(file.modrinth.projectId)) ||
    (file.curseforge?.projectId && index.curseforgeIds.has(file.curseforge.projectId)) ||
    index.fileNames.has(fileName) ||
    (stem.length >= 4 && index.stems.has(stem)),
  )
}

/** A possible disabled match blocks unattended installation, but never satisfies a dependency. */
export function hasDisabledModDependencyMatch(
  file: InstanceFile,
  mods: readonly InstalledModDependencyTarget[],
): boolean {
  return matchesInstalledMod(file, collectInstalledModIndex(mods, false))
}

export function deduplicateModDependencyInstallations<TMod extends InstalledModDependencyTarget>(
  installations: ModDependencyInstallation<TMod>[],
  installedMods: readonly InstalledModDependencyTarget[] = [],
): ModDependencyInstallation<TMod>[] {
  const installedIndex = collectInstalledModIndex(installedMods)
  const seenIdentities = new Set<string>()
  const seenHashes = new Set<string>()
  const seenFileNames = new Set<string>()
  const seenStems = new Set<string>()

  return installations.filter(([file]) => {
    const identity = getModDependencyIdentity(file)
    const sha1 = file.hashes?.sha1?.toLowerCase()
    const fileName = normalizeModFileBaseName(file.path).toLowerCase()
    const stem = extractModNameStem(file.path)

    const alreadyInstalled = matchesInstalledMod(file, installedIndex)

    const alreadyQueued = Boolean(
      seenIdentities.has(identity) ||
      (sha1 && seenHashes.has(sha1)) ||
      seenFileNames.has(fileName) ||
      (stem.length >= 4 && seenStems.has(stem)),
    )

    if (alreadyInstalled || alreadyQueued) return false

    seenIdentities.add(identity)
    if (sha1) seenHashes.add(sha1)
    seenFileNames.add(fileName)
    if (stem.length >= 4) seenStems.add(stem)
    return true
  })
}

export interface RemoteModrinthDependencyRequirement {
  projectId: string
  versionId?: string
  requiredByProjectId: string
}

export interface RemoteCurseforgeDependencyRequirement {
  modId: number
  requiredByModId: number
}

/**
 * Collect missing required Modrinth dependencies from resolved installed mod versions.
 */
export function collectMissingModrinthDependencies(
  installedProjectIds: ReadonlySet<string>,
  resolvedVersions: Record<string, {
    project_id: string
    dependencies: Array<{
      project_id?: string | null
      version_id?: string | null
      dependency_type: string
    }>
  }>,
): RemoteModrinthDependencyRequirement[] {
  const byProject = new Map<string, RemoteModrinthDependencyRequirement>()
  for (const version of Object.values(resolvedVersions)) {
    for (const dep of version.dependencies) {
      if (dep.dependency_type !== 'required' || !dep.project_id) continue
      if (installedProjectIds.has(dep.project_id)) continue
      const existing = byProject.get(dep.project_id)
      if (dep.version_id) {
        byProject.set(dep.project_id, {
          projectId: dep.project_id,
          versionId: dep.version_id,
          requiredByProjectId: version.project_id,
        })
      } else if (!existing) {
        byProject.set(dep.project_id, {
          projectId: dep.project_id,
          requiredByProjectId: version.project_id,
        })
      }
    }
  }
  return Array.from(byProject.values())
}

/**
 * Collect missing required CurseForge dependencies from resolved installed mod files.
 * CurseForge FileRelationType.RequiredDependency === 3.
 */
export function collectMissingCurseforgeDependencies(
  installedModIds: ReadonlySet<number>,
  resolvedFiles: ReadonlyArray<{
    modId: number
    dependencies: Array<{
      modId: number
      relationType: number
    }>
  }>,
): RemoteCurseforgeDependencyRequirement[] {
  const byModId = new Map<number, RemoteCurseforgeDependencyRequirement>()
  for (const file of resolvedFiles) {
    for (const dep of file.dependencies) {
      if (dep.relationType !== 3) continue
      if (installedModIds.has(dep.modId)) continue
      if (!byModId.has(dep.modId)) {
        byModId.set(dep.modId, {
          modId: dep.modId,
          requiredByModId: file.modId,
        })
      }
    }
  }
  return Array.from(byModId.values())
}
