export type ServiceFailureCategory =
  | 'cancelled'
  | 'download'
  | 'disk-full'
  | 'permission'
  | 'postprocess'
  | 'version-parse'
  | 'modpack-invalid'
  | 'java-missing'
  | 'java-invalid'
  | 'version-missing'
  | 'spawn-failed'
  | 'auth'
  | 'checksum'
  | 'unresolved-files'
  | 'upstream-conflict'
  | 'unknown'

const networkCodes = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENETDOWN',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
])

const networkNames = new Set([
  'DownloadAggregateError',
  'InstallFileDownloadError',
  'NetworkException',
  'ConnectTimeoutError',
  'BodyTimeoutError',
  'HeadersTimeoutError',
  'SocketError',
  'DNSNotFoundError',
])

const ALLOWED_EXCEPTION_TYPES = new Set([
  'cancelled',
  'userCancel',
  'httpException',
  'networkException',
  'versionMetadataFetchFailed',
  'invalidModpack',
  'requireModpackAFile',
  'modpackNotFound',
  'launchNoProperJava',
  'launchInvalidJavaPath',
  'launchBadJavaVersion',
  'launchJavaNoPermission',
  'launchNoVersionInstalled',
  'launchSpawnProcessFailed',
  'launchGeneralException',
  'launchBlocked',
  'launchNoUser',
  'userAcquireMicrosoftTokenFailed',
  'userExchangeXboxTokenFailed',
  'userLoginMinecraftByXboxFailed',
  'userCheckGameOwnershipFailed',
  'fetchMinecraftProfileFailed',
  'loginInvalidCredentials',
  'loginInternetNotConnected',
  'loginReset',
  'loginTimeout',
  'loginGeneral',
  'bedrockInstallFailed',
  'bedrockNotInstalled',
  'bedrockUnsupportedPlatform',
  'instanceNotFound',
  'importSaveFailed',
])

const MAX_TRAVERSAL_DEPTH = 16

function classifyException(exception: Record<string, unknown>): ServiceFailureCategory | undefined {
  const exceptionType = exception.type
  if (typeof exceptionType !== 'string') return undefined
  if (
    exceptionType === 'userAcquireMicrosoftTokenFailed' &&
    exception.reason === 'USER_CANCELED'
  ) {
    return 'cancelled'
  }
  switch (exceptionType) {
    case 'cancelled':
    case 'userCancel':
      return 'cancelled'
    case 'httpException':
    case 'networkException':
    case 'versionMetadataFetchFailed':
      return 'download'
    case 'invalidModpack':
    case 'requireModpackAFile':
    case 'modpackNotFound':
      return 'modpack-invalid'
    case 'launchNoProperJava':
      return 'java-missing'
    case 'launchInvalidJavaPath':
    case 'launchBadJavaVersion':
      return 'java-invalid'
    case 'launchJavaNoPermission':
      return 'permission'
    case 'launchNoVersionInstalled':
      return 'version-missing'
    case 'launchSpawnProcessFailed':
    case 'launchGeneralException':
      return 'spawn-failed'
    case 'userAcquireMicrosoftTokenFailed':
    case 'userExchangeXboxTokenFailed':
    case 'userLoginMinecraftByXboxFailed':
    case 'userCheckGameOwnershipFailed':
    case 'fetchMinecraftProfileFailed':
    case 'loginInvalidCredentials':
    case 'loginInternetNotConnected':
    case 'loginReset':
    case 'loginTimeout':
    case 'loginGeneral':
      return 'auth'
    default:
      return undefined
  }
}

export function getServiceExceptionType(
  error: unknown,
  seen = new Set<object>(),
  depth = 0,
): string | undefined {
  if (depth > MAX_TRAVERSAL_DEPTH) return undefined
  if (Array.isArray(error)) {
    if (seen.has(error)) return undefined
    seen.add(error)
    for (const item of error) {
      const found = getServiceExceptionType(item, seen, depth + 1)
      if (found) return found
    }
    return undefined
  }
  if (!error || typeof error !== 'object') return undefined
  if (seen.has(error)) return undefined
  seen.add(error)
  const value = error as Record<string, unknown>
  const exception = value.exception
  if (
    exception &&
    typeof exception === 'object' &&
    typeof (exception as Record<string, unknown>).type === 'string'
  ) {
    const rawType = (exception as Record<string, unknown>).type as string
    return ALLOWED_EXCEPTION_TYPES.has(rawType) ? rawType : 'other'
  }
  if (Array.isArray(value.errors)) {
    const nested = getServiceExceptionType(value.errors, seen, depth + 1)
    if (nested) return nested
  }
  return value.cause ? getServiceExceptionType(value.cause, seen, depth + 1) : undefined
}

export function getServiceFailureCategory(
  error: unknown,
  seen = new Set<object>(),
  depth = 0,
): ServiceFailureCategory {
  if (depth > MAX_TRAVERSAL_DEPTH) return 'unknown'
  if (Array.isArray(error)) {
    if (seen.has(error)) return 'unknown'
    seen.add(error)
    return firstKnown(error, seen, depth + 1)
  }
  if (!error || typeof error !== 'object') return 'unknown'
  if (seen.has(error)) return 'unknown'
  seen.add(error)
  const value = error as Record<string, unknown>
  if (value.name === 'AbortError' || value.code === 'ABORT_ERR') return 'cancelled'
  if (value.code === 'ENOSPC') return 'disk-full'
  if (value.code === 'EPERM' || value.code === 'EACCES' || value.code === 'EROFS') return 'permission'
  if (value.name === 'ChecksumNotMatchError') return 'checksum'
  if (value.name === 'UnresolvedInstanceFilesError') return 'unresolved-files'
  if (value.name === 'InstanceUpstreamError') return 'upstream-conflict'
  if (value.name === 'InvalidZipFile' || value.name === 'InvalidZipFileError') return 'modpack-invalid'
  if (value.name === 'ProcessExitError') return 'postprocess'
  if (typeof value.name === 'string' && ['MissingVersionJson', 'CorruptedVersionJson', 'BadVersionJson'].includes(value.name)) {
    return 'version-parse'
  }
  const exception = value.exception
  if (exception && typeof exception === 'object') {
    const classified = classifyException(exception as Record<string, unknown>)
    if (classified === 'cancelled') return 'cancelled'
    if (classified && classified !== 'auth') return classified
    // For auth exceptions, check if nested cause is explicit cancellation before returning 'auth'
    if (classified === 'auth') {
      if (value.cause && getServiceFailureCategory(value.cause, seen, depth + 1) === 'cancelled') {
        return 'cancelled'
      }
      return 'auth'
    }
  }
  // Prefer specific nested causes (e.g. disk-full, permission, cancelled, checksum)
  // before falling back to outer download wrapper names like DownloadAggregateError.
  if (Array.isArray(value.errors)) {
    const nested = firstKnown(value.errors, seen, depth + 1)
    if (nested !== 'unknown') return nested
  }
  if (value.cause) {
    const causeCat = getServiceFailureCategory(value.cause, seen, depth + 1)
    if (causeCat !== 'unknown') return causeCat
  }
  if (typeof value.code === 'string' && networkCodes.has(value.code)) return 'download'
  if (typeof value.name === 'string' && networkNames.has(value.name)) return 'download'
  return 'unknown'
}

function firstKnown(
  errors: unknown[],
  seen: Set<object>,
  depth: number,
): ServiceFailureCategory {
  for (const error of errors) {
    const category = getServiceFailureCategory(error, seen, depth)
    if (category !== 'unknown') return category
  }
  return 'unknown'
}
