/**
 * Readiness confirmation for a launched Minecraft server.
 *
 * The vanilla `Done (...)` log line is not a reliable ready signal on modded
 * servers — Forge/NeoForge can emit it while mods are still finishing async
 * work — so the probe confirms readiness with a Server List Ping instead: the
 * status handshake only completes once the server is actually serving. It
 * polls every `intervalMs` until the server answers, then falls back to
 * treating the log line as sufficient after `fallbackMs`, so the UI never
 * deadlocks when the port is unreachable (firewall, unusual bind address).
 */
export interface ServerReadyProbeOptions {
  /** Resolves `true` once the server answers a Server List Ping. */
  isOnline: () => Promise<boolean>
  /** Returns `false` once the process is gone or startup failed; aborts. */
  isActive: () => boolean
  /** Invoked when the server is confirmed ready, or the fallback expired. */
  onReady: () => void
  intervalMs?: number
  fallbackMs?: number
  /**
   * Upper bound for a single attempt. An `isOnline` that never settles (a
   * hung socket read, a stuck IPC call) is treated as "not online" once the
   * cap elapses, so polling — and the fallback deadline — keep progressing
   * instead of freezing readiness detection forever.
   */
  attemptTimeoutMs?: number
}

export const READY_PROBE_INTERVAL_MS = 1_500
export const READY_PROBE_FALLBACK_MS = 30_000
export const READY_PROBE_ATTEMPT_TIMEOUT_MS = 10_000

export function useServerReadyProbe(options: ServerReadyProbeOptions) {
  const intervalMs = options.intervalMs ?? READY_PROBE_INTERVAL_MS
  const fallbackMs = options.fallbackMs ?? READY_PROBE_FALLBACK_MS
  const attemptTimeoutMs = options.attemptTimeoutMs ?? READY_PROBE_ATTEMPT_TIMEOUT_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  // True while a ping is in flight, so `isProbing()` covers the whole probe
  // lifecycle (in-flight and waiting between attempts), not just the wait.
  let probing = false
  // Bumped on every start/stop so an in-flight probe from a superseded run
  // (or a stopped one) can never flip readiness for a stale process.
  let generation = 0

  function stop() {
    generation += 1
    probing = false
    if (timer) clearTimeout(timer)
    timer = undefined
  }

  function start() {
    if (timer) return
    const current = ++generation
    const deadline = Date.now() + fallbackMs
    const probe = async () => {
      timer = undefined
      if (current !== generation || !options.isActive()) return
      probing = true
      let online = false
      let attemptTimer: ReturnType<typeof setTimeout> | undefined
      try {
        // Cap a single attempt: a never-settling isOnline must not freeze the
        // probe (the in-flight state also blocks re-arming elsewhere), so the
        // cap counts as "not online" and the loop keeps polling.
        online = await Promise.race([
          options.isOnline(),
          new Promise<false>((resolve) => {
            attemptTimer = setTimeout(() => resolve(false), attemptTimeoutMs)
          }),
        ])
      } catch {
        // A rejected probe counts as "not online yet"; keep polling.
      } finally {
        if (attemptTimer) clearTimeout(attemptTimer)
      }
      // State may have changed while the probe was in flight. A superseded
      // or stopped probe must not touch `probing` — whoever owns the current
      // generation has already managed it.
      if (current !== generation) return
      probing = false
      if (online || Date.now() >= deadline) {
        options.onReady()
        return
      }
      timer = setTimeout(() => void probe(), intervalMs)
    }
    void probe()
  }

  function isProbing() {
    return timer !== undefined || probing
  }

  return { start, stop, isProbing }
}
