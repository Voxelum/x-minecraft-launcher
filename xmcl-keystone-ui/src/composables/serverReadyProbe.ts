/**
 * Readiness confirmation for a launched Minecraft server.
 *
 * The vanilla `Done (...)` log line is not a reliable ready signal on modded
 * servers — Forge/NeoForge can emit it while mods are still finishing async
 * work — so the probe confirms readiness with a Server List Ping instead: the
 * status handshake only completes once the server is actually serving. It
 * polls until the server answers, backing off between failed attempts so a
 * server that announced readiness early but is still loading is not pinged
 * in a tight loop (every handshake in that window is disconnected with a
 * "Server is still starting!" log line), then falls back to treating the
 * log line as sufficient after `fallbackMs`, so the UI never deadlocks when
 * the port is unreachable (firewall, unusual bind address).
 */
export interface ServerReadyProbeOptions {
  /** Resolves `true` once the server answers a Server List Ping. */
  isOnline: () => Promise<boolean>
  /** Returns `false` once the process is gone or startup failed; aborts. */
  isActive: () => boolean
  /** Invoked when the server is confirmed ready, or the fallback expired. */
  onReady: () => void
  intervalMs?: number
  /** Upper bound for the backoff between failed attempts; defaults to 10s. */
  maxIntervalMs?: number
  /**
   * Grace before the first attempt of a run. A modded server can emit the
   * ready line while FML is still loading, and pinging at that instant only
   * earns a "Server is still starting!" disconnect; waiting a short grace
   * lets quick-loading servers answer the first ping cleanly. Defaults to 0
   * (ping immediately); the dedicated-server page opts into a grace.
   */
  initialDelayMs?: number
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
/**
 * Upper bound for the backoff between failed attempts. A modded server can
 * emit the ready line while FML is still loading, and every handshake in
 * that window is disconnected with a "Server is still starting!" log line;
 * growing the gap keeps the server console quiet while the probe still
 * confirms readiness as soon as the server serves.
 */
export const READY_PROBE_MAX_INTERVAL_MS = 10_000
export const READY_PROBE_FALLBACK_MS = 30_000
export const READY_PROBE_ATTEMPT_TIMEOUT_MS = 10_000

export function useServerReadyProbe(options: ServerReadyProbeOptions) {
  const intervalMs = options.intervalMs ?? READY_PROBE_INTERVAL_MS
  const maxIntervalMs = options.maxIntervalMs ?? READY_PROBE_MAX_INTERVAL_MS
  const initialDelayMs = options.initialDelayMs ?? 0
  const fallbackMs = options.fallbackMs ?? READY_PROBE_FALLBACK_MS
  const attemptTimeoutMs = options.attemptTimeoutMs ?? READY_PROBE_ATTEMPT_TIMEOUT_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  // True while a ping is in flight, so `isProbing()` covers the whole probe
  // lifecycle (in-flight and waiting between attempts), not just the wait.
  let probing = false
  // Bumped on every start/stop so an in-flight probe from a superseded run
  // (or a stopped one) can never flip readiness for a stale process.
  let generation = 0
  // Consecutive failed attempts of the current run; drives the backoff
  // between retries.
  let failedAttempts = 0

  function stop() {
    generation += 1
    probing = false
    if (timer) clearTimeout(timer)
    timer = undefined
  }

  function start() {
    if (timer) return
    const current = ++generation
    failedAttempts = 0
    const deadline = Date.now() + fallbackMs
    const probe = async () => {
      timer = undefined
      if (current !== generation || !options.isActive()) return
      probing = true
      let online = false
      let attemptTimer: ReturnType<typeof setTimeout> | undefined
      try {
        // Grace before the first attempt of a run: pinging a server that has
        // only just announced the ready line can land inside the "still
        // starting" window and log a disconnect. A short grace lets
        // quick-loading servers answer the first ping cleanly. Skipped when
        // initialDelayMs is 0 (the default), so attempts stay immediate.
        if (failedAttempts === 0 && initialDelayMs > 0) {
          await new Promise<void>((resolve) => {
            attemptTimer = setTimeout(resolve, initialDelayMs)
          })
          if (current !== generation) return
        }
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
      // Back off between attempts: a server that announced the ready line
      // early but is still loading answers every handshake with a
      // "Server is still starting!" disconnect, so hammering it at the base
      // cadence floods its console. The gap doubles per failed attempt,
      // capped, while the fallback deadline still bounds the whole probe.
      failedAttempts += 1
      const delay = Math.min(intervalMs * 2 ** (failedAttempts - 1), maxIntervalMs)
      timer = setTimeout(() => void probe(), delay)
    }
    void probe()
  }

  function isProbing() {
    return timer !== undefined || probing
  }

  return { start, stop, isProbing }
}
