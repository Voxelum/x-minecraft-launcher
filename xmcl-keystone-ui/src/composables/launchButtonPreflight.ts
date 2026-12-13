/** Cancellation is not a launch: never block it behind login or settings flush. */
export async function runLaunchButtonPreflight<T = void>(
  cancelLaunch: boolean,
  abort: () => void,
  listeners: Iterable<(context?: T) => void | Promise<void>>,
  context?: T,
) {
  if (cancelLaunch) {
    abort()
    return false
  }
  for (const listener of listeners) {
    try {
      await listener(context)
    } catch {
      return false
    }
  }
  return true
}
