import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isSystemError } from '@xmcl/utils'

export interface ServerPackCreatorConfig {
  minecraftVersion: string
  modloader: 'Forge' | 'NeoForge' | 'Fabric' | 'Quilt' | 'LegacyFabric'
  modloaderVersion: string
  recommendedJavaVersion?: number
  javaArgs: string[]
  additionalArgs: string[]
  ssjForgeArgs: string[]
  useServerStarterJar: boolean
  serverStarterJarVersion: string
  forceServerStarterJarFetch: boolean
}

function parseVariableFile(content: string): Record<string, string> {
  const result: Record<string, string> = {}
  for (const line of content.split(/\r?\n/)) {
    const match = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
    if (!match) continue
    let value = match[2]
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    result[match[1]] = value
  }
  return result
}

/** Tokenize the simple quoted argument strings used by ServerPackCreator without evaluating shell syntax. */
export function tokenizeServerPackArguments(value: string | undefined): string[] {
  if (!value) return []
  const result: string[] = []
  let token = ''
  let quote = ''
  let started = false
  for (let i = 0; i < value.length; i++) {
    const char = value[i]
    if (quote) {
      if (char === quote) {
        quote = ''
        started = true
      } else if (char === '\\' && quote === '"' && i + 1 < value.length && ['"', '\\'].includes(value[i + 1])) {
        token += value[++i]
      } else {
        token += char
      }
    } else if (char === '"' || char === "'") {
      quote = char
      started = true
    } else if (/\s/.test(char)) {
      if (started) result.push(token)
      token = ''
      started = false
    } else {
      token += char
      started = true
    }
  }
  if (quote) throw new Error('Unterminated quoted argument in ServerPackCreator variables.txt')
  if (started) result.push(token)
  return result
}

export async function readServerPackCreatorConfig(root: string): Promise<ServerPackCreatorConfig | undefined> {
  let manifest: any
  try {
    manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'))
  } catch (error) {
    if (isSystemError(error) && error.code === 'ENOENT') return undefined
    if (error instanceof SyntaxError) return undefined
    throw error
  }
  if (!Array.isArray(manifest?.files) || typeof manifest.minecraftVersion !== 'string' ||
      typeof manifest.modloader !== 'string' || typeof manifest.modloaderVersion !== 'string') return undefined
  const loader = manifest.modloader.toLowerCase()
  const supported = ['forge', 'neoforge', 'fabric', 'quilt', 'legacyfabric']
  if (!supported.includes(loader)) throw new Error(`Unsupported ServerPackCreator modloader: ${manifest.modloader}`)
  let variables: Record<string, string> = {}
  try {
    variables = parseVariableFile(await readFile(join(root, 'variables.txt'), 'utf8'))
  } catch (error) {
    if (!isSystemError(error) || error.code !== 'ENOENT') throw error
  }
  const numericJava = Number(variables.RECOMMENDED_JAVA_VERSION)
  return {
    minecraftVersion: manifest.minecraftVersion,
    modloader: loader === 'neoforge' ? 'NeoForge' : loader === 'legacyfabric' ? 'LegacyFabric' : loader[0].toUpperCase() + loader.slice(1) as ServerPackCreatorConfig['modloader'],
    modloaderVersion: manifest.modloaderVersion,
    recommendedJavaVersion: Number.isInteger(numericJava) && numericJava > 0 ? numericJava : undefined,
    javaArgs: tokenizeServerPackArguments(variables.JAVA_ARGS),
    additionalArgs: tokenizeServerPackArguments(variables.ADDITIONAL_ARGS),
    ssjForgeArgs: tokenizeServerPackArguments(variables.SSJ_FORGE_ARGS),
    useServerStarterJar: loader === 'neoforge' || variables.USE_SSJ === 'true',
    serverStarterJarVersion: variables.SERVERSTARTERJAR_VERSION || 'latest',
    forceServerStarterJarFetch: variables.SERVERSTARTERJAR_FORCE_FETCH === 'true',
  }
}

export function getServerStarterJarUrl(version: string): string {
  if (version === 'latest') return 'https://github.com/neoforged/ServerStarterJar/releases/latest/download/server.jar'
  if (!/^[a-z\d][a-z\d._-]*$/i.test(version)) throw new TypeError('Invalid ServerStarterJar version')
  return `https://github.com/neoforged/ServerStarterJar/releases/download/${version}/server.jar`
}

export function generateServerStarterJarArguments(
  options: import('@xmcl/runtime-api').LaunchOptions,
  config: ServerPackCreatorConfig,
): string[] {
  const jvm = [...(options.vmOptions || []), ...config.javaArgs]
  if (options.minMemory) jvm.push(`-Xms${options.minMemory}M`)
  if (options.maxMemory) jvm.push(`-Xmx${options.maxMemory}M`)
  const installerUrl = config.modloader === 'Forge'
    ? `https://files.minecraftforge.net/maven/net/minecraftforge/forge/${config.minecraftVersion}-${config.modloaderVersion}/forge-${config.minecraftVersion}-${config.modloaderVersion}-installer.jar`
    : `https://maven.neoforged.net/releases/net/neoforged/neoforge/${config.modloaderVersion}/neoforge-${config.modloaderVersion}-installer.jar`
  return [
    options.java,
    ...jvm,
    ...config.additionalArgs,
    ...config.ssjForgeArgs,
    '-jar', 'server.jar', '--installer-force', '--installer', installerUrl,
    ...(options.mcOptions || []).filter(arg => arg !== 'nogui' && arg !== '--nogui'),
    'nogui',
  ]
}
