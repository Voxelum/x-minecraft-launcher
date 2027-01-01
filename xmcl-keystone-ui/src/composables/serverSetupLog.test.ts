import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import {
  bufferServerSetupOutput,
  clearBufferedServerSetupOutput,
  getBufferedServerSetupOutput,
} from './serverSetupLog'

describe('server setup log buffer', () => {
  it('accumulates provisioning lines per game directory', () => {
    const a = join(tmpdir(), 'xmcl-setuplog-a')
    const b = join(tmpdir(), 'xmcl-setuplog-b')
    bufferServerSetupOutput(a, '[XMCL] Preparing server...\n')
    bufferServerSetupOutput(a, '[XMCL] downloading\n')
    bufferServerSetupOutput(b, 'other\n')
    expect(getBufferedServerSetupOutput(a)).toBe('[XMCL] Preparing server...\n[XMCL] downloading\n')
    expect(getBufferedServerSetupOutput(b)).toBe('other\n')
    clearBufferedServerSetupOutput(a)
    expect(getBufferedServerSetupOutput(a)).toBe('')
    expect(getBufferedServerSetupOutput(b)).toBe('other\n')
    clearBufferedServerSetupOutput(b)
  })

  it('keeps only the newest tail past the cap', () => {
    const dir = join(tmpdir(), 'xmcl-setuplog-cap')
    clearBufferedServerSetupOutput(dir)
    bufferServerSetupOutput(dir, 'x'.repeat(300 * 1024))
    bufferServerSetupOutput(dir, 'y'.repeat(300 * 1024))
    const buffered = getBufferedServerSetupOutput(dir)
    expect(buffered.length).toBe(256 * 1024)
    expect(buffered.endsWith('y'.repeat(256 * 1024))).toBe(true)
    expect(buffered.startsWith('x')).toBe(false)
    clearBufferedServerSetupOutput(dir)
  })

  it('ignores empty directories', () => {
    bufferServerSetupOutput('', 'noise')
    expect(getBufferedServerSetupOutput('')).toBe('')
  })
})