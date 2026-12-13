import type { ServerOptions } from '@xmcl/core'
import { ServerSSHExporter, type ServerExportFile } from '@xmcl/instance'

/**
 * Upload instance files to SSH server with progress tracking.
 */
export async function uploadSSH(
  exporter: ServerSSHExporter,
  serverDir: string,
  options: ServerOptions,
  files: Array<string | ServerExportFile>,
  signal?: AbortSignal,
): Promise<void> {
  signal?.addEventListener('abort', () => {
    exporter.abort()
  })

  await exporter.exportInstance(serverDir, options, files)
}
