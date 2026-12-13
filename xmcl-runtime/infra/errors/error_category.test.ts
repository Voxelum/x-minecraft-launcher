import { describe, expect, it } from 'vitest'
import { getServiceExceptionType, getServiceFailureCategory } from './error_category'

describe('getServiceFailureCategory', () => {
  it('classifies nested download errors without using their message', () => {
    expect(getServiceFailureCategory(new AggregateError([
      Object.assign(new Error('private path'), { name: 'InstallFileDownloadError', code: 'ECONNRESET' }),
    ]))).toBe('download')
  })

  it('prefers actionable nested causes (disk-full, permission, cancelled) over outer download wrappers', () => {
    const wrapped = Object.assign(new Error('download aggregate'), {
      name: 'DownloadAggregateError',
      errors: [Object.assign(new Error('no space'), { code: 'ENOSPC' })],
    })
    expect(getServiceFailureCategory(wrapped)).toBe('disk-full')
  })

  it('handles cyclic error causes without overflowing the stack', () => {
    const a: any = new Error('cycle')
    a.cause = a
    expect(getServiceFailureCategory(a)).toBe('unknown')
    expect(getServiceExceptionType(a)).toBeUndefined()
  })

  it('classifies actionable local, unresolved, and postprocess failures', () => {
    expect(getServiceFailureCategory({ code: 'ENOSPC' })).toBe('disk-full')
    expect(getServiceFailureCategory({ code: 'EACCES' })).toBe('permission')
    expect(getServiceFailureCategory({ name: 'ProcessExitError' })).toBe('postprocess')
    expect(getServiceFailureCategory({ name: 'MissingVersionJson' })).toBe('version-parse')
    expect(getServiceFailureCategory({ name: 'ChecksumNotMatchError' })).toBe('checksum')
    expect(getServiceFailureCategory({ name: 'UnresolvedInstanceFilesError' })).toBe('unresolved-files')
    expect(getServiceFailureCategory({ name: 'InstanceUpstreamError' })).toBe('upstream-conflict')
  })

  it('classifies structured LaunchException, ModpackException, and UserException types including USER_CANCELED', () => {
    expect(getServiceFailureCategory({ exception: { type: 'launchNoProperJava' } })).toBe('java-missing')
    expect(getServiceFailureCategory({ exception: { type: 'launchInvalidJavaPath' } })).toBe('java-invalid')
    expect(getServiceFailureCategory({ exception: { type: 'launchNoVersionInstalled' } })).toBe('version-missing')
    expect(getServiceFailureCategory({ exception: { type: 'launchSpawnProcessFailed' } })).toBe('spawn-failed')
    expect(getServiceFailureCategory({ exception: { type: 'launchJavaNoPermission' } })).toBe('permission')
    expect(getServiceFailureCategory({ exception: { type: 'invalidModpack' } })).toBe('modpack-invalid')
    expect(getServiceFailureCategory({ exception: { type: 'userExchangeXboxTokenFailed' } })).toBe('auth')
    expect(getServiceFailureCategory({ exception: { type: 'userAcquireMicrosoftTokenFailed', reason: 'USER_CANCELED' } })).toBe('cancelled')
    expect(getServiceFailureCategory({
      exception: { type: 'userAcquireMicrosoftTokenFailed' },
      cause: { name: 'AbortError' },
    })).toBe('cancelled')
    expect(getServiceFailureCategory({ exception: { type: 'userCancel' } })).toBe('cancelled')
  })

  it('clamps unknown exception types to bounded "other" without leaking filenames', () => {
    expect(getServiceExceptionType({ exception: { type: 'launchNoProperJava' } })).toBe('launchNoProperJava')
    expect(getServiceExceptionType({ cause: { exception: { type: 'invalidModpack' } } })).toBe('invalidModpack')
    expect(getServiceExceptionType({ exception: { type: 'private-pack.jar' } })).toBe('other')
    expect(getServiceExceptionType({ exception: { type: 'bad value with spaces' } })).toBe('other')
  })
})
