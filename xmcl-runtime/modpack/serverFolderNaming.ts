import { mkdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import filenamify from 'filenamify'
import { isSystemError } from '@xmcl/utils'

/**
 * Create the instance folder for a server pack installation under `root`.
 * On collision the shared " (n)" suffix is appended so duplicate installs
 * stay human-differentiable instead of producing a bare "Name1" that is
 * indistinguishable from "Name" -- the same rule the client-side
 * `InstanceService.getCandidatePath` applies.
 */
export async function createServerFolder(root: string, name: string, fallback: string) {
  await mkdir(root, { recursive: true })
  const base = filenamify(name, { replacement: '_' }) || fallback
  let path = join(root, base)
  for (let suffix = 2; ; suffix++) {
    try {
      await mkdir(path)
      return path
    } catch (error) {
      if (!isSystemError(error) || error.code !== 'EEXIST') throw error
      path = join(root, `${base} (${suffix})`)
    }
  }
}

/**
 * Keep the display name in sync with a possibly-suffixed server folder: when
 * `createServerFolder` appended the shared " (n)" collision suffix, mirror it
 * into the instance name so duplicate installs stay human-differentiable --
 * the same rule the client-side `InstanceService.createInstance` applies.
 */
export function syncServerInstanceName(name: string, path: string): string {
  const base = filenamify(name, { replacement: '_' })
  const folder = basename(path)
  return folder === base ? name : folder
}