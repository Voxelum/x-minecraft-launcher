import { describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import {
  computeCpuPercent,
  directorySize,
  parseProcStatCpuAndStart,
  parseProcUptimeSeconds,
  parseProcVmRssKb,
  parsePsElapsedSeconds,
  parsePsTimeSeconds,
  parseTasklistMemKb,
} from './processStats'

describe('parseProcVmRssKb', () => {
  it('reads the VmRSS kilobytes', () => {
    const status = ['Name:\tjava', 'VmPeak:\t16000000 kB', 'VmRSS:\t 7013772 kB', 'Threads:\t42'].join('\n')
    expect(parseProcVmRssKb(status)).toBe(7013772)
  })

  it('returns undefined when the process has no VmRSS line', () => {
    expect(parseProcVmRssKb('Name:\tkthreadd\nState:\tS')).toBeUndefined()
  })
})

describe('parseTasklistMemKb', () => {
  it('reads the quoted memory column of tasklist CSV', () => {
    const csv = '"Image Name","PID","Session Name","Session#","Mem Usage"\r\n"java.exe","12345","Console","1","1,234,567 K"\r\n'
    expect(parseTasklistMemKb(csv)).toBe(1234567)
  })

  it('handles an unquoted memory column', () => {
    expect(parseTasklistMemKb('"java.exe","1","Console","1",512 K')).toBe(512)
  })

  it('returns undefined for empty or unrelated output', () => {
    expect(parseTasklistMemKb('')).toBeUndefined()
    expect(parseTasklistMemKb('INFO: No tasks are running which match the specified criteria.')).toBeUndefined()
  })
})

describe('parseProcStatCpuAndStart', () => {
  it('reads utime, stime and starttime from a realistic line', () => {
    const line = '369 (java) S 368 369 369 0 -1 1077936384 45678 9876 21 5 60000 12345 100 0 19 0 5000000 1234567 8765432 99'
    expect(parseProcStatCpuAndStart(line)).toEqual({ cpuSeconds: 723.45, startTimeSeconds: 87654.32 })
  })

  it('survives a comm field with spaces and parentheses', () => {
    const line = '369 (my java (server)) S 368 369 369 0 -1 0 0 0 0 0 1000 2000 0 0 0 0 0 0 3000000 0 0'
    const parsed = parseProcStatCpuAndStart(line)
    expect(parsed?.cpuSeconds).toBe(30)
    expect(parsed?.startTimeSeconds).toBe(30000)
  })

  it('returns undefined for garbage', () => {
    expect(parseProcStatCpuAndStart('')).toBeUndefined()
    expect(parseProcStatCpuAndStart('short line')).toBeUndefined()
  })
})

describe('parseProcUptimeSeconds', () => {
  it('reads the boot uptime', () => {
    expect(parseProcUptimeSeconds('123456.78 987654.32')).toBe(123456.78)
  })

  it('returns undefined for empty input', () => {
    expect(parseProcUptimeSeconds('')).toBeUndefined()
  })
})

describe('parsePsTimeSeconds', () => {
  it('parses mm:ss and hh:mm:ss forms', () => {
    expect(parsePsTimeSeconds('1:23.45')).toBeCloseTo(83.45)
    expect(parsePsTimeSeconds('23:45')).toBe(1425)
    expect(parsePsTimeSeconds('1:02:03')).toBe(3723)
  })

  it('returns undefined for empty input', () => {
    expect(parsePsTimeSeconds('')).toBeUndefined()
    expect(parsePsTimeSeconds('   ')).toBeUndefined()
  })
})

describe('parsePsElapsedSeconds', () => {
  it('parses the day-carrying etime form', () => {
    expect(parsePsElapsedSeconds('1-02:03:04')).toBe(93784)
    expect(parsePsElapsedSeconds('03:04')).toBe(184)
    expect(parsePsElapsedSeconds('00:12')).toBe(12)
  })

  it('returns undefined for empty input', () => {
    expect(parsePsElapsedSeconds('')).toBeUndefined()
  })
})

describe('computeCpuPercent', () => {
  it('has no reading on the first sample', () => {
    expect(computeCpuPercent(undefined, { cpuSeconds: 10, wall: 5 })).toBeUndefined()
  })

  it('divides the CPU delta by the wall delta', () => {
    expect(computeCpuPercent({ cpuSeconds: 10, wall: 0 }, { cpuSeconds: 15, wall: 5 })).toBe(100)
    expect(computeCpuPercent({ cpuSeconds: 10, wall: 0 }, { cpuSeconds: 10.5, wall: 10 })).toBe(5)
  })

  it('rejects backwards counters and zero windows', () => {
    expect(computeCpuPercent({ cpuSeconds: 15, wall: 0 }, { cpuSeconds: 10, wall: 5 })).toBeUndefined()
    expect(computeCpuPercent({ cpuSeconds: 10, wall: 5 }, { cpuSeconds: 15, wall: 5 })).toBeUndefined()
  })
})

describe('directorySize', () => {
  it('sums files across nested directories', async () => {
    const root = mkdtempSync(join(tmpdir(), 'xmcl-dirsize-'))
    try {
      mkdirSync(join(root, 'world'))
      writeFileSync(join(root, 'eula.txt'), 'x'.repeat(1000))
      writeFileSync(join(root, 'world', 'level.dat'), 'y'.repeat(2000))
      writeFileSync(join(root, 'world', 'deep.bin'), 'z'.repeat(3000))
      expect(await directorySize(root)).toBe(6000)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('returns zero for an empty directory', async () => {
    const root = mkdtempSync(join(tmpdir(), 'xmcl-dirsize-'))
    try {
      expect(await directorySize(root)).toBe(0)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
