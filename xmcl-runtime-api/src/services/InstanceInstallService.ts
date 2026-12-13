import type { InstanceFile, InstanceInstallManifest, InstanceUpstream } from '@xmcl/instance'
import type { WithDownload, WithProgress } from '@xmcl/installer'
import type { SharedState } from '../util/SharedState'
import type { Task, SubState } from '../task'
import type { ServiceKey } from './Service'

export interface InstallInstanceTrackerEvents {
  'install-instance.resolve': {}
  'install-instance.download': WithDownload<{ count: number }>
  'install-instance.unzip': WithProgress<{ count: number }>
  'install-instance.link': WithProgress<{ count: number }>
}

export interface InstallInstanceTask extends Task {
  type: 'installInstance'
  instancePath: string
  instanceName?: string
  fileName?: string
  icon?: string
  isUpdate?: boolean
  taskId?: string
  substate:
    | SubState<InstallInstanceTrackerEvents, 'install-instance.resolve'>
    | SubState<InstallInstanceTrackerEvents, 'install-instance.download'>
    | SubState<InstallInstanceTrackerEvents, 'install-instance.unzip'>
    | SubState<InstallInstanceTrackerEvents, 'install-instance.link'>
}

export type InstanceFileUpdate = {
  file: InstanceFile
  operation: 'add' | 'remove' | 'keep'
} | {
  file: InstanceFile
  operation: 'backup-add' | 'backup-remove'
}


export type InstallInstanceOptions = {
  /**
   * The instance path
   */
  path: string
  /**
   * The key of the file sources
   */
  upstream: InstanceUpstream
  /**
   * The files to update
   */
  files: Array<InstanceFile>
  /**
   * Allow replacing an existing instance-lock.json whose upstream differs from
   * `upstream` (e.g. explicit user-confirmed in-place update from a local zip).
   * When true, the existing lock's file list is still used as the diff baseline
   * so removed/replaced mods are properly cleaned up.
   */
  allowUpstreamSwitch?: boolean
  /**
   * Instance-relative file paths that the user explicitly deselected/skipped
   * (e.g. personal client settings like `options.txt`). These paths are omitted
   * from both the removal baseline and the target file list during delta
   * computation so they are neither overwritten nor deleted on disk.
   */
  excludePaths?: string[]
  /**
   * Passed into task to identify the task
   */
  id?: string
} | {
  /**
   * The instance path
   */
  path: string
  /**
   * The files to be removed
   */
  oldFiles: InstanceFile[]
  /**
   * The files to add
   */
  files: InstanceFile[]
  /**s
   * Passed into task to identify the task
   */
  id?: string
}

export class InstanceInstallStatus {
  instance = ''

  pendingFileCount: number = 0
  /**
   * Unresolved files in previous install
   */
  unresolvedFiles: InstanceFile[] = []

  pendingFileCountSet(count: number) {
    this.pendingFileCount = count
  }

  unresolvedFilesSet(files: InstanceFile[]) {
    this.unresolvedFiles = files
  }
}

export type InstallFileError = {
  name: 'ChecksumNotMatchError'
  file: InstanceFile
  expect: string
  actual: string
} | {
  name: 'UnpackZipFileNotFoundError'
  file: string
}

/**
 * Provide the abilities to import/export instance from/to modpack
 */
export interface InstanceInstallService {
  /** Add file changes to the pending instance install manifest. */
  stageInstanceFiles(options: Extract<InstallInstanceOptions, { oldFiles: InstanceFile[] }>): Promise<InstanceInstallManifest>
  /** Replace the pending manifest with an exact set of selected file changes. */
  setInstanceInstallManifest(options: Extract<InstallInstanceOptions, { oldFiles: InstanceFile[] }>): Promise<InstanceInstallManifest | undefined>
  /** Read the pending instance install manifest. */
  getInstanceInstallManifest(path: string): Promise<InstanceInstallManifest | undefined>
  /** Apply and clear the pending instance install manifest. */
  applyInstanceInstallManifest(path: string, id?: string): Promise<void>
  /** Discard the pending instance install manifest without applying it. */
  discardInstanceInstallManifest(path: string): Promise<void>
  /**
   * Install the instance files.
   *
   * You can use this function to ensure the files in this instance matched with your files manifest,
   *
   * like the files under
   * - mods
   * - configs
   * - resourcepacks
   * - shaderpacks
   * or any other files
   * 
   * Normally, you can use this to install the modpack and memorize the files with the generated lock file,
   * if the upstream is provided.
   *
   * If the upstream is not provided, it will only directly install the files into.
   * 
   * The files cannot be resolved won't fail this method, and they will be stored in the `unresolved-files.json` in the instance folder.
   * You can call the `checkInstanceInstall` to get the unresolved files.
   */
  installInstanceFiles(options: InstallInstanceOptions): Promise<void>
  /**
   * Preview the instance files update.
   */
  previewInstanceFiles(options: InstallInstanceOptions): Promise<InstanceFileUpdate[]>
  /**
   * Resume the instance installation. Usually, this method is used to resume the failed installation.
   *
   * This method might return the errors all the errors are checksum not matched.
   */
  resumeInstanceInstall(path: string, overrides?: InstanceFile[]): Promise<InstallFileError[] | void>
  /**
   * Check if this instance has any pending install
   *
   * @param path The instance path
   */
  watchInstanceInstall(path: string): Promise<SharedState<InstanceInstallStatus>>
  /**
   * Dismiss the unresolved files in the instance.
   * 
   * This method is used to remove the unresolved files as user is already handled them.
   *
   * @param path The instance path
   * @param files The relative paths of the unresolved files to dismiss. If not
   * provided, all unresolved files will be dismissed.
   */
  dismissUnresolvedFiles(path: string, files?: string[]): Promise<void>
}

export const InstanceInstallServiceKey: ServiceKey<InstanceInstallService> = 'InstanceInstallService'
