import { resolveJavaWithDiagnostic } from '@xmcl/installer'
import type { Platform } from '@xmcl/runtime-api'
import { win32 } from 'path'

export const JAVA_PROBE_TIMEOUT = 5_000
const WINDOWS_JAVA_PROBE_RETRY_TIMEOUT = 15_000

/** Retry only timed-out probes of the standard Windows Java launcher names. */
export async function probeJavaVersion(javaPath: string, os: Platform['os']) {
  const diagnostic = await resolveJavaWithDiagnostic(javaPath, { timeout: JAVA_PROBE_TIMEOUT })
  if (diagnostic.timedOut && os === 'windows' && /^javaw?\.exe$/i.test(win32.basename(javaPath))) {
    // Cold starts can run into antivirus scanning, especially just after extraction.
    const retry = await resolveJavaWithDiagnostic(javaPath, { timeout: WINDOWS_JAVA_PROBE_RETRY_TIMEOUT })
    return { ...retry, timeoutMs: JAVA_PROBE_TIMEOUT + WINDOWS_JAVA_PROBE_RETRY_TIMEOUT }
  }
  return { ...diagnostic, timeoutMs: JAVA_PROBE_TIMEOUT }
}
