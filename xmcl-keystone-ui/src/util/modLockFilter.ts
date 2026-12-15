import type { ModLockIdentitySource } from '@xmcl/runtime-api'

/** A project can represent several installed versions, including disabled ones. */
export function isModProjectLocked(
  project: { installed: readonly ModLockIdentitySource[] },
  isModLocked: (file: ModLockIdentitySource) => boolean,
): boolean {
  return project.installed.some(isModLocked)
}
