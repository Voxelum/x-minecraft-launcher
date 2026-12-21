import { describe, test, expect } from 'vitest'
import type { JavaRecord } from '@xmcl/runtime-api'
import { resolvePinChoice, shouldClearPinOnRemove } from './javaPin'

const rec = (path: string): JavaRecord => ({
  path, version: '21', majorVersion: 21, valid: true,
})

describe('resolvePinChoice', () => {
  test('Auto sentinel (empty path) clears the pin', () => {
    expect(resolvePinChoice(rec(''))).toBeUndefined()
  })

  test('undefined value clears the pin', () => {
    expect(resolvePinChoice(undefined)).toBeUndefined()
  })

  test('a concrete JDK entry pins its path', () => {
    expect(resolvePinChoice(rec('/opt/jdk21'))).toBe('/opt/jdk21')
    expect(resolvePinChoice(rec('/opt/jdk17'))).toBe('/opt/jdk17')
  })

  test('re-picking the auto-resolved JDK pins it explicitly', () => {
    // Explicitly selecting the auto-allocated JDK is allowed: it freezes the
    // current behavior against later launcher-side changes.
    expect(resolvePinChoice(rec('/opt/jdk21'))).toBe('/opt/jdk21')
  })
})

describe('shouldClearPinOnRemove', () => {
  test('pin matches removed → clear', () => {
    expect(shouldClearPinOnRemove('/opt/jdk21', '/opt/jdk21')).toBe(true)
  })

  test('pin differs from removed → keep', () => {
    expect(shouldClearPinOnRemove('/opt/jdk17', '/opt/jdk21')).toBe(false)
  })

  test('no current pin → nothing to clear', () => {
    expect(shouldClearPinOnRemove('/opt/jdk21', undefined)).toBe(false)
    expect(shouldClearPinOnRemove('/opt/jdk21', '')).toBe(false)
  })

  test('no removed path (defensive) → keep', () => {
    expect(shouldClearPinOnRemove(undefined, '/opt/jdk21')).toBe(false)
    expect(shouldClearPinOnRemove('', '/opt/jdk21')).toBe(false)
  })
})
