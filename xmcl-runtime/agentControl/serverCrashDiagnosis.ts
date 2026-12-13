import { open, lstat, readdir, readFile } from 'node:fs/promises'
import { createGunzip } from 'node:zlib'
import { createReadStream } from 'node:fs'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'
import { createServer } from 'node:net'
import {
  KNOWN_CLIENT_ONLY_MOD_IDS,
  isLocalModJarClientOnly,
  listZipEntryNames,
  readZipTextEntry,
} from '../dedicatedRental/leanBundle'

export type ServerCrashCategory =
  | 'none'
  | 'client_only_mod'
  | 'missing_dependency'
  | 'mixin_conflict'
  | 'java_version_mismatch'
  | 'oom_heap'
  | 'oom_killed'
  | 'port_in_use'
  | 'eula_not_accepted'
  | 'corrupt_config'
  | 'ticking_entity'
  | 'ticking_block_entity'
  | 'corrupt_world'
  | 'duplicate_mod'
  | 'unknown'

export interface ServerCrashSuspectMod {
  modId?: string
  fileName?: string
  reason: string
  confidence: 'high' | 'medium' | 'low'
}

export interface ServerCrashAnalysis {
  crashed: boolean
  category: ServerCrashCategory
  summary: string
  suspectedMods: ServerCrashSuspectMod[]
  keyStackFrames: string[]
  referencedConfigs: string[]
  recommendedActions: string[]
  evidenceSource?: string
}

export type ClientCrashCategory =
  | 'none'
  | 'gpu_driver_opengl'
  | 'shader_render_conflict'
  | 'mod_conflict'
  | 'loader_version_mismatch'
  | 'missing_dependency'
  | 'mixin_conflict'
  | 'java_version_mismatch'
  | 'oom_heap'
  | 'oom_killed'
  | 'corrupt_config'
  | 'ticking_entity'
  | 'ticking_block_entity'
  | 'corrupt_world'
  | 'duplicate_mod'
  | 'unknown'

export interface ClientCrashAnalysis {
  crashed: boolean
  category: ClientCrashCategory
  summary: string
  suspectedMods: ServerCrashSuspectMod[]
  keyStackFrames: string[]
  referencedConfigs: string[]
  recommendedActions: string[]
  evidenceSource?: string
}

export interface InspectedServerMod {
  fileName: string
  path: string
  modId?: string
  name?: string
  version?: string
  loader?: 'fabric' | 'quilt' | 'forge' | 'neoforge' | 'unknown'
  declaredSide?: 'client' | 'server' | 'both' | 'unknown'
  clientOnlySuspect: boolean
  clientOnlyReasons: string[]
  mixins: string[]
  depends?: Record<string, string | string[]>
  breaks?: Record<string, string | string[]>
  conflicts?: Record<string, string | string[]>
  matchedEntries?: string[]
}

export interface ServerLogSearchMatch {
  file: string
  line: number
  text: string
  contextBefore?: string[]
  contextAfter?: string[]
}

const CLIENT_CLASS_PREFIXES = [
  'net/minecraft/client/',
  'net.minecraft.client.',
  'net/minecraft/class_310', // MinecraftClient intermediary
  'net/minecraft/class_437', // Screen intermediary
  'net/minecraft/class_757', // GameRenderer intermediary
  'net/fabricmc/api/ClientModInitializer',
  'net.fabricmc.api.ClientModInitializer',
  'net/fabricmc/fabric/api/client/',
  'net.fabricmc.fabric.api.client.',
  'net/minecraftforge/client/',
  'net.minecraftforge.client.',
  'net/neoforged/neoforge/client/',
  'net.neoforged.neoforge.client.',
  'com/mojang/blaze3d/',
  'com.mojang.blaze3d.',
  'org/lwjgl/glfw/',
  'org.lwjgl.glfw.',
]

const STACK_FRAME_REGEX = /^\s*(at |Caused by:|Suppressed:|[\w.$]+(?:Exception|Error):)/
const CONFIG_PATH_REGEX = /\b(?:config|defaultconfigs|serverconfig)\/[A-Za-z0-9._/-]+\.(?:toml|json5?|ya?ml|cfg|properties|txt)\b/gi

function pushUnique<T>(arr: T[], value: T, keyFn: (item: T) => string = (x) => String(x)) {
  const key = keyFn(value)
  if (!arr.some((item) => keyFn(item) === key)) {
    arr.push(value)
  }
}

/**
 * Deterministic analysis of Minecraft server crash reports, hs_err logs, and
 * latest/debug log tails. Extracts category, suspected mod IDs/classes/mixins,
 * key stack frames, referenced config files, and concrete next steps.
 */
export function analyzeServerCrashEvidence(input: {
  crashReportText?: string
  crashReportName?: string
  hsErrText?: string
  latestLogText?: string
  debugLogText?: string
  consoleText?: string
  exitCode?: number
  signal?: string
  oomKilled?: boolean
  deployedMods?: Array<{
    fileName: string
    modId?: string
    clientOnlySuspect?: boolean
    mixins?: string[]
  }>
}): ServerCrashAnalysis {
  const blocks: Array<{ source: string; text: string }> = []
  if (input.crashReportText?.trim()) {
    blocks.push({ source: input.crashReportName || 'crash-report', text: input.crashReportText })
  }
  if (input.hsErrText?.trim()) {
    blocks.push({ source: 'hs_err', text: input.hsErrText })
  }
  if (input.latestLogText?.trim()) {
    blocks.push({ source: 'latest.log', text: input.latestLogText })
  }
  if (input.consoleText?.trim()) {
    blocks.push({ source: 'console', text: input.consoleText })
  }
  if (input.debugLogText?.trim()) {
    blocks.push({ source: 'debug.log', text: input.debugLogText })
  }

  const combined = blocks.map((b) => b.text).join('\n')
  const evidenceSource = blocks[0]?.source

  const suspectedMods: ServerCrashSuspectMod[] = []
  const keyStackFrames: string[] = []
  const referencedConfigs: string[] = []
  const recommendedActions: string[] = []

  // Extract referenced config paths
  for (const m of combined.matchAll(CONFIG_PATH_REGEX)) {
    pushUnique(referencedConfigs, m[0])
    if (referencedConfigs.length >= 10) break
  }

  // Extract key stack frames (prefer crash report first, then latest/console)
  for (const block of blocks) {
    for (const rawLine of block.text.split(/\r?\n/)) {
      const line = rawLine.trimEnd()
      if (STACK_FRAME_REGEX.test(line) || /\b(?:ERROR|FATAL)\b/.test(line)) {
        if (keyStackFrames.length < 25) {
          pushUnique(keyStackFrames, line.slice(0, 300))
        }
      }
    }
    if (keyStackFrames.length >= 25) break
  }

  // Extract mod IDs explicitly called out in Fabric/Forge/NeoForge crash reports
  const modIdPatterns: Array<{ re: RegExp; reason: string; confidence: 'high' | 'medium' }> = [
    { re: /from mod ([a-z0-9_-]{2,64})/gi, reason: 'Referenced directly in crash stack/mixin error', confidence: 'high' },
    { re: /Mod '([^']+)' \(([a-z0-9_-]{2,64})\)/gi, reason: 'Named in loader dependency/mod error', confidence: 'high' },
    { re: /Mod ID:\s*'([a-z0-9_-]{2,64})'/gi, reason: 'Named in Forge/NeoForge Mod Loading Error', confidence: 'high' },
    { re: /Mod ([a-z0-9_-]{2,64}) requires /gi, reason: 'Missing or incompatible mod dependency', confidence: 'high' },
    { re: /Invalid dist DEDICATED_SERVER[^\n]*?([a-z0-9_-]{2,64})/gi, reason: 'Attempted to load client-only code on dedicated server', confidence: 'high' },
    { re: /Failed to load mixin config ([a-z0-9_.-]+\.mixins?\.json)/gi, reason: 'Mixin config failed to apply', confidence: 'high' },
    { re: /Mixin apply for mod ([a-z0-9_-]{2,64}) failed/gi, reason: 'Mixin apply failed', confidence: 'high' },
    { re: /in ([a-z0-9_-]{2,64})\.mixins?\.json/gi, reason: 'Mixin config referenced in crash stack', confidence: 'medium' },
  ]

  const modIndexById = new Map<string, { fileName: string; modId?: string }>()
  const modIndexByMixin = new Map<string, { fileName: string; modId?: string }>()
  for (const mod of input.deployedMods ?? []) {
    if (mod.modId) modIndexById.set(mod.modId.toLowerCase(), mod)
    for (const mixin of mod.mixins ?? []) {
      modIndexByMixin.set(mixin.toLowerCase(), mod)
    }
  }

  const ignoreIds = new Set(['minecraft', 'java', 'fabricloader', 'fabric', 'forge', 'neoforge', 'fml', 'modlauncher'])
  for (const { re, reason, confidence } of modIdPatterns) {
    for (const m of combined.matchAll(re)) {
      const candidate = (m[2] || m[1] || '').trim().toLowerCase()
      if (!candidate || ignoreIds.has(candidate)) continue
      if (candidate.endsWith('.json')) {
        const owner = modIndexByMixin.get(candidate)
        pushUnique(
          suspectedMods,
          {
            modId: owner?.modId ?? candidate.replace(/\.mixins?\.json$/, ''),
            fileName: owner?.fileName,
            reason: `${reason} (${candidate})`,
            confidence,
          },
          (x) => `${x.modId ?? ''}:${x.fileName ?? ''}`,
        )
      } else {
        const owner = modIndexById.get(candidate)
        pushUnique(
          suspectedMods,
          {
            modId: candidate,
            fileName: owner?.fileName,
            reason,
            confidence,
          },
          (x) => `${x.modId ?? ''}:${x.fileName ?? ''}`,
        )
      }
    }
  }

  // Flag deployed mods that are known client-only suspects
  for (const mod of input.deployedMods ?? []) {
    if (mod.clientOnlySuspect) {
      pushUnique(
        suspectedMods,
        {
          modId: mod.modId,
          fileName: mod.fileName,
          reason: 'Deployed in server/mods but detected as client-only mod',
          confidence: 'medium',
        },
        (x) => `${x.modId ?? ''}:${x.fileName ?? ''}`,
      )
    }
  }

  // Determine crash category by deterministic priority
  let category: ServerCrashCategory = 'none'
  let summary = 'No crash signatures detected in the provided evidence.'

  const hasOomKilled = Boolean(input.oomKilled) || input.exitCode === 137 || input.signal === 'SIGKILL' || /\bOOMKilled\b/i.test(combined)
  const hasOomHeap = /java\.lang\.OutOfMemoryError/i.test(combined) || /There is insufficient memory for the Java Runtime Environment/i.test(combined)
  const hasEula = /You need to agree to the EULA/i.test(combined)
  const hasPortInUse = /FAILED TO BIND TO PORT|Address already in use|BindException/i.test(combined)
  const hasJavaMismatch =
    /UnsupportedClassVersionError|has been compiled by a more recent version of the Java Runtime|class file version \d+\.\d+/i.test(combined) ||
    /requires version .* of 'java'/i.test(combined)
  const hasDuplicateMod = /Duplicate mods? found|Found duplicate mod/i.test(combined)
  const hasMissingDep =
    /Incompatible mods found!|Missing or unsupported mandatory dependencies|ModResolutionException|Unsatisfied dependency|requires any version of|requires version .* of/i.test(combined)
  const hasClientOnly =
    /Invalid dist DEDICATED_SERVER|Attempted to load class .* for invalid dist DEDICATED_SERVER|Cannot load class .* in environment type SERVER|Environment type SERVER/i.test(combined) ||
    ((/NoClassDefFoundError|ClassNotFoundException|MixinTransformerError|InvalidMixinException|EntrypointException|Could not execute entrypoint stage/i.test(combined)) &&
      CLIENT_CLASS_PREFIXES.some((prefix) => combined.includes(prefix)))
  const hasMixinConflict =
    /MixinApplyError|MixinTransformerError|InvalidMixinException|Critical injection failure|@Inject|@Redirect|@Overwrite.*failed/i.test(combined)
  const hasTickingEntity = /Ticking entity/i.test(combined)
  const hasTickingBlockEntity = /Ticking block entity/i.test(combined)
  const hasCorruptConfig =
    /ConfigLoadingException|ParsingException|com\.electronwill\.nightconfig|Failed loading config file|MalformedJsonException|JsonSyntaxException/i.test(combined)
  const hasCorruptWorld =
    /SessionLock\$ExceptionWorldConflict|Failed to lock level|Corrupt chunk|RegionFile|Invalid region|Error loading world|level\.dat/i.test(combined)

  const hasGenericCrash =
    Boolean(input.crashReportText?.trim()) ||
    Boolean(input.hsErrText?.trim()) ||
    (typeof input.exitCode === 'number' && input.exitCode !== 0) ||
    /Minecraft Crash Report|Encountered an unexpected exception|Exception in server tick loop|FATAL|Crash report saved to/i.test(combined)

  if (hasEula) {
    category = 'eula_not_accepted'
    summary = 'Server stopped because the Minecraft EULA has not been accepted.'
    recommendedActions.push('Ask the user to accept the Minecraft EULA and set eula=true in server/eula.txt.')
  } else if (hasOomKilled) {
    category = 'oom_killed'
    summary = 'Server process was killed by the OS/container OOM killer (exit 137 / SIGKILL).'
    recommendedActions.push('Reduce JVM maxMemory / -Xmx below host or container RAM limit, or upgrade server RAM tier.')
  } else if (hasOomHeap) {
    category = 'oom_heap'
    summary = 'JVM ran out of heap/native memory (OutOfMemoryError).'
    recommendedActions.push('Increase instance maxMemory / JVM -Xmx within available host memory, or reduce heavy worldgen/view-distance.')
  } else if (hasJavaMismatch) {
    category = 'java_version_mismatch'
    summary = 'Java runtime version is incompatible with this Minecraft/modpack server (UnsupportedClassVersionError).'
    recommendedActions.push('Check v:java / java_diagnose and switch the instance (or remote host) to the required Java major version (e.g. Java 17 for MC 1.18–1.20.4, Java 21 for MC 1.20.5+).')
  } else if (hasPortInUse) {
    category = 'port_in_use'
    summary = 'Server failed to bind to its configured port because another process is already using it.'
    recommendedActions.push('Stop the conflicting server process or change server-port in server.properties.')
  } else if (hasClientOnly) {
    category = 'client_only_mod'
    summary = 'A client-only mod attempted to load client rendering/UI classes on the dedicated server.'
    recommendedActions.push(
      'Use server_mod_inspect to confirm the owning JAR if not already identified, then exclude the client-only mod from server deployment (server_mods_deploy with excludeMods or dedicated_server_deploy_instance with excludeMods/selectedModPaths) without deleting the user\'s client mod.',
    )
  } else if (hasDuplicateMod) {
    category = 'duplicate_mod'
    summary = 'Duplicate mod IDs were found in the server mods directory.'
    recommendedActions.push('Keep only one version of the duplicated mod in server/mods and redeploy server mods.')
  } else if (hasMissingDep) {
    category = 'missing_dependency'
    summary = 'One or more server mods have missing or incompatible dependencies.'
    recommendedActions.push('Run mod_dependencies_check / mods_diagnose, install the required dependency version, or exclude the incompatible mod from the server.')
  } else if (hasMixinConflict) {
    category = 'mixin_conflict'
    summary = 'A Mixin transformation or injection conflict crashed the server during startup or runtime.'
    recommendedActions.push('Inspect the failing mixin config and target class with server_mod_inspect, then update or exclude the conflicting mod from the server.')
  } else if (hasCorruptConfig) {
    category = 'corrupt_config'
    summary = 'A malformed or corrupted mod configuration file prevented the server from starting.'
    recommendedActions.push(
      referencedConfigs.length > 0
        ? `Inspect and repair or remove the corrupted config file(s): ${referencedConfigs.join(', ')}.`
        : 'Inspect the referenced config file in server/config or config/ and fix syntax errors or regenerate defaults.',
    )
  } else if (hasTickingEntity) {
    category = 'ticking_entity'
    summary = 'Server crashed while ticking an entity in the loaded world.'
    recommendedActions.push('Create a world backup with server_world_backup before applying entity removal (e.g. Forge/NeoForge removeErroringEntities in serverconfig) or updating the offending entity mod.')
  } else if (hasTickingBlockEntity) {
    category = 'ticking_block_entity'
    summary = 'Server crashed while ticking a block entity in the loaded world.'
    recommendedActions.push('Create a world backup with server_world_backup before enabling removeErroringBlockEntities or updating the offending mod.')
  } else if (hasCorruptWorld) {
    category = 'corrupt_world'
    summary = 'World lock conflict or corrupted world/chunk data detected.'
    recommendedActions.push('Ensure no stale server process holds session.lock, back up the world with server_world_backup, and verify level.dat / region integrity.')
  } else if (hasGenericCrash) {
    category = 'unknown'
    summary = 'Server crash detected; inspect keyStackFrames and full crash report / debug.log for root cause.'
    recommendedActions.push('Read the latest crash report and search server logs around the first ERROR/Exception with server_logs_search.')
  }

  return {
    crashed: category !== 'none',
    category,
    summary,
    suspectedMods,
    keyStackFrames,
    referencedConfigs,
    recommendedActions,
    evidenceSource,
  }
}

/**
 * Tail a potentially large text file (including `.gz` compressed logs) without
 * loading the entire file into memory for plain files.
 */
export async function readTailLinesFromFile(
  filePath: string,
  tailLines = 200,
  maxBytes = 256 * 1024,
): Promise<{ lines: string[]; sizeBytes: number; truncated: boolean }> {
  const stat = await lstat(filePath)
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error(`Not a regular file: ${filePath}`)
  }
  const clampedLines = Math.max(1, Math.min(2000, Math.floor(tailLines)))
  const clampedBytes = Math.max(4096, Math.min(1024 * 1024, Math.floor(maxBytes)))

  if (filePath.endsWith('.gz')) {
    const ring: string[] = []
    let truncated = false
    const stream = createReadStream(filePath).pipe(createGunzip())
    const rl = createInterface({ input: stream, crlfDelay: Infinity })
    for await (const line of rl) {
      if (ring.length >= clampedLines) {
        ring.shift()
        truncated = true
      }
      ring.push(line)
    }
    return { lines: ring, sizeBytes: stat.size, truncated }
  }

  const readSize = Math.min(stat.size, clampedBytes)
  const startPos = Math.max(0, stat.size - readSize)
  const handle = await open(filePath, 'r')
  try {
    const buf = Buffer.alloc(readSize)
    const { bytesRead } = await handle.read(buf, 0, readSize, startPos)
    let text = buf.subarray(0, bytesRead).toString('utf8')
    const truncatedByBytes = startPos > 0
    if (truncatedByBytes) {
      const nl = text.indexOf('\n')
      if (nl >= 0) text = text.slice(nl + 1)
    }
    const allLines = text.split(/\r?\n/)
    if (allLines.length > 0 && allLines[allLines.length - 1] === '') {
      allLines.pop()
    }
    const sliced = allLines.slice(-clampedLines)
    return {
      lines: sliced,
      sizeBytes: stat.size,
      truncated: truncatedByBytes || allLines.length > clampedLines,
    }
  } finally {
    await handle.close()
  }
}

/**
 * Streaming regex/substring search over a text or `.gz` file of arbitrary size,
 * returning bounded matches with optional surrounding context lines.
 */
export async function searchLinesInFile(input: {
  filePath: string
  displayPath: string
  expression: RegExp
  contextLines?: number
  limit?: number
  offset?: number
  maxLinesScanned?: number
}): Promise<{
  matches: ServerLogSearchMatch[]
  totalMatched: number
  hasMore: boolean
  truncatedScan: boolean
}> {
  const contextLines = Math.max(0, Math.min(10, input.contextLines ?? 2))
  const limit = Math.max(1, Math.min(100, input.limit ?? 30))
  const offset = Math.max(0, input.offset ?? 0)
  const maxLinesScanned = input.maxLinesScanned ?? 200_000

  const rawStream = createReadStream(input.filePath)
  const stream = input.filePath.endsWith('.gz') ? rawStream.pipe(createGunzip()) : rawStream
  const rl = createInterface({ input: stream, crlfDelay: Infinity })

  const matches: ServerLogSearchMatch[] = []
  const pendingAfter: Array<{ match: ServerLogSearchMatch; remaining: number }> = []
  const beforeBuf: string[] = []
  let lineNum = 0
  let totalMatched = 0
  let hasMore = false
  let truncatedScan = false

  try {
    for await (const line of rl) {
      lineNum += 1
      if (lineNum > maxLinesScanned) {
        truncatedScan = true
        break
      }

      for (let i = pendingAfter.length - 1; i >= 0; i -= 1) {
        const entry = pendingAfter[i]!
        entry.match.contextAfter!.push(line.slice(0, 400))
        entry.remaining -= 1
        if (entry.remaining <= 0) {
          pendingAfter.splice(i, 1)
        }
      }

      input.expression.lastIndex = 0
      if (input.expression.test(line)) {
        if (totalMatched >= offset && matches.length < limit) {
          const item: ServerLogSearchMatch = {
            file: input.displayPath,
            line: lineNum,
            text: line.slice(0, 400),
            ...(contextLines > 0 ? { contextBefore: [...beforeBuf], contextAfter: [] } : {}),
          }
          matches.push(item)
          if (contextLines > 0) {
            pendingAfter.push({ match: item, remaining: contextLines })
          }
        } else if (totalMatched >= offset + limit) {
          hasMore = true
          if (pendingAfter.length === 0) break
        }
        totalMatched += 1
      }

      if (contextLines > 0) {
        beforeBuf.push(line.slice(0, 400))
        if (beforeBuf.length > contextLines) beforeBuf.shift()
      }
    }
  } finally {
    rl.close()
    rawStream.destroy()
  }

  return { matches, totalMatched, hasMore, truncatedScan }
}

/**
 * Inspects a single mod JAR to extract its modId, name, version, loader,
 * declared side, client-only suspicion, mixin config files, and optionally
 * matches class/package/entry patterns inside the ZIP directory.
 */
export async function inspectModJar(
  jarPath: string,
  query?: string,
): Promise<InspectedServerMod> {
  const fileName = basename(jarPath)
  const buf = await readFile(jarPath)
  const entries = listZipEntryNames(buf)

  let modId: string | undefined
  let name: string | undefined
  let version: string | undefined
  let loader: InspectedServerMod['loader'] = 'unknown'
  let declaredSide: InspectedServerMod['declaredSide'] = 'unknown'
  const mixins: string[] = []
  const clientOnlyReasons: string[] = []
  let depends: Record<string, string | string[]> | undefined
  let breaks: Record<string, string | string[]> | undefined
  let conflicts: Record<string, string | string[]> | undefined

  // Fabric
  const fabricRaw = readZipTextEntry(buf, 'fabric.mod.json')
  if (fabricRaw) {
    loader = 'fabric'
    try {
      const meta = JSON.parse(fabricRaw) as {
        id?: string
        name?: string
        version?: string
        environment?: string
        mixins?: Array<string | { config?: string; environment?: string }>
        depends?: Record<string, string | string[]>
        breaks?: Record<string, string | string[]>
        conflicts?: Record<string, string | string[]>
      }
      modId = meta.id
      name = meta.name
      version = meta.version
      if (meta.depends && Object.keys(meta.depends).length > 0) depends = meta.depends
      if (meta.breaks && Object.keys(meta.breaks).length > 0) breaks = meta.breaks
      if (meta.conflicts && Object.keys(meta.conflicts).length > 0) conflicts = meta.conflicts
      if (meta.environment === 'client') {
        declaredSide = 'client'
        clientOnlyReasons.push('fabric.mod.json declares environment="client"')
      } else if (meta.environment === 'server') {
        declaredSide = 'server'
      } else if (meta.environment === '*') {
        declaredSide = 'both'
      }
      for (const m of meta.mixins ?? []) {
        const cfg = typeof m === 'string' ? m : m?.config
        if (cfg) mixins.push(cfg)
      }
    } catch {
      // ignore malformed fabric.mod.json
    }
  }

  // Quilt
  if (!modId) {
    const quiltRaw = readZipTextEntry(buf, 'quilt.mod.json')
    if (quiltRaw) {
      loader = 'quilt'
      try {
        const meta = JSON.parse(quiltRaw) as {
          quilt_loader?: {
            id?: string
            version?: string
            metadata?: { name?: string }
            depends?: Array<string | { id?: string; versions?: string | string[] }>
            breaks?: Array<string | { id?: string; versions?: string | string[] }>
          }
          minecraft?: { environment?: string }
          mixin?: string | string[]
        }
        modId = meta.quilt_loader?.id
        name = meta.quilt_loader?.metadata?.name
        version = meta.quilt_loader?.version
        if (meta.quilt_loader?.depends?.length) {
          depends = {}
          for (const d of meta.quilt_loader.depends) {
            if (typeof d === 'string') depends[d] = '*'
            else if (d?.id) depends[d.id] = d.versions ?? '*'
          }
        }
        if (meta.quilt_loader?.breaks?.length) {
          breaks = {}
          for (const b of meta.quilt_loader.breaks) {
            if (typeof b === 'string') breaks[b] = '*'
            else if (b?.id) breaks[b.id] = b.versions ?? '*'
          }
        }
        if (meta.minecraft?.environment === 'client' || meta.minecraft?.environment === 'client_only') {
          declaredSide = 'client'
          clientOnlyReasons.push('quilt.mod.json declares client-only environment')
        } else if (meta.minecraft?.environment === 'dedicated_server') {
          declaredSide = 'server'
        } else if (meta.minecraft?.environment === '*') {
          declaredSide = 'both'
        }
        const mList = Array.isArray(meta.mixin) ? meta.mixin : meta.mixin ? [meta.mixin] : []
        for (const cfg of mList) mixins.push(cfg)
      } catch {
        // ignore malformed quilt.mod.json
      }
    }
  }

  // NeoForge / Forge TOML
  if (!modId) {
    const neoRaw = readZipTextEntry(buf, 'META-INF/neoforge.mods.toml')
    const forgeRaw = neoRaw ?? readZipTextEntry(buf, 'META-INF/mods.toml')
    if (forgeRaw) {
      loader = neoRaw ? 'neoforge' : 'forge'
      const idMatch = forgeRaw.match(/^\s*modId\s*=\s*["']([^"']+)["']/m)
      const nameMatch = forgeRaw.match(/^\s*displayName\s*=\s*["']([^"']+)["']/m)
      const verMatch = forgeRaw.match(/^\s*version\s*=\s*["']([^"']+)["']/m)
      modId = idMatch?.[1]
      name = nameMatch?.[1]
      version = verMatch?.[1]
      // Extract [[dependencies.<modId>]] blocks
      const depBlocks = forgeRaw.split(/\[\[dependencies\.[^\]]+\]\]/i).slice(1)
      for (const block of depBlocks) {
        const depId = block.match(/^\s*modId\s*=\s*["']([^"']+)["']/m)?.[1]
        const verRange = block.match(/^\s*versionRange\s*=\s*["']([^"']+)["']/m)?.[1] ?? '[*]'
        const depType = block.match(/^\s*type\s*=\s*["']([^"']+)["']/m)?.[1]?.toLowerCase()
        if (!depId) continue
        if (depType === 'incompatible') {
          conflicts ??= {}
          conflicts[depId] = verRange
        } else {
          depends ??= {}
          depends[depId] = verRange
        }
      }
      if (/clientSideOnly\s*=\s*true/i.test(forgeRaw)) {
        declaredSide = 'client'
        clientOnlyReasons.push('mods.toml declares clientSideOnly=true')
      }
      if (/displayTest\s*=\s*["']IGNORE_ALL_VERSION["']/i.test(forgeRaw) && /side\s*=\s*["']CLIENT["']/i.test(forgeRaw)) {
        clientOnlyReasons.push('mods.toml declares CLIENT dependency side with IGNORE_ALL_VERSION')
      }
    }
  }

  // Collect mixin JSON files from ZIP root/entries
  for (const entry of entries) {
    if (/(?:^|\/)[^/]+\.mixins?\.json$/i.test(entry)) {
      pushUnique(mixins, basename(entry))
    }
  }

  if (modId && KNOWN_CLIENT_ONLY_MOD_IDS.has(modId.toLowerCase())) {
    clientOnlyReasons.push(`modId "${modId}" is in KNOWN_CLIENT_ONLY_MOD_IDS`)
  }
  if (clientOnlyReasons.length === 0) {
    const jarClientOnly = await isLocalModJarClientOnly(jarPath).catch(() => false)
    if (jarClientOnly) {
      clientOnlyReasons.push('Detected as client-only by JAR metadata scan')
    }
  }

  let matchedEntries: string[] | undefined
  if (query?.trim()) {
    const raw = query.trim().toLowerCase()
    const slashForm = raw.replace(/\./g, '/')
    const hits: string[] = []
    if (modId?.toLowerCase().includes(raw) || fileName.toLowerCase().includes(raw) || name?.toLowerCase().includes(raw)) {
      hits.push(`metadata:${modId ?? fileName}`)
    }
    for (const m of mixins) {
      if (m.toLowerCase().includes(raw)) hits.push(`mixin:${m}`)
    }
    for (const entry of entries) {
      const lower = entry.toLowerCase()
      if (lower.includes(raw) || lower.includes(slashForm)) {
        hits.push(entry)
        if (hits.length >= 15) break
      }
    }
    matchedEntries = hits
  }

  return {
    fileName,
    path: jarPath,
    modId,
    name,
    version,
    loader,
    declaredSide,
    clientOnlySuspect: clientOnlyReasons.length > 0,
    clientOnlyReasons,
    mixins,
    ...(depends ? { depends } : {}),
    ...(breaks ? { breaks } : {}),
    ...(conflicts ? { conflicts } : {}),
    ...(matchedEntries !== undefined ? { matchedEntries } : {}),
  }
}

/**
 * Deterministic analysis of Minecraft CLIENT crash reports, hs_err logs, and
 * latest/debug/launcher logs. Recognizes GPU/OpenGL/driver crashes, shader/render
 * mod conflicts (Sodium/Iris/Oculus/Embeddium/OptiFine), mod-vs-mod conflicts
 * (`breaks`/`conflicts`), loader/Minecraft version mismatches, Mixin conflicts,
 * Java mismatches, OOM, corrupt configs, and ticking entity/block crashes.
 */
export function analyzeClientCrashEvidence(input: {
  crashReportText?: string
  crashReportName?: string
  hsErrText?: string
  latestLogText?: string
  debugLogText?: string
  launcherOutputText?: string
  exitCode?: number
  signal?: string
  installedMods?: Array<{
    fileName: string
    modId?: string
    mixins?: string[]
  }>
}): ClientCrashAnalysis {
  const blocks: Array<{ source: string; text: string }> = []
  if (input.crashReportText?.trim()) {
    blocks.push({ source: input.crashReportName || 'crash-report', text: input.crashReportText })
  }
  if (input.hsErrText?.trim()) {
    blocks.push({ source: 'hs_err', text: input.hsErrText })
  }
  if (input.latestLogText?.trim()) {
    blocks.push({ source: 'latest.log', text: input.latestLogText })
  }
  if (input.launcherOutputText?.trim()) {
    blocks.push({ source: 'launcher-output.log', text: input.launcherOutputText })
  }
  if (input.debugLogText?.trim()) {
    blocks.push({ source: 'debug.log', text: input.debugLogText })
  }

  const combined = blocks.map((b) => b.text).join('\n')
  const evidenceSource = blocks[0]?.source

  const suspectedMods: ServerCrashSuspectMod[] = []
  const keyStackFrames: string[] = []
  const referencedConfigs: string[] = []
  const recommendedActions: string[] = []

  for (const m of combined.matchAll(CONFIG_PATH_REGEX)) {
    pushUnique(referencedConfigs, m[0])
    if (referencedConfigs.length >= 10) break
  }

  for (const block of blocks) {
    for (const rawLine of block.text.split(/\r?\n/)) {
      const line = rawLine.trimEnd()
      if (STACK_FRAME_REGEX.test(line) || /\b(?:ERROR|FATAL|EXCEPTION_ACCESS_VIOLATION|GLFW error)\b/.test(line)) {
        if (keyStackFrames.length < 25) {
          pushUnique(keyStackFrames, line.slice(0, 300))
        }
      }
    }
    if (keyStackFrames.length >= 25) break
  }

  const modIndexById = new Map<string, { fileName: string; modId?: string }>()
  const modIndexByMixin = new Map<string, { fileName: string; modId?: string }>()
  for (const mod of input.installedMods ?? []) {
    if (mod.modId) modIndexById.set(mod.modId.toLowerCase(), mod)
    for (const mixin of mod.mixins ?? []) {
      modIndexByMixin.set(mixin.toLowerCase(), mod)
    }
  }

  const ignoreIds = new Set(['minecraft', 'java', 'fabricloader', 'fabric', 'forge', 'neoforge', 'fml', 'modlauncher'])
  const patterns: Array<{ re: RegExp; reason: string; confidence: 'high' | 'medium' }> = [
    { re: /from mod ([a-z0-9_-]{2,64})/gi, reason: 'Referenced directly in crash stack/mixin error', confidence: 'high' },
    { re: /Mod '([^']+)' \(([a-z0-9_-]{2,64})\)/gi, reason: 'Named in loader mod/dependency error', confidence: 'high' },
    { re: /Mod ID:\s*'([a-z0-9_-]{2,64})'/gi, reason: 'Named in Forge/NeoForge Mod Loading Error', confidence: 'high' },
    { re: /Mod ([a-z0-9_-]{2,64}) (?:requires|breaks|conflicts with) /gi, reason: 'Named in mod dependency/conflict error', confidence: 'high' },
    { re: /conflicts with (?:any version of )?([a-z0-9_-]{2,64})/gi, reason: 'Explicit mod-vs-mod conflict', confidence: 'high' },
    { re: /breaks (?:any version of )?(?:mod )?['"]?([a-z0-9_-]{2,64})['"]?/gi, reason: 'Explicit mod-vs-mod breaks declaration', confidence: 'high' },
    { re: /Mixin apply for mod ([a-z0-9_-]{2,64}) failed/gi, reason: 'Mixin apply failed', confidence: 'high' },
    { re: /Failed to load mixin config ([a-z0-9_.-]+\.mixins?\.json)/gi, reason: 'Mixin config failed to apply', confidence: 'high' },
    { re: /in ([a-z0-9_-]{2,64})\.mixins?\.json/gi, reason: 'Mixin config referenced in crash stack', confidence: 'medium' },
    { re: /Suspected Mods?:\s*([^\n]+)/gi, reason: 'Listed in crash report Suspected Mods', confidence: 'high' },
  ]

  for (const { re, reason, confidence } of patterns) {
    for (const m of combined.matchAll(re)) {
      if (re.source.startsWith('Suspected Mods')) {
        const tokens = (m[1] ?? '').match(/\(([a-z0-9_-]{2,64})\)/gi) ?? []
        for (const tok of tokens) {
          const id = tok.slice(1, -1).toLowerCase()
          if (!id || ignoreIds.has(id)) continue
          const owner = modIndexById.get(id)
          pushUnique(
            suspectedMods,
            { modId: id, fileName: owner?.fileName, reason, confidence },
            (x) => `${x.modId ?? ''}:${x.fileName ?? ''}`,
          )
        }
        continue
      }
      const candidate = (m[2] || m[1] || '').trim().toLowerCase()
      if (!candidate || ignoreIds.has(candidate)) continue
      if (candidate.endsWith('.json')) {
        const owner = modIndexByMixin.get(candidate)
        pushUnique(
          suspectedMods,
          {
            modId: owner?.modId ?? candidate.replace(/\.mixins?\.json$/, ''),
            fileName: owner?.fileName,
            reason: `${reason} (${candidate})`,
            confidence,
          },
          (x) => `${x.modId ?? ''}:${x.fileName ?? ''}`,
        )
      } else {
        const owner = modIndexById.get(candidate)
        pushUnique(
          suspectedMods,
          { modId: candidate, fileName: owner?.fileName, reason, confidence },
          (x) => `${x.modId ?? ''}:${x.fileName ?? ''}`,
        )
      }
    }
  }

  let category: ClientCrashCategory = 'none'
  let summary = 'No client crash signatures detected in the provided evidence.'

  const hasGpuDriver =
    /GLFW error 65542|GLFW error 65543|WGL: The driver does not appear to support OpenGL|Pixel format not accelerated|EXCEPTION_ACCESS_VIOLATION.*(?:atio6axx|nvoglv64|igxelpicd64|ig75icd64|igd10|opengl32|libGL)/i.test(combined) ||
    (Boolean(input.hsErrText?.trim()) && /(?:atio6axx|nvoglv64|igxelpicd64|ig9icd64|libGL|Metal|OpenGL)/i.test(input.hsErrText ?? ''))
  const hasOomKilled = input.exitCode === 137 || input.signal === 'SIGKILL' || /\bOOMKilled\b/i.test(combined)
  const hasOomHeap =
    /java\.lang\.OutOfMemoryError/i.test(combined) ||
    /There is insufficient memory for the Java Runtime Environment/i.test(combined)
  const hasJavaMismatch =
    /UnsupportedClassVersionError|has been compiled by a more recent version of the Java Runtime|class file version \d+\.\d+/i.test(combined) ||
    /requires version .* of 'java'/i.test(combined)
  const hasDuplicateMod = /Duplicate mods? found|Found duplicate mod/i.test(combined)
  const hasLoaderMismatch =
    /requires (?:version .* of )?(?:'?(?:fabricloader|fabric-loader|forge|neoforge|quilt_loader|minecraft)'?)/i.test(combined) ||
    /Mod (?:.*) requires (?:fabricloader|forge|neoforge|minecraft)/i.test(combined) ||
    /requires '?(?:fabricloader|forge|neoforge|minecraft)'? @/i.test(combined)
  const hasExplicitModConflict =
    /conflicts with|breaks any version|incompatible with mod|CONFLICT|BREAKS/i.test(combined) &&
    /Incompatible mods found!|ModResolutionException|ModLoadingException|Incompatible/i.test(combined)
  const hasMissingDep =
    /Incompatible mods found!|Missing or unsupported mandatory dependencies|ModResolutionException|Unsatisfied dependency|requires any version of|requires version .* of/i.test(combined)
  const hasShaderRenderConflict =
    /(?:iris|oculus|sodium|embeddium|rubidium|optifine|indium|immediatelyfast)/i.test(combined) &&
    /MixinApplyError|MixinTransformerError|InvalidMixinException|Shader|GlStateManager|RenderSystem|Iris|Sodium|Embeddium|Oculus|Indium|AbstractMethodError|NoSuchMethodError|IncompatibleClassChangeError/i.test(combined)
  const hasMixinConflict =
    /MixinApplyError|MixinTransformerError|InvalidMixinException|Critical injection failure|@Inject|@Redirect|@Overwrite.*failed/i.test(combined)
  const hasCorruptConfig =
    /ConfigLoadingException|ParsingException|com\.electronwill\.nightconfig|Failed loading config file|MalformedJsonException|JsonSyntaxException/i.test(combined)
  const hasTickingEntity = /Ticking entity/i.test(combined)
  const hasTickingBlockEntity = /Ticking block entity/i.test(combined)
  const hasCorruptWorld =
    /SessionLock\$ExceptionWorldConflict|Failed to lock level|Corrupt chunk|RegionFile|Invalid region|Error loading world|level\.dat/i.test(combined)
  const hasGenericCrash =
    Boolean(input.crashReportText?.trim()) ||
    Boolean(input.hsErrText?.trim()) ||
    (typeof input.exitCode === 'number' && input.exitCode !== 0) ||
    /Minecraft Crash Report|Encountered an unexpected exception|Unreported exception thrown!|FATAL|Crash report saved to/i.test(combined)

  if (hasGpuDriver) {
    category = 'gpu_driver_opengl'
    summary = 'Native graphics driver / OpenGL crash detected (GLFW or GPU driver fault).'
    recommendedActions.push('Check v:system GPU info, update GPU drivers, ensure Minecraft uses the discrete GPU, or disable shader/rendering mods (Sodium/Iris/OptiFine) to isolate.')
  } else if (hasOomKilled) {
    category = 'oom_killed'
    summary = 'Minecraft process was terminated by OS OOM killer (exit 137 / SIGKILL).'
    recommendedActions.push('Lower instance maxMemory below host RAM limit and close memory-heavy background apps.')
  } else if (hasOomHeap) {
    category = 'oom_heap'
    summary = 'JVM ran out of heap memory (OutOfMemoryError).'
    recommendedActions.push('Increase instance maxMemory via instances_edit (within host RAM from v:system; typically 4096–8192 MiB for large modpacks).')
  } else if (hasJavaMismatch) {
    category = 'java_version_mismatch'
    summary = 'Java runtime version is incompatible with this Minecraft/modpack instance.'
    recommendedActions.push('Run java_diagnose / read v:java, install the required Java major version via java_install, and switch with instances_edit.')
  } else if (hasDuplicateMod) {
    category = 'duplicate_mod'
    summary = 'Duplicate mod IDs were found in the instance mods/ directory.'
    recommendedActions.push('Disable or stage-remove the older duplicate JAR with resource_toggle({ kind: "mod", names: [...], action: "disable" }) or vfs_rm + install_apply.')
  } else if (hasExplicitModConflict) {
    category = 'mod_conflict'
    summary = 'Two installed mods explicitly declare an incompatibility (`breaks` / `conflicts`).'
    recommendedActions.push('Run mods_diagnose and mod_inspect to see exact conflict ranges; disable one of the conflicting mods with resource_toggle or switch one to a compatible version via modrinth_versions + install_stage + install_apply.')
  } else if (hasLoaderMismatch) {
    category = 'loader_version_mismatch'
    summary = 'One or more mods require a different Minecraft or mod-loader (Fabric/Forge/NeoForge/Quilt) version.'
    recommendedActions.push('Run mods_diagnose; either upgrade the mod loader via version_metadata + instances_edit + runtime_install, or switch the incompatible mod to a matching version via mod_update_check / modrinth_versions + install_stage.')
  } else if (hasMissingDep) {
    category = 'missing_dependency'
    summary = 'One or more mods have missing or incompatible mandatory dependencies.'
    recommendedActions.push('Run mods_diagnose and mod_dependencies_check, then stage missing deps with mod_dependencies_install (or install_stage) and apply with install_apply.')
  } else if (hasShaderRenderConflict) {
    category = 'shader_render_conflict'
    summary = 'Rendering or shader mod conflict (Sodium/Embeddium/Iris/Oculus/Indium/OptiFine/ImmediatelyFast).'
    recommendedActions.push('Check mod_inspect for rendering mod versions (e.g. Sodium + Iris/Indium pairing, or Sodium/NeoForge black-screen skill); switch to compatible versions or temporarily disable shaders/offending rendering mod.')
  } else if (hasMixinConflict) {
    category = 'mixin_conflict'
    summary = 'A Mixin transformation or injection conflict crashed the client.'
    recommendedActions.push('Use mod_inspect({ scope: "client", query: "<class-or-mixin>" }) to identify the owning JAR, then update/downgrade it or isolate with batch resource_toggle bisecting + launch + game_wait({ waitFor: "ready" }).')
  } else if (hasCorruptConfig) {
    category = 'corrupt_config'
    summary = 'A malformed or corrupted mod config file prevented Minecraft from loading.'
    recommendedActions.push(
      referencedConfigs.length > 0
        ? `Inspect and fix or delete the corrupted config file(s): ${referencedConfigs.join(', ')}.`
        : 'Inspect the referenced config file under config/ and repair syntax or delete it to regenerate defaults.',
    )
  } else if (hasTickingEntity) {
    category = 'ticking_entity'
    summary = 'Client/integrated server crashed while ticking an entity.'
    recommendedActions.push('Identify the entity mod with mod_inspect, back up the world save, and update or disable the offending mod.')
  } else if (hasTickingBlockEntity) {
    category = 'ticking_block_entity'
    summary = 'Client/integrated server crashed while ticking a block entity.'
    recommendedActions.push('Identify the block-entity mod with mod_inspect, back up the world save, and update or disable the offending mod.')
  } else if (hasCorruptWorld) {
    category = 'corrupt_world'
    summary = 'World lock conflict or corrupted save data detected.'
    recommendedActions.push('Ensure no other Minecraft process holds session.lock and verify world save integrity before editing.')
  } else if (hasGenericCrash) {
    category = 'unknown'
    summary = 'Client crash detected; inspect keyStackFrames, crash report, and logs, or bisect enabled mods with batch resource_toggle.'
    recommendedActions.push('Search full logs with client_logs_search and inspect suspect classes with mod_inspect. If no clear culprit is named, binary-search mods using batch resource_toggle({ kind: "mod", names: [...], action: "disable" }) + launch + game_wait({ waitFor: "ready" }).')
  }

  return {
    crashed: category !== 'none',
    category,
    summary,
    suspectedMods,
    keyStackFrames,
    referencedConfigs,
    recommendedActions,
    evidenceSource,
  }
}

/**
 * Lists and sorts crash reports / hs_err files in a local server directory newest-first.
 */
export async function listLocalServerCrashFiles(serverDir: string): Promise<{
  crashReports: Array<{ name: string; path: string; sizeBytes: number; mtimeMs: number }>
  hsErrLogs: Array<{ name: string; path: string; sizeBytes: number; mtimeMs: number }>
}> {
  const crashReports: Array<{ name: string; path: string; sizeBytes: number; mtimeMs: number }> = []
  const hsErrLogs: Array<{ name: string; path: string; sizeBytes: number; mtimeMs: number }> = []

  const crashDir = join(serverDir, 'crash-reports')
  const crashEntries = await readdir(crashDir, { withFileTypes: true }).catch(() => [])
  for (const entry of crashEntries) {
    if (!entry.isFile() || !entry.name.endsWith('.txt')) continue
    const full = join(crashDir, entry.name)
    const st = await lstat(full).catch(() => undefined)
    if (!st) continue
    crashReports.push({ name: entry.name, path: full, sizeBytes: st.size, mtimeMs: st.mtimeMs })
  }
  crashReports.sort((a, b) => b.mtimeMs - a.mtimeMs)

  const rootEntries = await readdir(serverDir, { withFileTypes: true }).catch(() => [])
  for (const entry of rootEntries) {
    if (!entry.isFile() || !/^hs_err_pid\d+\.log$/i.test(entry.name)) continue
    const full = join(serverDir, entry.name)
    const st = await lstat(full).catch(() => undefined)
    if (!st) continue
    hsErrLogs.push({ name: entry.name, path: full, sizeBytes: st.size, mtimeMs: st.mtimeMs })
  }
  hsErrLogs.sort((a, b) => b.mtimeMs - a.mtimeMs)

  return { crashReports, hsErrLogs }
}

/**
 * Checks whether a local TCP port (e.g. `server-port` from server.properties) is already in use.
 */
export async function checkLocalPortInUse(port: number): Promise<boolean> {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return false
  return new Promise<boolean>((resolve) => {
    const server = createServer()
    server.unref()
    server.once('error', (err: NodeJS.ErrnoException) => {
      resolve(err.code === 'EADDRINUSE')
    })
    server.once('listening', () => {
      server.close(() => resolve(false))
    })
    server.listen({ port, host: '0.0.0.0', exclusive: true })
  })
}

export function parseServerPropertiesPort(content: string): number {
  const match = content.match(/^\s*server-port\s*=\s*(\d+)/m)
  if (!match) return 25565
  const parsed = Number(match[1])
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535 ? parsed : 25565
}
