import { lstat, realpath } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { isAbsolute, join, parse, sep } from 'node:path'

/** Linux only. Location hints for the child must never select a new host path to grant. */
export async function prepareLinuxMangoHud(
  host: NodeJS.ProcessEnv,
  child: Record<string, string>,
  accountHome: () => string = () => userInfo().homedir,
): Promise<string | undefined> {
  try {
    // HOME is normally filtered by the sandbox, not missing on the host. If absent,
    // use the OS account's home rather than the instance directory or a child override.
    const home = host.HOME || accountHome()
    if (!home || !isAbsolute(home) || home.includes('\0') || home.split(sep).includes('..')) return
    const configDir = join(home, '.config')
    if (join(home, '.') === parse(home).root) return
    child.HOME ??= home
    if (child.HOME !== home) return
    const config = join(configDir, 'MangoHud', 'MangoHud.conf')
    for (const env of [host, child]) {
      if (env.XDG_CONFIG_HOME !== undefined && env.XDG_CONFIG_HOME !== configDir) return
      if (env.MANGOHUD_CONFIGFILE !== undefined && env.MANGOHUD_CONFIGFILE !== config) return
    }
    // Reject aliases anywhere in this optional path, not only at the leaf. Read-only
    // sandbox paths may describe whole directories; only opt in a single regular file.
    if (await realpath(config) !== config) return
    const info = await lstat(config)
    if (info.isFile() && info.nlink === 1) return config
  } catch {
    // Missing config, inaccessible metadata, unavailable account lookup, etc.: no grant.
    // The optional HUD config must not prevent a normal sandboxed launch.
  }
}
