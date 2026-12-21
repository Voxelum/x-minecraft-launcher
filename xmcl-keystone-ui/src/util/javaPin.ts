import type { JavaRecord } from '@xmcl/runtime-api'

/**
 * Decide what to write into `instance.java` when the user clicks an entry
 * in the Java picker.
 *
 * The "Auto" sentinel (empty path) — or a missing record — means "clear the
 * pin / stay on auto". Any concrete JDK entry pins that exact path, including
 * the one the auto resolver currently picks: explicitly selecting the
 * auto-allocated JDK is a legitimate user choice that freezes the current
 * behavior against later launcher-side changes.
 *
 * Returns `undefined` to mean "clear the pin / stay on auto", or a string
 * path to write.
 */
export function resolvePinChoice(value: JavaRecord | undefined): string | undefined {
  if (!value || value.path === '') return undefined
  return value.path
}

/**
 * Decide whether removing `removed` from the Java catalogue should also
 * clear the instance's pinned Java path.
 *
 * True only when the pin currently points at the JDK being deleted; the
 * caller should then null out `instance.java` so the instance reverts to
 * auto-detection instead of holding a dangling reference.
 */
export function shouldClearPinOnRemove(
  removedPath: string | undefined,
  currentPin: string | undefined,
): boolean {
  if (!removedPath || !currentPin) return false
  return removedPath === currentPin
}
