import { parseManifest } from '@xmcl/installer'
import type { LaunchOptions } from '@xmcl/runtime-api'
import { filterEntries, open, readEntry } from '@xmcl/unzip'
import { isSystemError } from '@xmcl/utils'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { link, lstat, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { getForgeServerJar, runServerInstaller } from './serverPackArguments'

const SERVER_INSTALLER_NETWORK_FAILURE = /SocketTimeoutException|ConnectException|UnknownHostException|Read timed out|Connection refused|No route to host/i

/** Whether an installer failure looks like a transient network problem. */
export function isServerInstallerNetworkFailure(message: string): boolean {
  return SERVER_INSTALLER_NETWORK_FAILURE.test(message)
}

async function checksum(path: string) {
  const hash = createHash('sha1')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

async function missingFile(root: string, path: string): Promise<boolean> {
  let current = root
  for (const component of path.split(sep)) {
    current = join(current, component)
    try {
      const info = await lstat(current)
      if (info.isSymbolicLink()) throw new Error(`Server dependency is linked outside its standalone directory: ${path}`)
      if (current === join(root, path) && (!info.isFile() || info.size === 0)) {
        throw new Error(`Server dependency is not a usable file: ${path}`)
      }
    } catch (error) {
      if (isSystemError(error) && error.code === 'ENOENT') return true
      throw error
    }
  }
  return false
}

export async function repairForgeServer(
  options: Pick<LaunchOptions, 'java' | 'gameDirectory' | 'env'>,
  acquire: (jar: string) => Promise<{ path: string; cleanup: () => Promise<void> }>,
): Promise<void> {
  const root = options.gameDirectory
  const jar = await getForgeServerJar(root)
  if (!jar) return
  const zip = await open(join(root, jar))
  let classPath: string[]
  try {
    const [entry] = await filterEntries(zip, ['META-INF/MANIFEST.MF'])
    if (!entry || entry.uncompressedSize > 1024 * 1024) throw new Error('Forge server jar has no usable manifest')
    classPath = parseManifest((await readEntry(zip, entry)).toString('utf8').replace(/\r?\n/g, '\r\n')).classPath
  } finally {
    zip.close()
  }

  const missing: string[] = []
  for (const item of classPath) {
    const url = new URL(item, pathToFileURL(join(root, jar)))
    if (url.protocol !== 'file:' || url.host || url.search || url.hash) {
      throw new Error(`Unsupported Forge server class path entry: ${item}`)
    }
    const path = relative(root, fileURLToPath(url))
    if (!path || isAbsolute(path) || path === '..' || path.startsWith(`..${sep}`)) {
      throw new Error(`Forge server class path leaves the server directory: ${item}`)
    }
    if (await missingFile(root, path)) missing.push(path)
  }
  if (!missing.length) return
  for (const path of missing) {
    if (!path.startsWith(`libraries${sep}`) && !/^minecraft_server[^/\\]*\.jar$/i.test(path)) {
      throw new Error(`Cannot automatically repair unsupported Forge server dependency: ${path}`)
    }
  }

  const installer = await acquire(jar)
  try {
    for (let attempt = 1; ; attempt++) {
      let stage: string | undefined
      try {
        stage = await mkdtemp(join(root, '.xmcl-forge-repair-'))
        await runServerInstaller({ ...options, gameDirectory: stage }, installer.path, ['--installServer'])
        const stagedJar = await getForgeServerJar(stage)
        if (!stagedJar || await checksum(join(stage, stagedJar)) !== await checksum(join(root, jar))) {
          throw new Error('The official installer does not match the existing Forge server jar')
        }
        for (const path of missing) {
          if (await missingFile(stage, path)) throw new Error(`Forge installer did not provide server dependency: ${path}`)
        }
        for (const path of missing) {
          await mkdir(dirname(join(root, path)), { recursive: true })
          await link(join(stage, path), join(root, path))
        }
        break
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (!isServerInstallerNetworkFailure(message)) throw error
        // Downloads against the Mojang CDN time out often enough that one
        // retry gives the network a second chance before failing the launch.
        if (attempt >= 2) {
          throw new Error(`The Forge server installer could not reach its download servers (network error). Check the connection and launch again.

${message}`)
        }
        await new Promise((resolve) => setTimeout(resolve, 2000))
      } finally {
        if (stage) await rm(stage, { recursive: true, force: true })
      }
    }
  } finally {
    await installer.cleanup()
  }
}
