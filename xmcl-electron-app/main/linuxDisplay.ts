import { existsSync } from 'fs'

export type LinuxDisplaySetupFailureReason =
  | 'no-graphical-session'
  | 'xwayland-missing'
  | 'xwayland-not-running'
  | 'environment-missing'
  | 'sandbox-denied'

export type LinuxDisplaySetupResult = {
  type: 'ready'
  env: NodeJS.ProcessEnv
  recovered: boolean
} | {
  type: 'unavailable'
  reason: LinuxDisplaySetupFailureReason
}

function wantsNativeWayland(env: NodeJS.ProcessEnv) {
  return env.GLFW_PLATFORM?.toLowerCase() === 'wayland'
}

export function hasLinuxGameDisplay(env: NodeJS.ProcessEnv) {
  return Boolean(env.DISPLAY || (env.WAYLAND_DISPLAY && wantsNativeWayland(env)))
}

export type LinuxGameEnvironmentSanitizeOptions = {
  /**
   * True when XMCL injected the X11 display itself (recovered from the
   * systemd user session) and the game should be forced onto X11: the
   * Wayland variables are then removed so the game cannot pick a native
   * Wayland path (#1869). When the game already inherited DISPLAY from the
   * user's session, the session's Wayland variables are the user's choice
   * and must be preserved — stripping them breaks LWJGL3/SDL3 stacks
   * (e.g. GTNH via lwjgl3ify), whose X11-EGL fallback fails to create a
   * context on some NVIDIA/Wayland configurations.
   */
  forceX11?: boolean
}

export function sanitizeLinuxGameEnvironment(
  env: NodeJS.ProcessEnv,
  options: LinuxGameEnvironmentSanitizeOptions = {},
): NodeJS.ProcessEnv {
  let changed = false
  const next: NodeJS.ProcessEnv = { ...env }

  if (options.forceX11 && next.DISPLAY && !wantsNativeWayland(next)) {
    if ('WAYLAND_DISPLAY' in next) {
      delete next.WAYLAND_DISPLAY
      changed = true
    }
    if ('EGL_PLATFORM' in next) {
      delete next.EGL_PLATFORM
      changed = true
    }
  }

  if (next.FLATPAK_ID && next.LD_LIBRARY_PATH) {
    const parts = next.LD_LIBRARY_PATH.split(':').filter(Boolean)
    const filtered = parts.filter((entry) => entry !== '/app/opt/xmcl' && !entry.startsWith('/app/opt/xmcl/'))
    if (filtered.length !== parts.length) {
      if (filtered.length > 0) {
        next.LD_LIBRARY_PATH = filtered.join(':')
      } else {
        delete next.LD_LIBRARY_PATH
      }
      changed = true
    }
  }

  return changed ? next : env
}

export interface LinuxDisplayDiagnostics {
  xwaylandAvailable: boolean
  x11SocketAvailable: boolean
}

export function parseSystemdUserEnvironment(output: string): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = {}
  for (const line of output.split(/\r?\n/g)) {
    const separator = line.indexOf('=')
    if (separator <= 0) continue
    const key = line.substring(0, separator)
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
    result[key] = line.substring(separator + 1)
  }
  return result
}

export function getLocalX11Socket(display: string): string | undefined {
  const match = /^(?:unix\/)?:(\d+)(?:\.\d+)?$/.exec(display)
  return match ? `/tmp/.X11-unix/X${match[1]}` : undefined
}

export function resolveLinuxDisplayEnvironment(
  env: NodeJS.ProcessEnv,
  sessionEnvironment: NodeJS.ProcessEnv,
  diagnostics: LinuxDisplayDiagnostics,
  exists: (path: string) => boolean = existsSync,
): LinuxDisplaySetupResult {
  if (hasLinuxGameDisplay(env)) {
    return { type: 'ready', env, recovered: false }
  }

  const display = sessionEnvironment.DISPLAY
  const socket = display ? getLocalX11Socket(display) : undefined
  if (display && socket && exists(socket)) {
    const recovered: NodeJS.ProcessEnv = { ...env, DISPLAY: display }
    for (const key of ['WAYLAND_DISPLAY', 'XDG_RUNTIME_DIR'] as const) {
      if (!recovered[key] && sessionEnvironment[key]) {
        recovered[key] = sessionEnvironment[key]
      }
    }
    const xauthority = sessionEnvironment.XAUTHORITY
    if (!recovered.XAUTHORITY && xauthority && exists(xauthority)) {
      recovered.XAUTHORITY = xauthority
    }
    return { type: 'ready', env: recovered, recovered: true }
  }

  if (env.FLATPAK_ID) {
    return { type: 'unavailable', reason: 'sandbox-denied' }
  }
  if (!env.WAYLAND_DISPLAY && !sessionEnvironment.WAYLAND_DISPLAY) {
    return { type: 'unavailable', reason: 'no-graphical-session' }
  }
  if (!diagnostics.x11SocketAvailable) {
    if (!diagnostics.xwaylandAvailable) {
      return { type: 'unavailable', reason: 'xwayland-missing' }
    }
    return { type: 'unavailable', reason: 'xwayland-not-running' }
  }
  return { type: 'unavailable', reason: 'environment-missing' }
}