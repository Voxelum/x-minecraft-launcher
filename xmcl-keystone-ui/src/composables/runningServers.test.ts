import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { isServerLaunching, markServerLaunching, unmarkServerLaunching } from './runningServers'

describe('server launching registry', () => {
  it('tracks pre-spawn launches per game directory', () => {
    const path = join(tmpdir(), 'xmcl-registry-test')
    markServerLaunching(path)
    expect(isServerLaunching(path)).toBe(true)
    unmarkServerLaunching(path)
    expect(isServerLaunching(path)).toBe(false)
  })

  it('keeps unrelated directories untouched', () => {
    const path = join(tmpdir(), 'xmcl-registry-test-other')
    markServerLaunching(path)
    expect(isServerLaunching(join(tmpdir(), 'xmcl-registry-test-sibling'))).toBe(false)
    unmarkServerLaunching(path)
  })
})