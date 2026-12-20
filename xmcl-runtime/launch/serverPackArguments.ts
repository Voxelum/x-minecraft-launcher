import type { LaunchOptions } from '@xmcl/runtime-api'
import { readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { isSystemError } from '@xmcl/utils'
import { spawn } from 'node:child_process'
import { readServerPackCreatorConfig, generateServerStarterJarArguments } from './serverPackCreator'

const pendingLoaderFile = '.xmcl-server-loader-installing'
const legacyPendingLoaderFile = '.xmcl-forge-installing'

export async function runServerInstaller(options: Pick<LaunchOptions, 'java' | 'gameDirectory' | 'env'>, installer: string, args: string[], onOutput?: (data: string) => void): Promise<void> {
  const child = spawn(options.java, ['-jar', installer, ...args], {
    cwd: options.gameDirectory,
    env: { ...process.env, ...options.env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  let output = ''
  let timedOut = false
  const append = (data: string) => { output = (output + data).slice(-128 * 1024); onOutput?.(data) }
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', append)
  child.stderr.on('data', append)
  const timer = setTimeout(() => {
    timedOut = true
    child.kill()
  }, 15 * 60 * 1000)
  try {
    await new Promise<void>((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (code, signal) => {
        if (code === 0 && !timedOut) resolve()
        else reject(new Error(`Server loader installer ${timedOut ? 'timed out' : `exited (${code ?? signal ?? 'unknown'})`}\n${output}`))
      })
    })
  } finally {
    clearTimeout(timer)
  }
}

export async function getForgeServerJar(root: string): Promise<string | undefined> {
  const target = await findServerPackTarget(root)
  const name = target?.args[0] === '-jar' ? target.args[1] : undefined
  return name && /^forge[^/]*\.jar$/i.test(name) ? name : undefined
}

async function getPendingLoader(root: string): Promise<{ version: string; path: string } | undefined> {
  let pending: { version: string; path: string } | undefined
  for (const name of [pendingLoaderFile, legacyPendingLoaderFile]) {
    const path = join(root, name)
    try {
      const version = await readFile(path, 'utf8')
      if (!version.trim() || pending) throw new Error('Invalid or conflicting incomplete server loader installation markers')
      pending = { version, path }
    } catch (error) {
      if (!isSystemError(error) || error.code !== 'ENOENT') throw error
    }
  }
  return pending
}

async function findArgFiles(directory: string, root: string): Promise<string[]> {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (isSystemError(error) && error.code === 'ENOENT') return []
    throw error
  }
  const filename = process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt'
  const result: string[] = []
  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) result.push(...await findArgFiles(path, root))
    else if (entry.isFile() && entry.name === filename) result.push(relative(root, path))
  }
  return result
}

// Recent NeoForge server installations can provide an executable server JAR
// in the Maven library directory without a platform-specific args file.
async function findNeoForgeServerJars(directory: string, root: string): Promise<string[]> {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (isSystemError(error) && error.code === 'ENOENT') return []
    throw error
  }
  const result: string[] = []
  for (const entry of entries) {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) result.push(...await findNeoForgeServerJars(path, root))
    else if (entry.isFile() && /^neoforge-[^/]+-server\.jar$/i.test(entry.name)) {
      result.push(relative(root, path))
    }
  }
  return result
}

interface ServerPackLoaderMetadata {
  loader: 'forge' | 'neoforge'
  version?: string
  minecraftVersion?: string
}

interface ServerLoaderArgumentFile {
  path: string
  loader: 'forge' | 'neoforge'
  version?: string
  minecraftVersion?: string
}

async function readServerPackLoaderMetadata(root: string): Promise<ServerPackLoaderMetadata | undefined> {
  const serverPackCreator = await readServerPackCreatorConfig(root)
  if (serverPackCreator) {
    if (serverPackCreator.modloader === 'Forge' || serverPackCreator.modloader === 'NeoForge') {
      return {
        loader: serverPackCreator.modloader === 'Forge' ? 'forge' : 'neoforge',
        version: serverPackCreator.modloaderVersion,
        minecraftVersion: serverPackCreator.minecraftVersion,
      }
    }
  }
  // CurseForge exports keep the selected loader in manifest.json. Modrinth
  // exports declare it in the dependencies object in modrinth.index.json.
  try {
    const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'))
    const primary = manifest.minecraft?.modLoaders?.find((item: { primary?: boolean }) => item.primary)
      ?? manifest.minecraft?.modLoaders?.[0]
    if (typeof primary?.id === 'string') {
      const match = /^(forge|neoforge)-(.+)$/i.exec(primary.id)
      if (match) {
        return {
          loader: match[1].toLowerCase() as ServerPackLoaderMetadata['loader'],
          version: match[2],
          minecraftVersion: typeof manifest.minecraft?.version === 'string' ? manifest.minecraft.version : undefined,
        }
      }
    }
  } catch (error) {
    if (!isSystemError(error) || error.code !== 'ENOENT') {
      if (!(error instanceof SyntaxError)) throw error
    }
  }

  try {
    const index = JSON.parse(await readFile(join(root, 'modrinth.index.json'), 'utf8'))
    const dependencies = index.dependencies
    if (typeof dependencies?.forge === 'string') {
      return { loader: 'forge', version: dependencies.forge, minecraftVersion: dependencies.minecraft }
    }
    if (typeof dependencies?.neoforge === 'string') {
      return { loader: 'neoforge', version: dependencies.neoforge, minecraftVersion: dependencies.minecraft }
    }
  } catch (error) {
    if (!isSystemError(error) || error.code !== 'ENOENT') {
      if (!(error instanceof SyntaxError)) throw error
    }
  }
}

function getMinecraftVersionFromPath(path: string): string | undefined {
  // Forge Maven coordinates use <minecraft>-<forge> (for example
  // 1.12.2-14.23.5.2840 or 1.20.1-47.4.0).
  for (const segment of path.split(/[\\/]/)) {
    const match = /^(\d+\.\d+(?:\.\d+)?)-/.exec(segment)
    if (match) return match[1]
  }
}

async function readServerPackMinecraftVersion(root: string): Promise<string | undefined> {
  const metadata = await readServerPackLoaderMetadata(root)
  if (metadata?.minecraftVersion) return metadata.minecraftVersion

  // Older server packs (notably Forge 1.12.2) often have no modern loader
  // manifest. Their root-level Forge/server JAR still identifies the game
  // version and must take precedence over unrelated cached libraries.
  const entries = await readdir(root, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const name = entry.name
    const match = /^(?:forge|neoforge)[-_](\d+\.\d+(?:\.\d+)?)(?:[-_.]|$)|^minecraft_server[._-](\d+\.\d+(?:\.\d+)?)(?:[-_.]|$)/i.exec(name)
    const version = match?.[1] ?? match?.[2]
    if (version) return version
  }
  return undefined
}

async function readServerLoaderArgumentFile(path: string, root: string): Promise<ServerLoaderArgumentFile> {
  // findArgFiles returns paths relative to the server root because those paths
  // are later passed to Java as @argument-file references. Resolve against the
  // same root when reading them in Node; otherwise the launcher's process cwd
  // can cause ENOENT even though the file exists in the server pack.
  const content = await readFile(join(root, path), 'utf8')
  const value = (name: string) => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(?:^|\\s)${escaped}(?:=|\\s+)(?:"([^"]+)"|'([^']+)'|([^\\s]+))`).exec(content)?.slice(1).find(Boolean)
  }
  const loader = path.includes(`${join('net', 'neoforged', 'neoforge')}`) ? 'neoforge' : 'forge'
  return {
    path,
    loader,
    version: value(loader === 'forge' ? '--fml.forgeVersion' : '--fml.neoForgeVersion')
      ?? value(loader === 'forge' ? '--fml.forge-version' : '--fml.neoforgeVersion'),
    minecraftVersion: value('--fml.mcVersion') ?? getMinecraftVersionFromPath(path),
  }
}

function matchesServerPackLoader(file: ServerLoaderArgumentFile, metadata: ServerPackLoaderMetadata): boolean {
  if (file.loader !== metadata.loader) return false
  if (metadata.version && file.version && file.version !== metadata.version) return false
  if (metadata.minecraftVersion && file.minecraftVersion && file.minecraftVersion !== metadata.minecraftVersion) return false
  // If the argument file omits version flags, its Maven directory still
  // provides a useful exact version match for the common Forge layout.
  if (metadata.version && !file.version && !file.path.split(/[\\/]/).some(segment =>
    segment === metadata.version || segment.endsWith(`-${metadata.version}`))) return false
  return true
}

async function findServerPackTarget(root: string): Promise<{ args: string[]; loader: boolean; argFile: boolean } | undefined> {
  const argFiles = (await Promise.all([
    findArgFiles(join(root, 'libraries', 'net', 'minecraftforge', 'forge'), root),
    findArgFiles(join(root, 'libraries', 'net', 'neoforged', 'neoforge'), root),
  ])).flat()
  let candidates = await Promise.all(argFiles.map(path => readServerLoaderArgumentFile(path, root)))
  const metadata = await readServerPackLoaderMetadata(root)
  const minecraftVersion = metadata?.minecraftVersion ?? await readServerPackMinecraftVersion(root)
  if (metadata) {
    candidates = candidates.filter(candidate => matchesServerPackLoader(candidate, metadata))
    if (argFiles.length && !candidates.length) {
      throw new Error(`No server loader argument file matches the ${metadata.loader}${metadata.version ? ` ${metadata.version}` : ''} version declared by the server pack manifest`)
    }
  }
  if (minecraftVersion) {
    candidates = candidates.filter(candidate => !candidate.minecraftVersion || candidate.minecraftVersion === minecraftVersion)
    if (metadata && argFiles.length && !candidates.length) {
      throw new Error(`No server loader argument file matches Minecraft ${minecraftVersion}; incompatible cached loader files were ignored`)
    }
  }
  if (candidates.length > 1) {
    throw new Error(`Multiple server loader argument files found; cannot choose a launcher. Candidates: ${candidates.map(candidate => candidate.path).join(', ')}. Keep only the intended loader installation or ensure the server pack manifest identifies it.`)
  }

  if (candidates.length) {
    return { args: [`@${candidates[0].path}`], loader: true, argFile: true }
  } else {
    const neoForgeServerJars = await findNeoForgeServerJars(
      join(root, 'libraries', 'net', 'neoforged', 'neoforge'),
      root,
    )
    if (neoForgeServerJars.length > 1) {
      throw new Error(`Multiple NeoForge server jars found; cannot choose a launcher. Candidates: ${neoForgeServerJars.join(', ')}`)
    }
    if (neoForgeServerJars.length === 1) {
      return { args: ['-jar', neoForgeServerJars[0]], loader: true, argFile: false }
    }

    const entries = await readdir(root, { withFileTypes: true })
    const jars = entries.filter(entry => entry.isFile() && !/installer/i.test(entry.name)).map(entry => entry.name)
    const patterns = [
      /^(?:forge|neoforge)[^/]*\.jar$/i,
      /^(?:fabric-server-launch|quilt-server-launch)[^/]*\.jar$/i,
      /^server\.jar$/i,
      /^minecraft_server[^/]*\.jar$/i,
    ]
    for (const [index, pattern] of patterns.entries()) {
      const matches = jars.filter(name => pattern.test(name))
      if (matches.length > 1) throw new Error('Multiple server launch jars found; cannot choose a launcher')
      if (matches.length === 1) return { args: ['-jar', matches[0]], loader: index < 2, argFile: false }
    }
  }
}

async function findServerPackInstaller(root: string): Promise<string | undefined> {
  const entries = await readdir(root, { withFileTypes: true })
  const installers = entries.filter(entry => entry.isFile() && /^(?:forge|neoforge).*installer.*\.jar$/i.test(entry.name))
  if (installers.length > 1) throw new Error('Multiple server loader installers found; cannot choose an installer')
  return installers[0]?.name
}

async function hasServerMods(root: string): Promise<boolean> {
  try {
    const entries = await readdir(join(root, 'mods'), { withFileTypes: true })
    return entries.some(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.jar'))
  } catch (error) {
    if (isSystemError(error) && error.code === 'ENOENT') return false
    throw error
  }
}

export async function getServerPackSetup(
  root: string,
): Promise<'ready' | 'bundled' | 'missingLoader' | 'missingFiles' | 'incomplete'> {
  if (await getPendingLoader(root)) return 'incomplete'
  const serverPackCreator = await readServerPackCreatorConfig(root)
  if (serverPackCreator?.useServerStarterJar && (serverPackCreator.modloader === 'Forge' || serverPackCreator.modloader === 'NeoForge')) {
    const target = await findServerPackTarget(root)
    if (target?.loader) return 'ready'
    const starterSize = await stat(join(root, 'server.jar')).then(s => s.size, () => 0)
    return starterSize > 0 ? 'ready' : 'bundled'
  }
  const target = await findServerPackTarget(root)
  if (target?.loader) return 'ready'
  if (await findServerPackInstaller(root)) return 'bundled'
  // Mods without a loader yet: the user has to pick one in the settings.
  if (await hasServerMods(root)) return 'missingLoader'
  // No server launcher at all: nothing has been provisioned yet (fresh
  // instance, or the background provisioning is still running).
  return target ? 'ready' : 'missingFiles'
}

export async function prepareServerPack(
  options: LaunchOptions,
  selectedLoader?: { version: string; installerArgs?: string[]; requiresServerJar?: boolean; acquire: () => Promise<{ path: string; cleanup: () => Promise<void> }> },
  onOutput?: (data: string) => void,
): Promise<void> {
  const root = options.gameDirectory
  const pending = await getPendingLoader(root)
  const pendingBundled = pending?.version.startsWith('bundled:')
  if (pending && !pendingBundled && pending.version !== selectedLoader?.version) {
    throw new Error(`The incomplete server loader installation requires ${pending.version}; restore that selection and retry`)
  }
  const target = await findServerPackTarget(root)
  if (target?.loader && !pending) return
  const bundled = !pending || pendingBundled ? await findServerPackInstaller(root) : undefined
  if (pendingBundled && (!bundled || pending?.version !== `bundled:${bundled}`)) {
    throw new Error('The bundled installer for the incomplete server loader installation is missing or has changed')
  }
  const missingLoader = !target || (!target.loader && await hasServerMods(root))
  const acquired = !bundled && (pending || missingLoader) && selectedLoader ? await selectedLoader.acquire() : undefined
  const installer = bundled || acquired?.path
  if (!installer) return
  try {
    if (!pending) {
      const version = bundled ? `bundled:${bundled}` : selectedLoader!.version
      await writeFile(join(root, pendingLoaderFile), version, { flag: 'wx' })
    }
    try {
      await runServerInstaller(options, installer, acquired ? selectedLoader?.installerArgs ?? ['--installServer'] : ['--installServer'], onOutput)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new Error(`Server loader installation failed: ${detail}`, { cause: error })
    }
    if (!(await findServerPackTarget(root))?.loader) {
      throw new Error('Server loader installer finished without creating a usable server startup')
    }
    if (acquired && selectedLoader?.requiresServerJar) {
      try {
        const serverJar = await stat(join(root, 'server.jar'))
        if (!serverJar.isFile() || serverJar.size === 0) throw new Error('Server jar is empty or not a file')
      } catch (error) {
        throw new Error('Server loader installation did not produce a usable server.jar', { cause: error })
      }
    }
    await unlink(pending?.path ?? join(root, pendingLoaderFile))
  } finally {
    await acquired?.cleanup()
  }
}

export async function generateServerPackArguments(options: LaunchOptions): Promise<string[]> {
  const root = options.gameDirectory
  if (await getPendingLoader(root)) throw new Error('Retry the incomplete server loader installation before previewing launch arguments')
  const serverPackCreator = await readServerPackCreatorConfig(root)
  if (serverPackCreator?.useServerStarterJar && (serverPackCreator.modloader === 'Forge' || serverPackCreator.modloader === 'NeoForge')) {
    try {
      if ((await stat(join(root, 'server.jar'))).size > 0) return generateServerStarterJarArguments(options, serverPackCreator)
    } catch (error) {
      if (!isSystemError(error) || error.code !== 'ENOENT') throw error
    }
    throw new Error('ServerStarterJar is not installed yet; start the server to download it and provision the loader')
  }
  const target = await findServerPackTarget(root)
  if (!target?.loader && await findServerPackInstaller(root)) {
    throw new Error('Start the server to install its loader before previewing launch arguments')
  }
  if (target && !target.loader && await hasServerMods(root)) {
    throw new Error('This server has mods but no installed loader; select its required loader in server settings or install it in the server folder')
  }
  if (!target) throw new Error('No server startup files found in the server pack; select its required loader in server settings or install them in the server folder')

  const jvm = [...(options.vmOptions || [])]
  if (options.minMemory) jvm.push(`-Xms${options.minMemory}M`)
  if (options.maxMemory) jvm.push(`-Xmx${options.maxMemory}M`)
  if (target.argFile) {
    try {
      if ((await stat(join(root, 'user_jvm_args.txt'))).isFile()) jvm.unshift('@user_jvm_args.txt')
    } catch (error) {
      if (!isSystemError(error) || error.code !== 'ENOENT') throw error
    }
  }
  return [options.java, ...jvm, ...target.args, ...(options.mcOptions || []).filter(arg => arg !== 'nogui' && arg !== '--nogui'), 'nogui']
}
