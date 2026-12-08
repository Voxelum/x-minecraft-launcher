import { CancelledException, NetworkErrorCode, NetworkException, type Exception, type ExceptionBase } from '@xmcl/runtime-api'
import { isSystemError, type SystemError } from '@xmcl/utils'
import { Dispatcher, errors } from 'undici'
import { isExpectedMicrosoftOAuthError, toMicrosoftTokenException } from '~/user/accountSystems/MicrosoftAuthErrors'
import { isExpectedXmclAccountApiError, XmclAccountException } from '~/xmclAccount/XmclAccountErrors'
export { AnyError, isSystemError } from '@xmcl/utils'
export type { SystemError } from '@xmcl/utils'

const thirdPartyHttpErrorNames = new Set([
  'ModerinthApiError', 'ModrinthApiError', 'CurseforgeApiError',
  'YggdrasilError', 'MojangFriendsError', 'MojangApiError',
])

/** Classify an expected SDK failure without changing its public IPC fields. */
function preserveErrorShape<T extends Exception<ExceptionBase>>(exception: T, source: Error): T {
  // Older renderer code reads the raw SDK name/status/message/description;
  // the additional typed payload is for classification, not a replacement.
  const { exception: details } = exception
  Object.assign(exception, source)
  Object.assign(exception, { name: source.name, message: source.message, stack: source.stack, exception: details })
  return exception
}

export function getThirdPartyHttpException(error: Error) {
  if (!thirdPartyHttpErrorNames.has(error.name)) return undefined
  const { status, statusCode, url, body } = error as Error & {
    status?: number
    statusCode?: number
    url?: string
    body?: unknown
  }
  // Prefer the actual status to numbers that may appear in a response body.
  const statusValue = status ?? statusCode ?? Number(/(?:\bStatus[= ](\d{3})\b|^(\d{3}):)/i.exec(error.message)?.slice(1).find(Boolean))
  const isUpstreamFailure = Number.isInteger(statusValue) && statusValue >= 500 && statusValue < 600
  // Keep malformed requests (notably 400) visible; they can be launcher bugs.
  if (!isUpstreamFailure && ![401, 403, 404, 408, 429].includes(statusValue)) return undefined
  return preserveErrorShape(new NetworkException({
    type: 'httpException',
    code: NetworkErrorCode.HTTP_STATUS,
    method: '',
    url: url ?? '',
    statusCode: statusValue,
    body: body ?? '',
  }, error.message, { cause: error.cause }), error)
}

/** Convert common expected failures before service IPC reports unexpected errors. */
export function getNormalizeException(e: unknown) {
  if (!(e instanceof Error)) return undefined
  if (e.name === 'AbortError') {
    return new CancelledException({ type: 'cancelled' }, e.message, { cause: e.cause })
  }
  if (e.name === 'AuthCodeTimeoutError') {
    // The browser authorization timer is shared by Microsoft and Modrinth.
    return preserveErrorShape(new CancelledException({ type: 'cancelled' }, e.message, { cause: e.cause }), e)
  }
  if (e.name === 'XmclAccountApiError' && 'status' in e && 'code' in e &&
      typeof e.status === 'number' && typeof e.code === 'string' &&
      isExpectedXmclAccountApiError(e.status, e.code)) {
    return preserveErrorShape(new XmclAccountException(e.code), e)
  }
  if (isExpectedMicrosoftOAuthError(e)) {
    return toMicrosoftTokenException(e, e.message)
  }
  const thirdParty = getThirdPartyHttpException(e)
  if (thirdParty) return thirdParty

  if (e instanceof errors.UndiciError) return getNormalizedUndiciException(e)
  if (isSystemError(e)) return getNormalizedSystemError(e)

  const chromiumCode = /^net::ERR_((?:CONNECTION_|NETWORK_|INTERNET_|PROXY_|TUNNEL_|QUIC_|HTTP2_|SSL_|CERT_|DNS_)[A-Z0-9_]+|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|TIMED_OUT|FAILED)\b/.exec(e.message)?.[1]
  const transportCode = chromiumCode ??
    (e instanceof DOMException && e.name === 'TimeoutError' ? NetworkErrorCode.TIMED_OUT :
      e instanceof TypeError && /^fetch failed\b/.test(e.message) ? 'FETCH_FAILED' : undefined)
  if (transportCode) return new NetworkException({ type: 'networkException', code: transportCode }, e.message, { cause: e.cause })
}

function getNormalizedSystemError(e: SystemError) {
  if (e.code === 'ENOTFOUND' && e.syscall === 'getaddrinfo') {
    return new NetworkException({
      type: 'networkException',
      code: NetworkErrorCode.DNS_NOTFOUND,
    }, e.message)
  }
  if (e.code === 'ECONNRESET') {
    return new NetworkException({
      type: 'networkException',
      code: NetworkErrorCode.CONNECTION_RESET,
    }, e.message)
  }
}

function getNormalizedUndiciException(e: errors.UndiciError) {
  const options: Dispatcher.DispatchOptions | undefined = (e as any).options
  let body = '' as string | object
  if (e instanceof errors.ResponseError) {
    body = e.body || ''
  }
  let code: NetworkErrorCode | undefined
  if (e.code === 'UND_ERR_CONNECT_TIMEOUT') {
    code = NetworkErrorCode.CONNECTION_TIMED_OUT
  } else if (e.code === 'UND_ERR_SOCKET') {
    code = NetworkErrorCode.SOCKET_NOT_CONNECTED
  } else if (e.code === 'UND_ERR_HEADERS_TIMEOUT') {
    code = NetworkErrorCode.TIMED_OUT
  } else if (e.code === 'UND_ERR_BODY_TIMEOUT') {
    code = NetworkErrorCode.TIMED_OUT
  } else if (e.code === 'UND_ERR_RESPONSE_STATUS_CODE') {
    code = NetworkErrorCode.HTTP_STATUS
  }
  if (code === NetworkErrorCode.HTTP_STATUS) {
    // Diagnostics must not throw if the original request metadata is partial.
    const url = (e as any).url ?? (options ? URL.parse(options.path, options.origin as any)?.toString() : undefined)
    return new NetworkException({
      type: 'httpException',
      code,
      method: options?.method || '',
      url: url ?? '',
      statusCode: e instanceof errors.ResponseError ? e.statusCode : 0,
      body,
    }, e.message)
  }
  if (code) return new NetworkException({ type: 'networkException', code }, e.message)
}
