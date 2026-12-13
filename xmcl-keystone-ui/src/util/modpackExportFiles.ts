import type { InstanceFile } from '@xmcl/instance'
import type { ExportFileDirective } from '@xmcl/runtime-api'

export interface FileEnvMap {
  [path: string]: { client: string; server: string }
}

/**
 * Build export file directives independently of which UI tab (`client` vs `server`) is active.
 */
export function buildModpackExportFiles(
  clientFiles: InstanceFile[],
  selectedClientPaths: readonly string[],
  serverFiles: InstanceFile[],
  selectedServerPaths: readonly string[],
  environments: FileEnvMap,
): ExportFileDirective[] {
  const selectedClient = new Set(selectedClientPaths)
  const clientDirectives: ExportFileDirective[] = clientFiles
    .filter((file) => selectedClient.has(file.path))
    .map((file) => ({
      path: file.path,
      env: environments[file.path] ? { ...environments[file.path] } : undefined,
    }) as ExportFileDirective)

  const selectedServer = new Set(selectedServerPaths)
  const serverDirectives: ExportFileDirective[] = serverFiles
    .filter((file) => selectedServer.has(file.path))
    .map((file) => ({
      path: file.path,
      source: `server/${file.path}`,
      override: true,
      env: { client: 'unsupported' as const, server: 'required' as const },
    }))

  return [...clientDirectives, ...serverDirectives]
}

/**
 * Build the combined list of files for exporting a standalone runnable server folder:
 * - Includes selected `<instance>/server/*` override files
 * - Includes selected server-compatible client files (mods/configs/scripts/kubejs/defaultconfigs/plugins)
 *   whose `env.server !== 'unsupported'`, with `<instance>/server/*` winning on path collisions.
 */
export function buildStandaloneServerFolderFiles(
  clientFiles: InstanceFile[],
  selectedClientPaths: readonly string[],
  serverFiles: InstanceFile[],
  selectedServerPaths: readonly string[],
  environments: FileEnvMap,
): InstanceFile[] {
  const serverRoots = ['mods/', 'config/', 'defaultconfigs/', 'kubejs/', 'scripts/', 'plugins/']
  const selectedServer = new Set(selectedServerPaths)
  const chosenServerFiles = serverFiles.filter((file) => selectedServer.has(file.path))
  const serverPathSet = new Set(chosenServerFiles.map((file) => file.path))

  const selectedClient = new Set(selectedClientPaths)
  const sharedClientFiles = clientFiles.filter((file) => {
    if (!selectedClient.has(file.path)) return false
    if (serverPathSet.has(file.path)) return false
    if (!serverRoots.some((root) => file.path.startsWith(root))) return false
    const env = environments[file.path]
    if (env?.server === 'unsupported') return false
    return true
  })

  return [...sharedClientFiles, ...chosenServerFiles]
}

/**
 * Default client files to select when no prior selection is saved.
 * Excludes `options.txt` and `optionsof.txt` so pack authors don't accidentally ship
 * their personal keybinds/graphics settings by default.
 */
export function getDefaultClientExportFiles(files: InstanceFile[]): string[] {
  return files
    .filter(
      (file) =>
        file.path.startsWith('resourcepacks') ||
        file.path.startsWith('mods') ||
        file.path.startsWith('config') ||
        file.path.startsWith('scripts') ||
        file.path.startsWith('shaderpacks') ||
        file.path.startsWith('theme.json') ||
        file.path.startsWith('theme'),
    )
    .filter((file) => !file.path.endsWith('.disabled'))
    .map((file) => file.path)
}
