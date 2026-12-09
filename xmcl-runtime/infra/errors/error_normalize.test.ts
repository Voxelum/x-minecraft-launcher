import { CancelledException, NetworkException, UserException } from '@xmcl/runtime-api'
import { CurseforgeApiError } from '@xmcl/curseforge'
import { ModerinthApiError } from '@xmcl/modrinth'
import { MojangFriendsError, YggdrasilError } from '@xmcl/user'
import { AnyError } from '@xmcl/utils'
import { describe, expect, it } from 'vitest'
import { errors } from 'undici'
import { XmclAccountApiError } from '~/xmclAccount/XmclAccountApi'
import { XmclAccountException } from '~/xmclAccount/XmclAccountErrors'
import { getNormalizeException } from './error_normalize'
import { getSerializedError } from './error_serialize'

const thirdPartyFailures = [
  [new ModerinthApiError('https://example.invalid', 503, 'unavailable'), 503],
  [new AnyError('ModrinthApiError', 'Not allowed', undefined, { status: 403, description: 'Not allowed' }), 403],
  [new CurseforgeApiError('https://example.invalid', 404, 'not found'), 404],
  [new YggdrasilError(500, '500:{"name":"Internal Server Error"}'), 500],
  [new MojangFriendsError('Request throttled', 429, {}), 429],
] as const

describe('getNormalizeException', () => {
  it.each([
    [new TypeError('fetch failed', { cause: new Error('socket closed') }), 'FETCH_FAILED'],
    [new Error('net::ERR_CONNECTION_RESET'), 'CONNECTION_RESET'],
    [new Error('net::ERR_QUIC_PROTOCOL_ERROR'), 'QUIC_PROTOCOL_ERROR'],
    [new DOMException('The operation timed out', 'TimeoutError'), 'TIMED_OUT'],
  ])('normalizes transport failure %s', (error, code) => {
    const normalized = getNormalizeException(error)
    expect(normalized).toBeInstanceOf(NetworkException)
    expect(normalized).toMatchObject({ message: error.message, cause: error.cause, exception: { type: 'networkException', code } })
  })

  it('keeps cancellation separate from transport failures', () => {
    expect(getNormalizeException(new DOMException('Cancelled', 'AbortError'))).toBeInstanceOf(CancelledException)
    expect(getNormalizeException(new AnyError('AuthCodeTimeoutError', 'Auth code is missing'))).toMatchObject({
      name: 'AuthCodeTimeoutError', message: 'Auth code is missing', exception: { type: 'cancelled' },
    })
  })

  it('does not fail while normalizing an Undici HTTP error with a relative path and no origin', () => {
    const failure = Object.assign(new errors.ResponseError('upstream unavailable', 503, { headers: {}, body: 'unavailable' }), {
      code: 'UND_ERR_RESPONSE_STATUS_CODE', options: { method: 'GET', path: '/incomplete-metadata' },
    })
    expect(getNormalizeException(failure)).toMatchObject({ exception: { type: 'httpException', statusCode: 503, url: '' } })
  })

  it.each(thirdPartyFailures)('preserves existing renderer fields for %s', async (error, statusCode) => {
    const normalized = getNormalizeException(error)
    expect(normalized).toBeInstanceOf(NetworkException)
    await expect(getSerializedError(normalized, {})).resolves.toMatchObject({
      ...await getSerializedError(error, {}),
      exception: { type: 'httpException', statusCode },
    })
  })

  it('preserves API error name, status, code, request ID, and merge ID', async () => {
    const original = new XmclAccountApiError(409, 'identity_conflict', 'r-1', 'merge-1')
    const normalized = getNormalizeException(original)
    expect(normalized).toBeInstanceOf(XmclAccountException)
    await expect(getSerializedError(normalized, {})).resolves.toMatchObject({
      ...await getSerializedError(original, {}),
      exception: { type: 'xmclAccount', code: 'identity_conflict' },
    })
  })

  it('normalizes raw Microsoft consent denials as user exceptions', () => {
    const error = new AnyError('MicrosoftOLoginMicrosoftError', 'The user has denied access to the scope requested by the client application.')
    const normalized = getNormalizeException(error)
    expect(normalized).toBeInstanceOf(UserException)
    expect(normalized?.message).toBe(error.message)
  })

  it.each([
    null,
    new TypeError('Invalid URL'),
    new Error('net::ERR_INVALID_URL'),
    new Error('Status=500'),
    new ModerinthApiError('https://example.invalid', 400, 'expected a number below 500'),
    new XmclAccountApiError(500, 'internal_error'),
    new XmclAccountApiError(500, 'insufficient_balance'),
    new XmclAccountApiError(400, 'unknown_validation_error'),
  ])('leaves unexpected errors alone: %s', (error) => {
    expect(getNormalizeException(error)).toBeUndefined()
  })
})
