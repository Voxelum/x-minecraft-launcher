import { join } from 'path'
import { readdir, stat } from 'fs/promises'

/** Parse the VmRSS line (kilobytes) of a /proc/<pid>/status dump. */
export function parseProcVmRssKb(text: string): number | undefined {
  const m = /VmRSS:\s+(\d+)\s*kB/.exec(text)
  if (!m) return undefined
  const kb = Number.parseInt(m[1], 10)
  return Number.isFinite(kb) ? kb : undefined
}

/** Parse the memory-usage column of `tasklist /FO CSV` output (e.g. `"1,234 K"`). */
export function parseTasklistMemKb(csv: string): number | undefined {
  const line = csv.trim().split(/\r?\n/).filter(Boolean).pop()
  if (!line) return undefined
  const m = /([\d,]+)\s*K"?\s*$/.exec(line)
  if (!m) return undefined
  const kb = Number.parseInt(m[1].replace(/,/g, ''), 10)
  return Number.isFinite(kb) ? kb : undefined
}

/**
 * Parse `/proc/<pid>/stat` for the CPU time (utime + stime, seconds) and the
 * process start time (ticks since boot, converted to seconds). Field 2 (comm)
 * may contain spaces and parentheses, so parsing starts after the last `)`.
 */
export function parseProcStatCpuAndStart(text: string): { cpuSeconds: number; startTimeSeconds: number } | undefined {
  const close = text.lastIndexOf(')')
  if (close < 0) return undefined
  const fields = text.substring(close + 1).trim().split(/\s+/)
  // Token index is field number minus 3 (pid, comm and state are stripped):
  // fields 14/15 (utime/stime) are tokens 11/12, field 22 (starttime) token 19.
  const utime = Number.parseInt(fields[11], 10)
  const stime = Number.parseInt(fields[12], 10)
  const start = Number.parseInt(fields[19], 10)
  if (!Number.isFinite(utime) || !Number.isFinite(stime) || !Number.isFinite(start)) return undefined
  return { cpuSeconds: (utime + stime) / 100, startTimeSeconds: start / 100 }
}

/** Parse the first field of `/proc/uptime` (seconds since boot). */
export function parseProcUptimeSeconds(text: string): number | undefined {
  const m = /^\s*([\d.]+)/.exec(text)
  if (!m) return undefined
  const seconds = Number.parseFloat(m[1])
  return Number.isFinite(seconds) ? seconds : undefined
}

/** Parse a `ps -o time=` cumulative CPU time token (`[[dd-]hh:]mm:ss[.cc]`). */
export function parsePsTimeSeconds(text: string): number | undefined {
  const token = text.trim().split(/\s+/)[0]
  if (!token) return undefined
  const parts = token.split(':').map((part) => Number.parseFloat(part))
  if (parts.length < 2 || parts.some((part) => !Number.isFinite(part))) return undefined
  let seconds = 0
  let unit = 1
  for (let index = parts.length - 1; index >= 0; index--) {
    seconds += parts[index] * unit
    unit *= 60
  }
  return seconds
}

/** Parse a `ps -o etime=` elapsed time token (`[[dd-]hh:]mm:ss`). */
export function parsePsElapsedSeconds(text: string): number | undefined {
  let token = text.trim().split(/\s+/)[0]
  if (!token) return undefined
  let days = 0
  const dash = token.indexOf('-')
  if (dash >= 0) {
    days = Number.parseInt(token.substring(0, dash), 10)
    token = token.substring(dash + 1)
  }
  const parts = token.split(':').map((part) => Number.parseFloat(part))
  if (parts.length < 2 || parts.some((part) => !Number.isFinite(part))) return undefined
  let seconds = days * 86400
  let unit = 1
  for (let index = parts.length - 1; index >= 0; index--) {
    seconds += parts[index] * unit
    unit *= 60
  }
  return seconds
}

/**
 * CPU utilization percent between two cumulative CPU-time samples:
 * delta CPU seconds over delta wall seconds, times 100. Undefined when the
 * window is invalid or the counters went backwards (process restart / pid
 * reuse).
 */
export function computeCpuPercent(
  previous: { cpuSeconds: number; wall: number } | undefined,
  current: { cpuSeconds: number; wall: number },
): number | undefined {
  if (!previous) return undefined
  const wallDelta = current.wall - previous.wall
  const cpuDelta = current.cpuSeconds - previous.cpuSeconds
  if (wallDelta <= 0 || cpuDelta < 0) return undefined
  return (cpuDelta / wallDelta) * 100
}

/**
 * Total size in bytes of a directory tree (the server's footprint on disk).
 * Unreadable entries contribute nothing instead of failing the walk.
 */
export async function directorySize(root: string): Promise<number> {
  let total = 0
  const stack = [root]
  while (stack.length > 0) {
    const current = stack.pop() as string
    const entries = await readdir(current, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(full)
      } else if (entry.isFile()) {
        const info = await stat(full).catch(() => undefined)
        if (info) total += info.size
      }
    }
  }
  return total
}
