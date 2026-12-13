import type { ExportFileDirective } from '@xmcl/runtime-api'
import type { ZipFile } from 'yazl'

export interface ModpackExportArchives {
  curseforge?: ZipFile
  curseforgeServer?: ZipFile
  modrinth?: ZipFile
}

export function isServerOnlyExportFile(file: ExportFileDirective) {
  return file.env?.client === 'unsupported' && file.env.server !== 'unsupported'
}

export function isServerCompatibleExportFile(file: ExportFileDirective) {
  return file.env?.server !== 'unsupported'
}

export function getModrinthProfileFiles(
  files: ExportFileDirective[],
  profile: 'universal' | 'client' | 'server',
) {
  const clientFiles = files.filter(file => !isServerOnlyExportFile(file))
  const serverOnlyFiles = files.filter(isServerOnlyExportFile)
  if (profile === 'universal') return [...clientFiles, ...serverOnlyFiles]
  if (profile === 'client') {
    return clientFiles
      .filter(file => file.env?.client !== 'unsupported')
      .map(file => ({ ...file, env: undefined }))
  }

  // Server profile: include server-only files plus server-compatible shared files,
  // with server-only files winning on same-path collisions (e.g. server/config/shared.toml).
  const serverOnlyPaths = new Set(serverOnlyFiles.map(file => file.path))
  const sharedServerFiles = clientFiles.filter(
    file => !serverOnlyPaths.has(file.path) && isServerCompatibleExportFile(file),
  )
  return [...sharedServerFiles, ...serverOnlyFiles].map(file => ({ ...file, env: undefined }))
}

export function addExportFileAsOverride(
  archives: ModpackExportArchives,
  source: string,
  file: ExportFileDirective,
  serverOverridePaths?: ReadonlySet<string>,
) {
  if (isServerOnlyExportFile(file)) {
    archives.curseforgeServer?.addFile(source, file.path)
  } else {
    archives.curseforge?.addFile(source, `overrides/${file.path}`)
    if (isServerCompatibleExportFile(file) && !serverOverridePaths?.has(file.path)) {
      archives.curseforgeServer?.addFile(source, file.path)
    }
  }

  const modrinthDirectory = file.env?.client === 'unsupported'
    ? 'server-overrides'
    : file.env?.server === 'unsupported'
      ? 'client-overrides'
      : 'overrides'
  archives.modrinth?.addFile(source, `${modrinthDirectory}/${file.path}`)
}
