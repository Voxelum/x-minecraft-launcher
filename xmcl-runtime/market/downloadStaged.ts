import { DownloadOptions, download } from '@xmcl/file-transfer'
import { mkdir, mkdtemp, rename, rm } from 'fs/promises'
import { basename, dirname, join } from 'path'

/**
 * Download to a private staging directory on the destination filesystem, then
 * publish the full payload with an atomic rename. This keeps the market's
 * resume check from mistaking a partial download for a completed file.
 * Concurrent attempts never share staging files, and a failed attempt leaves
 * any existing destination (including another attempt's result) untouched.
 */
export async function downloadStaged(options: DownloadOptions, hooks?: {
  /** Validate the private file before it can replace the destination. */
  verify?: (pending: string) => Promise<void>
  /** Stop sibling work immediately, before awaiting staging cleanup. */
  onFailure?: (error: unknown) => void
}): Promise<void> {
  const { destination, signal } = options
  signal?.throwIfAborted()
  const parent = dirname(destination)
  await mkdir(parent, { recursive: true })
  const staging = await mkdtemp(join(parent, '.pending-'))
  // Keep the original extension for file-transfer diagnostics.
  const pending = join(staging, basename(destination))
  try {
    await download({ ...options, destination: pending })
    if (hooks?.verify) {
      signal?.throwIfAborted()
      await hooks.verify(pending)
    }
    signal?.throwIfAborted()
    await rename(pending, destination)
  } catch (error) {
    hooks?.onFailure?.(error)
    throw error
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
  }
}
