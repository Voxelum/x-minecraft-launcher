import { UserException } from '@xmcl/runtime-api'
import { MojangFriendsError, YggdrasilError } from '@xmcl/user'
import { AnyError } from '@xmcl/utils'
import { describe, expect, it, vi } from 'vitest'
import { XmclAccountApiError } from '~/xmclAccount/XmclAccountApi'
import { XmclAccountException } from '~/xmclAccount/XmclAccountErrors'
import { AbstractService, ExposeServiceKey } from './Service'
import { pluginServicesHandler } from './pluginServicesHandler'

const { trackRuntimeExceptionOnce } = vi.hoisted(() => ({ trackRuntimeExceptionOnce: vi.fn() }))
vi.mock('~/infra', () => ({
  trackRuntimeExceptionOnce,
  runWithServiceTrace: (_carrier: unknown, _service: string, _method: string, operation: () => unknown) => operation(),
  runWithRendererServiceTrace: (_carrier: unknown, _service: string, _method: string, operation: () => unknown) => operation(),
}))

@ExposeServiceKey('ExampleService')
class ExampleService extends AbstractService {}

function setup(failure: unknown, phase: 'initialize' | 'call' = 'call') {
  trackRuntimeExceptionOnce.mockClear()
  const handlers: Record<string, (...args: any[]) => Promise<unknown>> = {}
  const logger = { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
  const app = {
    getLogger: () => logger,
    registryDisposer: vi.fn(),
    registry: {
      register: vi.fn(),
      getOrCreate: async () => ({
        initialize: phase === 'initialize' ? vi.fn().mockRejectedValue(failure) : vi.fn(),
        run: vi.fn().mockRejectedValue(failure),
      }),
    },
    controller: { handle: (channel: string, handle: typeof handlers[string]) => { handlers[channel] = handle } },
    emit: vi.fn(),
  }
  pluginServicesHandler([ExampleService])(app as any, {} as any)
  return { handlers, logger, call: () => handlers['service-call']({ sender: {} }, 'ExampleService', 'run') }
}

describe('service IPC exception telemetry', () => {
  it.each([
    [new UserException({ type: 'invalidYggdrasilServiceUrl' }, 'Invalid service URL'), 'invalidYggdrasilServiceUrl'],
    [new XmclAccountException('xmcl_account_session_missing'), 'xmclAccount'],
    [new XmclAccountException('authorization_timeout'), 'xmclAccount'],
    [new XmclAccountApiError(402, 'insufficient_balance'), 'xmclAccount'],
    [new XmclAccountApiError(409, 'oauth_transaction_replayed'), 'xmclAccount'],
    [new XmclAccountApiError(502, 'provider_rejected'), 'xmclAccount'],
    [new AnyError('AuthError', 'post_request_failed: expired_token'), 'userAcquireMicrosoftTokenFailed'],
    [new AnyError('ClientAuthError', 'user_canceled: picker closed'), 'userAcquireMicrosoftTokenFailed'],
    [new Error('Microsoft authorization window was closed.'), 'userAcquireMicrosoftTokenFailed'],
    [new AnyError('MicrosoftOAuthAccountMismatch', 'Please choose the original account.'), 'userMicrosoftAccountMismatch'],
    [new YggdrasilError(500, '500: Internal Server Error'), 'httpException'],
    [new MojangFriendsError('Please retry', 429, {}), 'httpException'],
    [new AnyError('ModrinthApiError', 'Service unavailable', undefined, { status: 503 }), 'httpException'],
    [new TypeError('fetch failed'), 'networkException'],
    [new Error('net::ERR_QUIC_PROTOCOL_ERROR'), 'networkException'],
    [new DOMException('Timed out', 'TimeoutError'), 'networkException'],
  ])('logs %s locally without calling trackRuntimeExceptionOnce', async (failure, type) => {
    const { call, logger } = setup(failure)
    await expect(call()).resolves.toMatchObject({
      error: { origin: 'runtime-service', message: failure.message, exception: { type } },
    })
    expect(logger.warn).toHaveBeenCalledOnce()
    expect(logger.error).not.toHaveBeenCalled()
    expect(trackRuntimeExceptionOnce).not.toHaveBeenCalled()
  })

  it('also recognizes an expected transport failure during service initialization', async () => {
    const { call, logger } = setup(new TypeError('fetch failed'), 'initialize')
    await expect(call()).resolves.toMatchObject({ error: { exception: { type: 'networkException' } } })
    expect(logger.warn).toHaveBeenCalledOnce()
    expect(trackRuntimeExceptionOnce).not.toHaveBeenCalled()
  })

  it.each([new TypeError('Invalid URL'), new XmclAccountApiError(500, 'internal_error')])('reports unexpected failure %s', async (failure) => {
    const { logger, handlers } = setup(failure)
    await expect(handlers['service-call-traced']({ sender: {} }, { traceparent: 'unused' }, 'ExampleService', 'run')).resolves.toMatchObject({
      error: { origin: 'runtime-service', name: failure.name, message: failure.message },
    })
    expect(trackRuntimeExceptionOnce).toHaveBeenCalledExactlyOnceWith(failure, {
      'error.operation': 'service-call', 'rpc.service': 'ExampleService', 'rpc.method': 'run',
    })
    expect(logger.error).toHaveBeenCalledWith(failure, 'ExampleService')
  })
})
