import os from 'node:os'
import { access, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  type CompatibleDetail,
  type ModLoaderCheckTarget,
  type ModResourceLike,
  createAgentModDiagnosis,
  getAgentModCompatibilityGuidance,
  getModDependencies,
  getModLoaderIncompatibilities,
  getModProvides,
  getModsCompatiblity,
} from '@xmcl/instance'
import {
  asInstanceId,
  type AgentMarketProjectListPresentation,
  type AgentMarketProjectType,
} from '@xmcl/runtime-api'
import type { ProjectVersion, SearchResult } from '@xmcl/modrinth'
import { curseforgeUnavailablePlan, type DependencyPlan } from './dependencies'
import { resolveLoaderSentinels, type LoaderCatalog } from './loaderResolve'
import type {
  CurseforgeFileSummary,
  InstanceSummary,
  LauncherPort,
  ModrinthVersionChoice,
  SystemInfoSummary,
} from './port'

export interface XmclControlServices {
  instances: {
    getSharedInstancesState(): Promise<{
      instances: Array<{ path: string; name: string; runtime?: object; version?: string }>
      all: Record<string, { name?: string; runtime?: object; version?: string }>
    }>
    createInstance(options: { name: string; runtime?: Record<string, string> }): Promise<string>
    duplicateInstance?(path: string): Promise<string>
    deleteInstance?(path: string, deleteData?: boolean): Promise<void>
    editInstance?(options: {
      instancePath: string
      name?: string
      runtime?: Record<string, string>
      version?: string
      java?: string
      minMemory?: number
      maxMemory?: number
    }): Promise<void>
  }
  loaders?: LoaderCatalog
  users?: {
    getUserState(): Promise<{
      users: Record<
        string,
        {
          id: string
          username: string
          authority: string
          selectedProfile?: string
          profiles?: Record<string, { name?: string }>
        }
      >
    }>
  }
  catalog?: {
    searchProjects(
      options: {
        query?: string
        limit?: number
        offset?: number
        index?: string
        facets?: string
      },
      signal?: AbortSignal,
    ): Promise<SearchResult>
    getProjectVersions(
      projectId: string,
      query?: { loaders?: string[]; gameVersions?: string[]; featured?: boolean },
      signal?: AbortSignal,
    ): Promise<ProjectVersion[]>
    getProject?(projectId: string, signal?: AbortSignal): Promise<{ project_type?: string }>
  }
  curseforge?: {
    searchMods(
      options: {
        searchFilter?: string
        classId?: number
        categoryId?: number
        slug?: string
        gameVersion?: string
        modLoaderType?: number
        sortField?: number
        sortOrder?: 'asc' | 'desc'
        index?: number
        pageSize?: number
      },
      signal?: AbortSignal,
    ): Promise<{
      data: Array<{
        id: number
        slug: string
        name: string
        summary: string
        classId?: number | null
        downloadCount: number
        logo?: { thumbnailUrl?: string; url?: string } | null
        authors?: Array<{ name: string }>
        latestFiles?: Array<{
          id: number
          modId: number
          fileName: string
          displayName: string
          gameVersions: string[]
          releaseType: number
          fileDate: string
        }>
      }>
      pagination?: { totalCount?: number }
    }>
    getModFiles(
      options: {
        modId: number
        gameVersion?: string
        modLoaderType?: number
        index?: number
        pageSize?: number
      },
      signal?: AbortSignal,
    ): Promise<{
      data: Array<{
        id: number
        modId: number
        fileName: string
        displayName: string
        gameVersions: string[]
        releaseType: number
        fileDate: string
      }>
    }>
    hasApiKey?: () => boolean
  }
  install: {
    stageInstanceFiles(options: {
      path: string
      oldFiles: unknown[]
      files: unknown[]
    }): Promise<unknown>
    getInstanceInstallManifest(path: string): Promise<
      | {
          files?: Array<{ path: string; modrinth?: { projectId: string; versionId: string } }>
          oldFiles?: Array<{ path: string }>
        }
      | undefined
    >
    applyInstanceInstallManifest(path: string): Promise<void>
    discardInstanceInstallManifest?(path: string): Promise<void>
  }
  modpack: {
    importModpack(path: string): Promise<{ instancePath: string }>
  }
  versions: {
    installInstance(request: {
      type: 'instance'
      instancePath: string
      runtime: object
      selectedVersion?: string
    }): Promise<{ version: string }>
    install(request: { type: 'server'; runtime: object; path: string }): Promise<string>
  }
  processes: {
    kill(pid: number, force?: boolean): Promise<void>
    getGameProcesses(): Promise<
      Array<{ pid: number; side: string; ready: boolean; options: { gameDirectory: string } }>
    >
  }
  logs: {
    getLogContent(instancePath: string, name: string): Promise<string>
    getServerLogContent(instancePath: string, name: string): Promise<string>
    listLaunches?(instancePath: string): Promise<
      Array<{
        launchId: string
        side: string
        version: string
        state: string
        exitCode?: number
        startedAt: number
        endedAt?: number
        evidenceFiles?: string[]
      }>
    >
    getLaunchEvidence?(
      instancePath: string,
      launchId: string,
      name: 'game.log' | 'debug.log' | 'crash-report.txt' | 'launcher-output.log',
    ): Promise<string | undefined>
  }
  commands: {
    dispatch(
      id: string,
      input: unknown,
      opts?: { signal?: AbortSignal; mode?: 'cli' },
    ): Promise<unknown>
  }
  dependencies?: {
    plan(input: {
      instanceId: string
      ref: string
      includeOptional?: string[]
      signal?: AbortSignal
    }): Promise<DependencyPlan>
  }
  mods?: {
    installToServer(instancePath: string, files: string[]): Promise<void>
    enable?(options: { path: string; files: string[] }): Promise<void>
    disable?(options: { path: string; files: string[] }): Promise<void>
    watch?(instancePath: string): Promise<{
      files: Array<{
        fileName: string
        name?: string
        path: string
        hash?: string
        size?: number
      }>
    }>
    getInstalledMods?(instancePath: string): Promise<Array<{
      fileName: string
      enabled: boolean
      metadata: {
        fabric?: unknown
        forge?: unknown
        neoforge?: unknown
        liteloader?: unknown
        quilt?: unknown
      }
    }>>
  }
  environment?: {
    modrinthServerSide(projectId: string, signal?: AbortSignal): Promise<string>
  }
  java?: {
    getJavaState(): Promise<{
      all: Array<{
        path: string
        version: string
        majorVersion: number
        valid: boolean
      }>
    }>
  }
  resourcePacks?: {
    watch(instancePath: string): Promise<{
      files: Array<{
        fileName: string
        name?: string
        path: string
        hash?: string
        size?: number
      }>
    }>
  }
  shaderPacks?: {
    watch(instancePath: string): Promise<{
      files: Array<{
        fileName: string
        name?: string
        path: string
        hash?: string
        size?: number
      }>
    }>
  }
  saves?: {
    getInstanceSaves(instancePath: string): Promise<
      Array<{
        name: string
        path: string
        mode?: number
        cheat?: boolean
        gameVersion?: string
        lastPlayed?: number
      }>
    >
    importSave?(options: {
      path: string
      instancePath: string
      saveName?: string
    }): Promise<string>
    exportSave?(options: {
      instancePath: string
      saveName: string
      destination: string
      zip?: boolean
    }): Promise<void>
    cloneSave?(options: {
      srcInstancePath: string
      destInstancePath: string | string[]
      saveName: string
      newSaveName?: string
    }): Promise<void>
  }
  versionMetadata?: {
    getMinecraftVersions(force?: boolean): Promise<{
      latest: { release: string; snapshot: string }
      versions: Array<{ id: string; type: string; releaseTime: string }>
    }>
    getFabricVersions(force?: boolean): Promise<{
      loaderVersions: Array<{ version: string; stable?: boolean }>
    }>
    getForgeVersions(minecraft: string, force?: boolean): Promise<
      Array<{ version: string; type?: string; date?: string }>
    >
    getQuiltVersions(force?: boolean): Promise<{
      loaderVersions: Array<{ version: string; stable?: boolean }>
    }>
    getNeoForgedVersions(minecraft: string, force?: boolean): Promise<string[]>
  }
  localVersions?: {
    getLocalVersions(): Promise<{
      local: Array<{
        id: string
        minecraft: string
        forge?: string
        fabric?: string
        quilt?: string
        neoForged?: string
      }>
    }>
  }
  options?: {
    getGameOptions(instancePath: string): Promise<{ resourcePacks?: string[] }>
    editGameSetting?(options: { instancePath: string; resourcePacks?: string[] }): Promise<void>
    getShaderOptions(instancePath: string): Promise<{ shaderPack?: string }>
    editShaderOptions?(options: { instancePath: string; shaderPack: string }): Promise<void>
    getIrisShaderOptions?(instancePath: string): Promise<Record<string, string>>
    editIrisShaderOptions?(options: { instancePath: string; shaderPack: string }): Promise<void>
    getOculusShaderOptions?(instancePath: string): Promise<Record<string, string>>
    editOculusShaderOptions?(options: { instancePath: string; shaderPack: string }): Promise<void>
  }
  system?: {
    getSystemInfo(): Promise<SystemInfoSummary>
  }
  theme?: {
    getCustomCss(): Promise<string>
    setCustomCss(css: string): Promise<void>
    getCurrentTheme?(): Promise<{ settings?: Record<string, unknown>; [key: string]: unknown } | undefined>
    setCurrentTheme?(data: Record<string, unknown>): Promise<void>
  }
}

function uninspectedPlan(ref: string): DependencyPlan {
  if (ref.startsWith('curseforge:')) {
    return curseforgeUnavailablePlan(
      '',
      [],
      'CurseForge dependencies were not queried. An empty list would mean the provider was not asked, not that the file has no dependencies.',
    )
  }
  return {
    provider: ref.startsWith('modrinth:') ? 'modrinth' : 'other',
    context: { minecraft: '', loaders: [] },
    root: null,
    dependencies: [],
    blocked: [
      {
        code: 'unresolved',
        message:
          'Dependency metadata was not queried. An empty dependency list would mean the provider was not asked, not that the mod has no dependencies.',
      },
    ],
    truncated: false,
    limitation: 'No market metadata client is configured for this process.',
    install: [],
  }
}

function cancelled() {
  return Object.assign(new Error('task cancelled'), { code: 'task_cancelled', effect: 'none' as const })
}

function accountRequired(error: unknown) {
  return (
    !!error &&
    typeof error === 'object' &&
    (error as { name?: string }).name === 'CommandMissingInput' &&
    /user selection required/i.test(error instanceof Error ? error.message : '')
  )
}

function runtimeFields(instance: { runtime?: object; version?: string } | undefined): Omit<
  InstanceSummary,
  'id' | 'name'
> {
  const runtime = (instance?.runtime ?? {}) as Record<string, unknown>
  const text = (key: string) => (typeof runtime[key] === 'string' ? (runtime[key] as string) : '')
  return {
    minecraft: text('minecraft'),
    fabricLoader: text('fabricLoader'),
    forge: text('forge'),
    quiltLoader: text('quiltLoader'),
    neoForged: text('neoForged'),
    version: typeof instance?.version === 'string' ? instance.version : '',
  }
}

function instanceContext(fields: Omit<InstanceSummary, 'id' | 'name'>) {
  return {
    minecraft: fields.minecraft,
    loaders: [fields.fabricLoader && 'fabric', fields.forge && 'forge', fields.quiltLoader && 'quilt', fields.neoForged && 'neoforge'].filter(
      (loader): loader is string => Boolean(loader),
    ),
  }
}

function versionChoice(version: ProjectVersion): ModrinthVersionChoice {
  const ref = `modrinth:${version.project_id}@${version.id}`
  return {
    versionId: version.id,
    versionNumber: version.version_number,
    gameVersions: version.game_versions,
    loaders: version.loaders,
    ref,
    installRef: ref,
  }
}

async function marketContext(services: XmclControlServices, instanceId?: string) {
  if (!instanceId) return { minecraft: '', loaders: [] as string[] }
  const state = await services.instances.getSharedInstancesState()
  return instanceContext(runtimeFields(state.all[instanceId]))
}

function expandQueryLoaders(context: { minecraft: string; loaders: string[] }): string[] {
  if (
    context.minecraft === '1.20.1' &&
    context.loaders.includes('neoforge') &&
    !context.loaders.includes('forge')
  ) {
    return [...context.loaders, 'forge']
  }
  return context.loaders
}

function usesModLoaderFilter(projectType?: string): boolean {
  return projectType !== 'shader' && projectType !== 'resourcepack' && projectType !== 'datapack'
}

function catalogFailure(error: unknown): never {
  const status =
    error && typeof error === 'object' && 'status' in error ? ` status ${String((error as { status: unknown }).status)}` : ''
  const message = error instanceof Error ? error.message : String(error)
  throw Object.assign(new Error(`Modrinth catalog request failed.${status} ${message.slice(0, 300)}`), {
    code: 'unavailable',
    retryable: true,
  })
}

const CURSEFORGE_LOADER_TYPE: Record<string, number> = {
  forge: 1,
  fabric: 4,
  quilt: 5,
  neoforge: 6,
}

function curseforgeLoaderType(loaders: string[]): number | undefined {
  for (const loader of loaders) {
    const mapped = CURSEFORGE_LOADER_TYPE[loader]
    if (mapped !== undefined) return mapped
  }
  return undefined
}

function curseforgeClassToProjectType(classId?: number | null): AgentMarketProjectType {
  switch (classId) {
    case 12:
      return 'resourcepack'
    case 4471:
      return 'modpack'
    case 6552:
      return 'shader'
    case 6945:
      return 'datapack'
    default:
      return 'mod'
  }
}

function curseforgeFileSummary(file: {
  id: number
  modId: number
  fileName: string
  displayName: string
  gameVersions: string[]
  releaseType: number
  fileDate: string
}): CurseforgeFileSummary {
  const ref = `curseforge:${file.modId}/${file.id}`
  return {
    fileId: file.id,
    projectId: file.modId,
    fileName: file.fileName,
    displayName: file.displayName,
    gameVersions: file.gameVersions,
    releaseType: file.releaseType,
    fileDate: file.fileDate,
    ref,
    installRef: ref,
  }
}

function curseforgeFailure(error: unknown): never {
  const status =
    error && typeof error === 'object' && 'statusCode' in error
      ? Number((error as { statusCode: unknown }).statusCode)
      : error && typeof error === 'object' && 'status' in error
        ? Number((error as { status: unknown }).status)
        : undefined
  if (status === 401 || status === 403) {
    throw Object.assign(
      new Error('CurseForge API request was rejected (401/403). Check CURSEFORGE_API_KEY.'),
      { code: 'unavailable', retryable: false },
    )
  }
  const rawMessage = error instanceof Error ? error.message : String(error)
  const sanitized = process.env.CURSEFORGE_API_KEY
    ? rawMessage.split(process.env.CURSEFORGE_API_KEY).join('[REDACTED]')
    : rawMessage
  const statusText = Number.isFinite(status) ? ` status ${status}` : ''
  throw Object.assign(
    new Error(`CurseForge request failed.${statusText} ${sanitized.slice(0, 300)}`),
    { code: 'unavailable', retryable: true },
  )
}

function nonModStagePlan(ref: string): DependencyPlan {
  const provider = ref.startsWith('modrinth:')
    ? 'modrinth'
    : ref.startsWith('curseforge:')
      ? 'curseforge'
      : 'other'
  return {
    provider,
    context: { minecraft: '', loaders: [] },
    root: null,
    dependencies: [],
    blocked: [],
    truncated: false,
    install: [{ ref, versionId: ref, role: 'root' }],
  }
}

function matchResourceEntry<T extends { fileName: string; name?: string; path: string }>(
  files: T[],
  query: string,
): T | undefined {
  const target = query.trim().toLowerCase()
  const stripDisabled = (value: string) =>
    value.toLowerCase().endsWith('.disabled') ? value.slice(0, -'.disabled'.length).toLowerCase() : value.toLowerCase()
  return (
    files.find((f) => f.fileName.toLowerCase() === target || f.path.toLowerCase() === target) ??
    files.find((f) => stripDisabled(f.fileName) === stripDisabled(target)) ??
    files.find((f) => f.name?.toLowerCase() === target)
  )
}

function fallbackSystemInfo(): SystemInfoSummary {
  const cpus = os.cpus()
  return {
    operatingSystem: {
      name: os.type(),
      platform: process.platform,
      release: os.release(),
      arch: process.arch,
    },
    cpu: {
      model: cpus[0]?.model.trim() ?? 'unknown',
      logicalCores: cpus.length,
      speedMHz: cpus[0]?.speed ?? 0,
    },
    memory: {
      totalBytes: os.totalmem(),
      freeBytes: os.freemem(),
    },
  }
}

/**
 * Adapt existing launcher services onto the agent-control port.
 * Launch goes through the allowlisted `instance.launch` command so account
 * tokens stay inside that command and are not part of this port's result.
 */
export function createServiceLauncherPort(services: XmclControlServices): LauncherPort {
  const startedAt = new Map<number, number>()
  return {
    async listInstances() {
      const state = await services.instances.getSharedInstancesState()
      return state.instances.map((instance) => {
        const full = state.all[instance.path] ?? instance
        return {
          id: asInstanceId(instance.path),
          name: instance.name,
          ...runtimeFields(full),
        }
      })
    },
    instanceRoot(id) {
      return id
    },
    async createInstance(input) {
      const resolvedInput = await resolveLoaderSentinels(input, services.loaders)
      const chosen = resolvedInput.input
      const runtime: Record<string, string> = {}
      if (chosen.minecraft) runtime.minecraft = chosen.minecraft
      if (chosen.fabricLoader) runtime.fabricLoader = chosen.fabricLoader
      if (chosen.forge) runtime.forge = chosen.forge
      if (chosen.quiltLoader) runtime.quiltLoader = chosen.quiltLoader
      if (chosen.neoForged) runtime.neoForged = chosen.neoForged
      const path = await services.instances.createInstance({
        name: chosen.name,
        runtime: Object.keys(runtime).length > 0 ? runtime : undefined,
      })
      return {
        id: asInstanceId(path),
        name: chosen.name,
        ...runtimeFields({ runtime, version: '' }),
        ...(resolvedInput.resolved.length > 0 ? { resolved: resolvedInput.resolved } : {}),
      }
    },
    async editInstance(input) {
      if (!services.instances.editInstance) {
        throw Object.assign(new Error('Instance editing is not available in this process'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      const state = await services.instances.getSharedInstancesState()
      const existing = state.all[input.instanceId]
      const listed = state.instances.find((item) => item.path === input.instanceId)
      if (!existing && !listed) {
        throw Object.assign(new Error(`Instance not found: ${input.instanceId}`), {
          code: 'not_found',
          retryable: false,
        })
      }
      const currentRuntime = runtimeFields(existing ?? listed)
      const resolveCandidate = {
        minecraft: input.minecraft ?? (currentRuntime.minecraft || undefined),
        fabricLoader: input.fabricLoader !== undefined && input.fabricLoader !== '' ? input.fabricLoader : undefined,
        forge: input.forge !== undefined && input.forge !== '' ? input.forge : undefined,
        quiltLoader: input.quiltLoader !== undefined && input.quiltLoader !== '' ? input.quiltLoader : undefined,
        neoForged: input.neoForged !== undefined && input.neoForged !== '' ? input.neoForged : undefined,
      }
      const resolvedInput = await resolveLoaderSentinels(resolveCandidate, services.loaders)
      const nextRuntime: Record<string, string> = {
        minecraft: currentRuntime.minecraft,
        fabricLoader: currentRuntime.fabricLoader,
        forge: currentRuntime.forge,
        quiltLoader: currentRuntime.quiltLoader,
        neoForged: currentRuntime.neoForged,
      }
      let runtimeChanged = false
      if (input.minecraft !== undefined && input.minecraft !== nextRuntime.minecraft) {
        nextRuntime.minecraft = input.minecraft
        runtimeChanged = true
      }
      const loaderFields = ['fabricLoader', 'forge', 'quiltLoader', 'neoForged'] as const
      if (input.noLoader === true) {
        for (const field of loaderFields) {
          if (nextRuntime[field] !== '') {
            nextRuntime[field] = ''
            runtimeChanged = true
          }
        }
        nextRuntime.optifine = ''
        nextRuntime.labyMod = ''
        runtimeChanged = true
      } else {
        if (input.clearOtherLoaders === true) {
          for (const field of loaderFields) {
            if (input[field] === undefined && nextRuntime[field] !== '') {
              nextRuntime[field] = ''
              runtimeChanged = true
            }
          }
          nextRuntime.optifine = ''
          nextRuntime.labyMod = ''
          runtimeChanged = true
        }
        for (const field of loaderFields) {
          if (input[field] !== undefined) {
            const nextValue = input[field] === '' ? '' : (resolvedInput.input[field] ?? input[field] ?? '')
            if (nextValue !== nextRuntime[field]) {
              nextRuntime[field] = nextValue
              runtimeChanged = true
            }
          }
        }
      }
      if (input.java !== undefined && input.java !== '' && services.java) {
        const javaState = await services.java.getJavaState()
        const validJavas = (javaState.all ?? []).filter((j) => j.valid !== false)
        const matched = validJavas.find((j) => j.path === input.java)
        if (!matched) {
          const available = validJavas.map((j) => j.path).join(', ')
          throw Object.assign(
            new Error(
              `Java executable not found or invalid: "${input.java}".${available ? ` Available valid Java paths: ${available}` : ' No valid Java installations found.'}`,
            ),
            { code: 'validation', retryable: true },
          )
        }
      }
      const patch: Parameters<NonNullable<XmclControlServices['instances']['editInstance']>>[0] = {
        instancePath: input.instanceId,
      }
      if (input.name !== undefined) patch.name = input.name
      if (runtimeChanged) {
        patch.runtime = nextRuntime
        patch.version = ''
      }
      if (input.java !== undefined) patch.java = input.java
      if (input.minMemory !== undefined) patch.minMemory = input.minMemory
      if (input.maxMemory !== undefined) patch.maxMemory = input.maxMemory
      await services.instances.editInstance(patch)
      const updatedState = await services.instances.getSharedInstancesState()
      const updated = updatedState.all[input.instanceId] ?? updatedState.instances.find((item) => item.path === input.instanceId)
      const updatedName =
        input.name ??
        updatedState.instances.find((item) => item.path === input.instanceId)?.name ??
        listed?.name ??
        ''
      return {
        id: input.instanceId,
        name: updatedName,
        ...runtimeFields(
          runtimeChanged
            ? { runtime: nextRuntime, version: '' }
            : updated ?? { runtime: nextRuntime, version: currentRuntime.version },
        ),
        ...(resolvedInput.resolved.length > 0 ? { resolved: resolvedInput.resolved } : {}),
      }
    },
    async deleteInstance(id, deleteFiles) {
      if (!services.instances.deleteInstance) {
        throw Object.assign(new Error('Instance delete is not available in this process'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      await services.instances.deleteInstance(id, deleteFiles)
    },
    async listAccounts() {
      const state = await services.users?.getUserState()
      const users = Object.values(state?.users ?? {})
      // UserState does not store a selected user id (selection is client-side);
      // BackendCommandHost.resolveUser() falls back to Object.values(state.users)[0]
      // when launch is called without an explicit user id.
      return users.map((user, index) => ({
        id: user.id,
        username: user.username,
        authority: user.authority,
        profileId: user.selectedProfile ?? '',
        profileName: user.profiles?.[user.selectedProfile ?? '']?.name ?? '',
        launchWillUse: index === 0,
      }))
    },
    async searchModrinth(input) {
      if (!services.catalog) catalogFailure(new Error('Modrinth catalog is not configured in this process'))
      const rawContext = input.all ? { minecraft: '', loaders: [] as string[] } : await marketContext(services, input.instanceId)
      const effectiveMinecraft = input.gameVersion ?? rawContext.minecraft
      const effectiveLoaders = input.loader ? [input.loader] : rawContext.loaders
      const context = { minecraft: effectiveMinecraft, loaders: effectiveLoaders }
      const projectType = input.projectType ?? 'mod'
      const filterByLoader = usesModLoaderFilter(projectType)
      const queryLoaders = filterByLoader ? expandQueryLoaders(context) : []
      const facets: string[][] = [[`project_type:${projectType}`]]
      if (context.minecraft) facets.push([`versions:${context.minecraft}`])
      if (queryLoaders.length > 0) {
        facets.push(queryLoaders.map((loader) => `categories:${loader}`))
      }
      if (input.categories?.length) {
        for (const category of input.categories) {
          facets.push([`categories:${category}`])
        }
      }
      if (input.license) {
        facets.push([`license:${input.license}`])
      }
      if (input.environment === 'client') {
        facets.push(['client_side:required', 'client_side:optional'])
      } else if (input.environment === 'server') {
        facets.push(['server_side:required', 'server_side:optional'])
      }
      const limit = input.limit ?? 5
      const page = input.page ?? 1
      const offset = (page - 1) * limit
      let result: SearchResult
      try {
        result = await services.catalog.searchProjects(
          {
            query: input.query,
            limit,
            ...(offset > 0 ? { offset } : {}),
            ...(input.index ? { index: input.index } : {}),
            facets: JSON.stringify(facets),
          },
          input.signal,
        )
      } catch (error) {
        catalogFailure(error)
      }
      const resolveBest = limit <= 10
      const hits = []
      const presentationItems: AgentMarketProjectListPresentation['items'] = []
      for (const hit of result.hits) {
        let best: ModrinthVersionChoice | null = null
        if (resolveBest) {
          try {
            const versions = await services.catalog.getProjectVersions(
              hit.project_id,
              {
                loaders: queryLoaders.length > 0 ? queryLoaders : undefined,
                gameVersions: context.minecraft ? [context.minecraft] : undefined,
              },
              input.signal,
            )
            const first = versions[0]
            if (first) best = versionChoice(first)
          } catch (error) {
            catalogFailure(error)
          }
        }
        const installRef = best?.ref ?? (hit.latest_version ? `modrinth:${hit.project_id}@${hit.latest_version}` : undefined)
        hits.push({
          projectId: hit.project_id,
          slug: hit.slug,
          title: hit.title,
          description: hit.description.slice(0, 240),
          projectType: hit.project_type,
          best,
          ...(installRef ? { installRef } : {}),
        })
        const normalizedType: AgentMarketProjectType =
          hit.project_type === 'resourcepack' ||
          hit.project_type === 'shader' ||
          hit.project_type === 'modpack' ||
          hit.project_type === 'datapack'
            ? hit.project_type
            : 'mod'
        presentationItems.push({
          provider: 'modrinth',
          projectType: normalizedType,
          id: hit.project_id,
          title: hit.title,
          description: hit.description.slice(0, 240),
          ...(hit.icon_url ? { icon: hit.icon_url } : {}),
          ...(hit.author ? { author: hit.author } : {}),
          ...(typeof hit.downloads === 'number' ? { downloads: hit.downloads } : {}),
          ...(installRef ? { installRef } : {}),
        })
      }
      const total = result.total_hits
      const totalPages = Math.max(1, Math.ceil(total / limit))
      const presentation: AgentMarketProjectListPresentation = {
        type: 'market-project-list',
        source: 'modrinth',
        query: input.query,
        total,
        page,
        pageSize: limit,
        totalPages,
        items: presentationItems,
      }
      return {
        query: input.query,
        context,
        total,
        page,
        pageSize: limit,
        totalPages,
        hits,
        presentation,
      }
    },
    async listModrinthVersions(input) {
      if (!services.catalog) catalogFailure(new Error('Modrinth catalog is not configured in this process'))
      const rawContext = input.all ? { minecraft: '', loaders: [] as string[] } : await marketContext(services, input.instanceId)
      const effectiveMinecraft = input.gameVersion ?? rawContext.minecraft
      const effectiveLoaders = input.loader ? [input.loader] : rawContext.loaders
      const context = { minecraft: effectiveMinecraft, loaders: effectiveLoaders }
      let loaders: string[] | undefined
      if (input.loader) {
        loaders = expandQueryLoaders(context)
      } else if (!input.all && input.instanceId && context.loaders.length > 0) {
        const project = await services.catalog.getProject?.(input.project, input.signal).catch(() => undefined)
        if (usesModLoaderFilter(project?.project_type)) {
          loaders = expandQueryLoaders(context)
        }
      }
      let versions: ProjectVersion[]
      try {
        versions = await services.catalog.getProjectVersions(
          input.project,
          {
            loaders,
            gameVersions: context.minecraft && (input.gameVersion || (!input.all && input.instanceId))
              ? [context.minecraft]
              : undefined,
            ...(input.featured !== undefined ? { featured: input.featured } : {}),
          },
          input.signal,
        )
      } catch (error) {
        catalogFailure(error)
      }
      const limit = input.limit ?? 5
      const page = input.page ?? 1
      const offset = (page - 1) * limit
      return {
        project: input.project,
        context,
        total: versions.length,
        page,
        pageSize: limit,
        versions: versions.slice(offset, offset + limit).map(versionChoice),
      }
    },
    ...(services.curseforge
      ? {
          async searchCurseforge(input) {
            const hasKey = services.curseforge!.hasApiKey
              ? services.curseforge!.hasApiKey()
              : Boolean(process.env.CURSEFORGE_API_KEY)
            if (!hasKey) {
              throw Object.assign(
                new Error('CurseForge API key is not configured (CURSEFORGE_API_KEY).'),
                { code: 'unavailable', retryable: false },
              )
            }
            const classId = input.classId ?? 6
            const rawContext = input.all ? { minecraft: '', loaders: [] as string[] } : await marketContext(services, input.instanceId)
            const effectiveMinecraft = input.gameVersion ?? rawContext.minecraft
            const effectiveLoaders = input.loader ? [input.loader] : rawContext.loaders
            const context = { minecraft: effectiveMinecraft, loaders: effectiveLoaders }
            const filterByLoader = classId === 6
            const modLoaderType = filterByLoader ? curseforgeLoaderType(context.loaders) : undefined
            const pageSize = input.limit ?? 10
            const page = input.page ?? 1
            const index = (page - 1) * pageSize
            let response
            try {
              response = await services.curseforge!.searchMods(
                {
                  searchFilter: input.query,
                  classId,
                  ...(input.category !== undefined ? { categoryId: input.category } : {}),
                  ...(input.slug ? { slug: input.slug } : {}),
                  gameVersion: context.minecraft || undefined,
                  modLoaderType,
                  ...(input.sort !== undefined ? { sortField: input.sort } : {}),
                  ...(input.order ? { sortOrder: input.order } : {}),
                  ...(index > 0 ? { index } : {}),
                  pageSize,
                },
                input.signal,
              )
            } catch (error) {
              curseforgeFailure(error)
            }
            const total = response.pagination?.totalCount ?? response.data.length
            const totalPages = Math.max(1, Math.ceil(total / pageSize))
            const presentation: AgentMarketProjectListPresentation = {
              type: 'market-project-list',
              source: 'curseforge',
              query: input.query,
              total,
              page,
              pageSize,
              totalPages,
              items: response.data.map((mod) => {
                const firstFile = mod.latestFiles?.[0]
                const installRef = firstFile ? `curseforge:${mod.id}/${firstFile.id}` : undefined
                return {
                  provider: 'curseforge' as const,
                  projectType: curseforgeClassToProjectType(mod.classId ?? classId),
                  id: String(mod.id),
                  title: mod.name,
                  description: (mod.summary ?? '').slice(0, 240),
                  ...(mod.logo?.thumbnailUrl || mod.logo?.url ? { icon: mod.logo?.thumbnailUrl || mod.logo?.url } : {}),
                  ...(mod.authors?.length ? { author: mod.authors.map((a) => a.name).join(', ') } : {}),
                  ...(typeof mod.downloadCount === 'number' ? { downloads: mod.downloadCount } : {}),
                  ...(installRef ? { installRef } : {}),
                }
              }),
            }
            return {
              query: input.query,
              classId,
              context,
              total,
              page,
              pageSize,
              totalPages,
              hits: response.data.map((mod) => ({
                projectId: mod.id,
                slug: mod.slug,
                name: mod.name,
                summary: (mod.summary ?? '').slice(0, 240),
                classId: mod.classId ?? undefined,
                downloadCount: mod.downloadCount,
                latestFiles: (mod.latestFiles ?? []).slice(0, 3).map(curseforgeFileSummary),
              })),
              presentation,
            }
          },
          async listCurseforgeFiles(input) {
            const hasKey = services.curseforge!.hasApiKey
              ? services.curseforge!.hasApiKey()
              : Boolean(process.env.CURSEFORGE_API_KEY)
            if (!hasKey) {
              throw Object.assign(
                new Error('CurseForge API key is not configured (CURSEFORGE_API_KEY).'),
                { code: 'unavailable', retryable: false },
              )
            }
            const rawContext = input.all ? { minecraft: '', loaders: [] as string[] } : await marketContext(services, input.instanceId)
            const effectiveMinecraft = input.gameVersion ?? rawContext.minecraft
            const effectiveLoaders = input.loader ? [input.loader] : rawContext.loaders
            const context = { minecraft: effectiveMinecraft, loaders: effectiveLoaders }
            const modLoaderType = (input.loader || (!input.all && input.instanceId))
              ? curseforgeLoaderType(context.loaders)
              : undefined
            const pageSize = input.limit ?? 10
            const page = input.page ?? 1
            const index = (page - 1) * pageSize
            let response
            try {
              response = await services.curseforge!.getModFiles(
                {
                  modId: input.projectId,
                  gameVersion: context.minecraft && (input.gameVersion || (!input.all && input.instanceId))
                    ? context.minecraft
                    : undefined,
                  modLoaderType,
                  ...(index > 0 ? { index } : {}),
                  pageSize,
                },
                input.signal,
              )
              if (
                response.data.length === 0 &&
                context.minecraft === '1.20.1' &&
                modLoaderType === CURSEFORGE_LOADER_TYPE.neoforge
              ) {
                response = await services.curseforge!.getModFiles(
                  {
                    modId: input.projectId,
                    gameVersion: context.minecraft,
                    modLoaderType: CURSEFORGE_LOADER_TYPE.forge,
                    ...(index > 0 ? { index } : {}),
                    pageSize,
                  },
                  input.signal,
                )
              }
            } catch (error) {
              curseforgeFailure(error)
            }
            return {
              projectId: input.projectId,
              context,
              page,
              pageSize,
              files: response.data.slice(0, pageSize).map(curseforgeFileSummary),
            }
          },
        }
      : {}),
    async planMarket(input) {
      if (!services.dependencies) return uninspectedPlan(input.ref)
      return services.dependencies.plan(input)
    },
    async stageMarket(input) {
      const kind = input.kind ?? 'mod'
      if (kind !== 'mod') {
        const commandId =
          kind === 'resourcepack'
            ? 'resourcepack.install'
            : kind === 'shaderpack'
              ? 'shaderpack.install'
              : 'save.install'
        await services.commands.dispatch(
          commandId,
          { ref: input.ref, instance: input.instanceId },
          { mode: 'cli', signal: input.signal },
        )
        const manifest = await services.install.getInstanceInstallManifest(input.instanceId)
        return {
          staged: true,
          policy: 'none',
          files: manifest?.files?.map((file) => file.path) ?? [],
          plan: nonModStagePlan(input.ref),
        }
      }
      const policy = input.dependencies ?? 'required'
      const plan = await this.planMarket!(input)
      if (policy === 'required' && plan.blocked.length > 0) {
        return { staged: false, policy, files: [], plan }
      }
      const refs = policy === 'none' ? [input.ref] : plan.install.map((item) => item.ref)
      for (const ref of refs) {
        await services.commands.dispatch(
          'mod.install',
          { ref, instance: input.instanceId, dependencies: false },
          { mode: 'cli', signal: input.signal },
        )
      }
      const manifest = await services.install.getInstanceInstallManifest(input.instanceId)
      return {
        staged: true,
        policy,
        files: manifest?.files?.map((file) => file.path) ?? [],
        plan,
      }
    },
    async installStatus(instanceId) {
      const manifest = await services.install.getInstanceInstallManifest(instanceId)
      return {
        pending:
          !!manifest && ((manifest.files?.length ?? 0) > 0 || (manifest.oldFiles?.length ?? 0) > 0),
        files: manifest?.files?.map((file) => file.path) ?? [],
        oldFiles: manifest?.oldFiles?.map((file) => file.path) ?? [],
      }
    },
    async discardInstall(instanceId) {
      if (!services.install.discardInstanceInstallManifest) {
        throw Object.assign(new Error('Discarding install manifests is not available in this process'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      await services.install.discardInstanceInstallManifest(instanceId)
      return { discarded: true }
    },
    async applyInstall(instanceId, signal, side = 'client') {
      if (signal.aborted) throw cancelled()
      const pending = await services.install.getInstanceInstallManifest(instanceId)
      const files = pending?.files ?? []
      await services.install.applyInstanceInstallManifest(instanceId)
      if (side === 'client') return { applied: files.length, side }
      if (!services.mods) {
        throw Object.assign(new Error('Server mod copy is not available in this process'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      const copied: string[] = []
      const skipped: Array<{ path: string; reason: string; environment?: string }> = []
      const paths: string[] = []
      for (const file of files) {
        if (!file.path.startsWith('mods/') || file.path.split('/').includes('..')) {
          skipped.push({ path: file.path, reason: 'Refusing a manifest path outside mods/' })
          continue
        }
        let environment = 'unknown'
        const projectId = file.modrinth?.projectId
        if (projectId && services.environment) {
          environment = await services.environment.modrinthServerSide(projectId, signal)
        }
        if (environment === 'unsupported') {
          skipped.push({
            path: file.path,
            reason: 'Modrinth server_side is unsupported',
            environment,
          })
          continue
        }
        paths.push(join(instanceId, file.path))
        copied.push(file.path)
      }
      if (signal.aborted) throw cancelled()
      if (paths.length > 0) await services.mods.installToServer(instanceId, paths)
      return { applied: files.length, side, server: { copied, skipped } }
    },
    async importModpack(modpackPath, signal) {
      if (signal.aborted) throw cancelled()
      const imported = await services.modpack.importModpack(modpackPath)
      return { instanceId: asInstanceId(imported.instancePath) }
    },
    async installRuntime(instanceId, signal, side = 'client') {
      if (signal.aborted) throw cancelled()
      const state = await services.instances.getSharedInstancesState()
      const instance = state.all[instanceId]
      if (!instance) {
        throw Object.assign(new Error(`Instance not found: ${instanceId}`), {
          code: 'not_found',
          retryable: false,
        })
      }
      const installed =
        side === 'server'
          ? {
              version: await services.versions.install({
                type: 'server',
                runtime: instance.runtime ?? {},
                path: instanceId,
              }),
            }
          : await services.versions.installInstance({
              type: 'instance',
              instancePath: instanceId,
              runtime: instance.runtime ?? {},
              selectedVersion: instance.version,
            })
      if (installed.version && services.instances.editInstance) {
        await services.instances.editInstance({ instancePath: instanceId, version: installed.version })
      }
      return { version: installed.version, side }
    },
    async launch(instanceId, signal, options) {
      if (signal.aborted) throw cancelled()
      let pid: unknown
      try {
        pid = await services.commands.dispatch(
          'instance.launch',
          {
            instance: instanceId,
            modCount: 0,
            side: options?.side ?? 'client',
            ...(options?.user ? { user: options.user } : {}),
          },
          { mode: 'cli', signal },
        )
      } catch (error) {
        if (accountRequired(error)) {
          throw Object.assign(new Error('No account is selected'), {
            code: 'account_required',
            retryable: false,
            hint: 'Log in with the launcher user.login command. Offline accounts use authority x://dev, or the CLI alias offline, plus a username. Pass that account id as launch.user. This interface does not create accounts or return tokens.',
          })
        }
        if (error instanceof Error && error.name === 'UserNotFoundError') {
          const ref = (error as { ref?: string }).ref ?? options?.user ?? ''
          const offline = ref === 'offline'
          throw Object.assign(
            new Error(
              offline
                ? 'No account has id "offline". That word is the authority alias for x://dev, not an account id. Call accounts_list and pass the id (an offline account id is OFFLINE), or omit user to launch the account marked launchWillUse.'
                : `No account matches "${ref}". Call accounts_list and pass one of the returned ids as user, or omit user to launch the account marked launchWillUse.`,
            ),
            {
              code: 'not_found',
              retryable: false,
              hint: 'Call accounts_list. Pass accounts[].id as launch.user, or omit user.',
            },
          )
        }
        const message = error instanceof Error ? error.message : String(error)
        if (/changed while preparing launch/i.test(message)) {
          throw Object.assign(
            new Error(
              `${message} Wait for the earlier launch task to finish via task_status, then call processes_list. Launch again only when that list is empty.`,
            ),
            {
              code: 'conflict',
              retryable: true,
              hint: 'Poll the first launch taskId. If processes_list is empty, call launch once more. Do not start a second launch while the first is still preparing.',
            },
          )
        }
        throw error
      }
      if (typeof pid !== 'number') {
        throw Object.assign(new Error('Launch did not return a process id'), {
          code: 'launch_failed',
          retryable: false,
        })
      }
      startedAt.set(pid, Date.now())
      return { pid }
    },
    async listProcesses(instanceId) {
      const processes = await services.processes.getGameProcesses()
      const owned = processes.filter((process) => process.options.gameDirectory === instanceId)
      return Promise.all(
        owned.map(async (process) => {
          const logFile = join(
            instanceId,
            ...(process.side === 'server' ? ['server', 'logs', 'latest.log'] : ['logs', 'latest.log']),
          )
          const info = await stat(logFile).catch(() => undefined)
          const began = startedAt.get(process.pid)
          const logUpdated = !!info && info.size > 0 && began !== undefined && info.mtimeMs >= began - 1000
          return {
            pid: process.pid,
            side: process.side,
            ready: process.ready,
            phase: process.ready ? ('window-ready' as const) : ('running' as const),
            logUpdated,
          }
        }),
      )
    },
    async stopProcess(instanceId, pid, force) {
      const processes = await services.processes.getGameProcesses()
      const owned = processes.some(
        (process) => process.pid === pid && process.options.gameDirectory === instanceId,
      )
      if (!owned) throw new Error('Process is not running for this instance')
      await services.processes.kill(pid, force)
    },
    async readLog(instanceId, name, side = 'client') {
      const file = join(instanceId, ...(side === 'server' ? ['server', 'logs', name] : ['logs', name]))
      try {
        await access(file)
      } catch {
        return { exists: false, content: '' }
      }
      const content =
        side === 'server'
          ? await services.logs.getServerLogContent(instanceId, name)
          : await services.logs.getLogContent(instanceId, name)
      return { exists: true, content }
    },
    ...(services.mods?.getInstalledMods
      ? {
          async diagnoseMods(instanceId) {
            const state = await services.instances.getSharedInstancesState()
            const runtime = (state.all[instanceId]?.runtime ?? {}) as {
              minecraft?: string
              fabricLoader?: string
              forge?: string
              quiltLoader?: string
              neoForged?: string
            }
            const installed = await services.mods!.getInstalledMods!(instanceId)
            const allowedLoaders = [
              runtime.fabricLoader ? 'fabric' : '',
              runtime.forge ? 'forge' : '',
              runtime.quiltLoader ? 'quilt' : '',
              runtime.neoForged ? 'neoforge' : '',
            ].filter(Boolean)

            const provideRuntime: Record<string, string> = {}
            if (runtime.minecraft) provideRuntime.minecraft = runtime.minecraft
            if (runtime.forge) provideRuntime.forge = runtime.forge
            if (runtime.neoForged) provideRuntime.neoforge = runtime.neoForged
            if (runtime.fabricLoader) {
              provideRuntime.fabricloader = runtime.fabricLoader
              provideRuntime.fabricLoader = runtime.fabricLoader
            }
            if (runtime.quiltLoader) {
              provideRuntime.quilt_loader = runtime.quiltLoader
              provideRuntime.quiltLoader = runtime.quiltLoader
            }

            const targets: Array<ModLoaderCheckTarget & { resource: ModResourceLike }> = []
            const byModId: Record<string, Array<{ fileName: string }>> = {}

            for (const item of installed) {
              const resource = { metadata: item.metadata } as ModResourceLike
              const provides = getModProvides(resource)
              const primaryModId = Object.keys(provides)[0] ?? item.fileName
              const modLoaders = [
                resource.metadata.fabric ? 'fabric' : '',
                resource.metadata.forge ? 'forge' : '',
                resource.metadata.neoforge ? 'neoforge' : '',
                resource.metadata.quilt ? 'quilt' : '',
                resource.metadata.liteloader ? 'liteloader' : '',
              ].filter(Boolean)

              if (item.enabled) {
                Object.assign(provideRuntime, provides)
                if (primaryModId) {
                  byModId[primaryModId] ??= []
                  byModId[primaryModId].push({ fileName: item.fileName })
                }
              }

              targets.push({
                enabled: item.enabled,
                modLoaders,
                modId: primaryModId,
                fileName: item.fileName,
                resource,
              })
            }

            const compatibility: Record<string, CompatibleDetail[]> = {}
            for (const target of targets) {
              if (!target.enabled) continue
              const depsByLoader = getModDependencies(target.resource)
              const relevantDeps = allowedLoaders.length > 0
                ? allowedLoaders.flatMap((loader) => depsByLoader[loader] ?? [])
                : Object.values(depsByLoader).flat()
              if (relevantDeps.length > 0) {
                compatibility[target.modId] = getModsCompatiblity(relevantDeps, provideRuntime)
              }
            }

            const conflicted: Record<string, Array<{ fileName: string }>> = {}
            for (const [modId, files] of Object.entries(byModId)) {
              if (files.length > 1) {
                conflicted[modId] = files
              }
            }

            const loaderIncompatibilities = getModLoaderIncompatibilities(targets, allowedLoaders)
            const diagnosis = createAgentModDiagnosis(
              targets,
              compatibility,
              conflicted,
              false,
              loaderIncompatibilities,
            )
            return {
              status: diagnosis.status as 'compatible' | 'issues' | 'pending',
              checkedMods: diagnosis.checkedMods,
              incompatibilities: diagnosis.incompatibilities,
              loaderIncompatibilities: diagnosis.loaderIncompatibilities,
              duplicates: diagnosis.duplicates,
              guidance: getAgentModCompatibilityGuidance(diagnosis),
            }
          },
        }
      : {}),
    ...(services.java
      ? {
          async listJava() {
            const state = await services.java!.getJavaState()
            return (state.all ?? []).map((java) => ({
              path: java.path,
              version: java.version,
              majorVersion: java.majorVersion,
              valid: java.valid,
            }))
          },
        }
      : {}),
    ...(services.resourcePacks
      ? {
          async listResourcePacks(instanceId) {
            const state = await services.resourcePacks!.watch(instanceId)
            const gameOptions = await services.options?.getGameOptions(instanceId).catch(() => undefined)
            const activePacks = Array.isArray(gameOptions?.resourcePacks)
              ? new Set(gameOptions.resourcePacks)
              : undefined
            return (state.files ?? []).map((file) => {
              const name = file.name ?? file.fileName
              const enabled = activePacks
                ? activePacks.has(`file/${file.fileName}`) ||
                  activePacks.has(file.fileName) ||
                  activePacks.has(`file/${name}`)
                : undefined
              return {
                fileName: file.fileName,
                name,
                path: file.path,
                ...(enabled !== undefined ? { enabled } : {}),
              }
            })
          },
        }
      : {}),
    ...(services.shaderPacks
      ? {
          async listShaderPacks(instanceId) {
            const state = await services.shaderPacks!.watch(instanceId)
            let activeShader: string | undefined
            if (services.options) {
              const [optifine, iris, oculus] = await Promise.all([
                services.options.getShaderOptions(instanceId).catch(() => undefined),
                services.options.getIrisShaderOptions?.(instanceId).catch(() => undefined),
                services.options.getOculusShaderOptions?.(instanceId).catch(() => undefined),
              ])
              const candidate = (value?: string) => {
                const trimmed = value?.trim()
                if (!trimmed || trimmed === '(internal)' || trimmed === 'OFF') return undefined
                return trimmed
              }
              const irisActive = iris?.enableShaders !== 'false' ? candidate(iris?.shaderPack) : undefined
              const oculusActive = oculus?.enableShaders !== 'false' ? candidate(oculus?.shaderPack) : undefined
              const optifineActive = candidate(optifine?.shaderPack)
              activeShader = irisActive ?? oculusActive ?? optifineActive
            }
            return (state.files ?? []).map((file) => {
              const name = file.name ?? file.fileName
              const enabled = services.options
                ? Boolean(activeShader && (activeShader === file.fileName || activeShader === name))
                : undefined
              return {
                fileName: file.fileName,
                name,
                path: file.path,
                ...(enabled !== undefined ? { enabled } : {}),
              }
            })
          },
        }
      : {}),
    ...(services.saves
      ? {
          async listSaves(instanceId) {
            const saves = await services.saves!.getInstanceSaves(instanceId)
            return saves.map((save) => ({
              name: save.name,
              path: save.path,
              ...(save.mode !== undefined ? { mode: save.mode } : {}),
              ...(save.cheat !== undefined ? { cheat: save.cheat } : {}),
              ...(save.gameVersion !== undefined ? { gameVersion: save.gameVersion } : {}),
              ...(save.lastPlayed !== undefined ? { lastPlayed: save.lastPlayed } : {}),
            }))
          },
        }
      : {}),
    ...(services.theme
      ? {
          async getCustomCss() {
            const css = await services.theme!.getCustomCss()
            const theme = await services.theme!.getCurrentTheme?.()
            const enabled = Boolean(theme?.settings?.customCssEnabled)
            return { css, enabled }
          },
          async setCustomCss(input) {
            if (typeof input.css === 'string') {
              await services.theme!.setCustomCss(input.css)
            }
            if (typeof input.enabled === 'boolean' && services.theme!.getCurrentTheme && services.theme!.setCurrentTheme) {
              const current = (await services.theme!.getCurrentTheme()) ?? {}
              const settings = { ...current.settings, customCssEnabled: input.enabled }
              await services.theme!.setCurrentTheme({ ...current, settings })
            }
            const css = await services.theme!.getCustomCss()
            const theme = await services.theme!.getCurrentTheme?.()
            const enabled =
              typeof input.enabled === 'boolean'
                ? input.enabled
                : Boolean(theme?.settings?.customCssEnabled)
            return { css, enabled }
          },
        }
      : {}),
    async toggleResource(input) {
      const { instanceId, kind, name, action } = input
      if (kind === 'mod') {
        if (!services.mods?.watch) {
          throw Object.assign(new Error('Mod management is not available in this process'), {
            code: 'unavailable',
            retryable: false,
          })
        }
        const state = await services.mods.watch(instanceId)
        const target = matchResourceEntry(state.files ?? [], name)
        if (!target) {
          throw Object.assign(new Error(`Mod not found: ${name}`), {
            code: 'not_found',
            retryable: false,
          })
        }
        if (action === 'enable') {
          if (!services.mods.enable) {
            throw Object.assign(new Error('Mod enable is not available in this process'), {
              code: 'unavailable',
              retryable: false,
            })
          }
          await services.mods.enable({ path: instanceId, files: [target.path] })
          return { ok: true, kind, action, fileName: target.fileName, path: target.path }
        }
        if (action === 'disable') {
          if (!services.mods.disable) {
            throw Object.assign(new Error('Mod disable is not available in this process'), {
              code: 'unavailable',
              retryable: false,
            })
          }
          await services.mods.disable({ path: instanceId, files: [target.path] })
          return { ok: true, kind, action, fileName: target.fileName, path: target.path }
        }
        const relPath = `mods/${target.fileName}`
        await services.install.stageInstanceFiles({
          path: instanceId,
          oldFiles: [
            {
              path: relPath,
              hashes: target.hash ? { sha1: target.hash } : {},
              size: target.size ?? 0,
            },
          ],
          files: [],
        })
        return { ok: true, kind, action, fileName: target.fileName, path: relPath, stagedRemoval: true }
      }

      if (kind === 'resourcepack') {
        if (!services.resourcePacks) {
          throw Object.assign(new Error('Resource pack management is not available in this process'), {
            code: 'unavailable',
            retryable: false,
          })
        }
        const state = await services.resourcePacks.watch(instanceId)
        const target = matchResourceEntry(state.files ?? [], name)
        if (!target) {
          throw Object.assign(new Error(`Resource pack not found: ${name}`), {
            code: 'not_found',
            retryable: false,
          })
        }
        const entryId = `file/${target.fileName}`
        if (action === 'enable' || action === 'disable') {
          if (!services.options?.editGameSetting) {
            throw Object.assign(new Error('Game options editing is not available in this process'), {
              code: 'unavailable',
              retryable: false,
            })
          }
          const gameOptions = await services.options.getGameOptions(instanceId).catch(() => ({ resourcePacks: [] as string[] }))
          const current = Array.isArray(gameOptions.resourcePacks) ? [...gameOptions.resourcePacks] : []
          const filtered = current.filter(
            (item) => item !== entryId && item !== target.fileName && item !== `file/${target.name ?? target.fileName}`,
          )
          const next = action === 'enable' ? [...filtered, entryId] : filtered
          await services.options.editGameSetting({ instancePath: instanceId, resourcePacks: next })
          return { ok: true, kind, action, fileName: target.fileName, path: target.path }
        }
        const relPath = `resourcepacks/${target.fileName}`
        await services.install.stageInstanceFiles({
          path: instanceId,
          oldFiles: [
            {
              path: relPath,
              hashes: target.hash ? { sha1: target.hash } : {},
              size: target.size ?? 0,
            },
          ],
          files: [],
        })
        if (services.options?.editGameSetting) {
          const gameOptions = await services.options.getGameOptions(instanceId).catch(() => ({ resourcePacks: [] as string[] }))
          const current = Array.isArray(gameOptions.resourcePacks) ? gameOptions.resourcePacks : []
          const next = current.filter(
            (item) => item !== entryId && item !== target.fileName && item !== `file/${target.name ?? target.fileName}`,
          )
          if (next.length !== current.length) {
            await services.options.editGameSetting({ instancePath: instanceId, resourcePacks: next })
          }
        }
        return { ok: true, kind, action, fileName: target.fileName, path: relPath, stagedRemoval: true }
      }

      // shaderpack
      if (!services.shaderPacks) {
        throw Object.assign(new Error('Shader pack management is not available in this process'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      const state = await services.shaderPacks.watch(instanceId)
      const target = matchResourceEntry(state.files ?? [], name)
      if (!target && action !== 'disable') {
        throw Object.assign(new Error(`Shader pack not found: ${name}`), {
          code: 'not_found',
          retryable: false,
        })
      }
      if (action === 'remove') {
        const relPath = `shaderpacks/${target!.fileName}`
        await services.install.stageInstanceFiles({
          path: instanceId,
          oldFiles: [
            {
              path: relPath,
              hashes: target!.hash ? { sha1: target!.hash } : {},
              size: target!.size ?? 0,
            },
          ],
          files: [],
        })
        return { ok: true, kind, action, fileName: target!.fileName, path: relPath, stagedRemoval: true }
      }
      if (!services.options) {
        throw Object.assign(new Error('Shader options editing is not available in this process'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      const installedMods = (await services.mods?.getInstalledMods?.(instanceId).catch(() => [])) ?? []
      const hasIrisMod = installedMods.some((m) => m.enabled && /iris/i.test(m.fileName))
      const hasOculusMod = installedMods.some((m) => m.enabled && /oculus/i.test(m.fileName))
      const [irisOpts, oculusOpts] = await Promise.all([
        services.options.getIrisShaderOptions?.(instanceId).catch(() => ({})) ?? {},
        services.options.getOculusShaderOptions?.(instanceId).catch(() => ({})) ?? {},
      ])
      const shaderPackValue = action === 'enable' ? target!.fileName : ''
      if ((hasIrisMod || Object.keys(irisOpts ?? {}).length > 0) && services.options.editIrisShaderOptions) {
        await services.options.editIrisShaderOptions({ instancePath: instanceId, shaderPack: shaderPackValue })
      } else if ((hasOculusMod || Object.keys(oculusOpts ?? {}).length > 0) && services.options.editOculusShaderOptions) {
        await services.options.editOculusShaderOptions({ instancePath: instanceId, shaderPack: shaderPackValue })
      } else if (services.options.editShaderOptions) {
        await services.options.editShaderOptions({ instancePath: instanceId, shaderPack: shaderPackValue })
      } else {
        throw Object.assign(new Error('Shader options editing is not available in this process'), {
          code: 'unavailable',
          retryable: false,
        })
      }
      return {
        ok: true,
        kind,
        action,
        ...(target ? { fileName: target.fileName, path: target.path } : {}),
      }
    },
    async getSystemInfo() {
      if (services.system) {
        return services.system.getSystemInfo()
      }
      return fallbackSystemInfo()
    },
    ...(services.instances.duplicateInstance
      ? {
          async duplicateInstance(id: ReturnType<typeof asInstanceId>) {
            const duplicated = await services.instances.duplicateInstance!(id)
            return { instanceId: asInstanceId(duplicated), from: id }
          },
        }
      : {}),
    ...(services.versionMetadata
      ? {
          async getVersionMetadata(input: {
            kind: 'minecraft' | 'fabric' | 'forge' | 'quilt' | 'neoforge'
            instanceId?: ReturnType<typeof asInstanceId>
            minecraft?: string
            type?: 'release' | 'snapshot' | 'old_beta' | 'old_alpha'
            includeSnapshots?: boolean
            refresh?: boolean
            limit?: number
          }) {
            const limit = Math.min(Math.max(input.limit ?? 20, 1), 200)
            const vm = services.versionMetadata!
            const force = input.refresh === true ? true : undefined
            let minecraft = input.minecraft
            if (!minecraft && input.instanceId) {
              const ctx = await marketContext(services, input.instanceId)
              if (ctx.minecraft) minecraft = ctx.minecraft
            }
            if (input.kind === 'minecraft') {
              const data = await vm.getMinecraftVersions(force)
              const filtered = input.type
                ? data.versions.filter((v) => v.type === input.type)
                : input.includeSnapshots
                  ? data.versions
                  : data.versions.filter((v) => v.type === 'release')
              return {
                kind: 'minecraft' as const,
                latest: input.type === 'snapshot' || (!input.type && input.includeSnapshots)
                  ? data.latest.snapshot
                  : data.latest.release,
                versions: filtered.slice(0, limit).map((v) => ({
                  id: v.id,
                  type: v.type,
                  releaseTime: v.releaseTime,
                })),
              }
            }
            if (input.kind === 'fabric') {
              const data = await vm.getFabricVersions(force)
              const versions = data.loaderVersions.slice(0, limit).map((v) => ({
                id: v.version,
                stable: v.stable,
              }))
              return {
                kind: 'fabric' as const,
                latest: data.loaderVersions.find((v) => v.stable)?.version ?? data.loaderVersions[0]?.version,
                versions,
              }
            }
            if (input.kind === 'quilt') {
              const data = await vm.getQuiltVersions(force)
              const versions = data.loaderVersions.slice(0, limit).map((v) => ({
                id: v.version,
                stable: v.stable,
              }))
              return {
                kind: 'quilt' as const,
                latest: data.loaderVersions.find((v) => v.stable)?.version ?? data.loaderVersions[0]?.version,
                versions,
              }
            }
            if (input.kind === 'forge') {
              if (!minecraft) {
                throw Object.assign(new Error('minecraft version is required when kind is "forge".'), {
                  code: 'validation',
                  retryable: true,
                })
              }
              const list = await vm.getForgeVersions(minecraft, force)
              const latest =
                list.find((v) => v.type === 'recommended')?.version ??
                list.find((v) => v.type === 'latest')?.version ??
                list[0]?.version
              return {
                kind: 'forge' as const,
                latest,
                versions: list.slice(0, limit).map((v) => ({
                  id: v.version,
                  type: v.type,
                  releaseTime: v.date,
                })),
              }
            }
            // neoforge
            if (!minecraft) {
              throw Object.assign(new Error('minecraft version is required when kind is "neoforge".'), {
                code: 'validation',
                retryable: true,
              })
            }
            const list = await vm.getNeoForgedVersions(minecraft, force)
            // NeoForge catalog is oldest-first, so newest is at the end
            const reversed = [...list].reverse()
            return {
              kind: 'neoforge' as const,
              latest: reversed[0],
              versions: reversed.slice(0, limit).map((id) => ({ id })),
            }
          },
        }
      : {}),
    ...(services.localVersions
      ? {
          async listLocalVersions() {
            const state = await services.localVersions!.getLocalVersions()
            return (state.local ?? []).map((v) => ({
              id: v.id,
              minecraft: v.minecraft,
              ...(v.forge ? { forge: v.forge } : {}),
              ...(v.fabric ? { fabric: v.fabric } : {}),
              ...(v.quilt ? { quilt: v.quilt } : {}),
              ...(v.neoForged ? { neoForged: v.neoForged } : {}),
            }))
          },
        }
      : {}),
    ...(services.logs.listLaunches
      ? {
          async listLaunches(instanceId: ReturnType<typeof asInstanceId>) {
            const records = await services.logs.listLaunches!(instanceId)
            return records.map((r) => ({
              launchId: r.launchId,
              side: r.side,
              version: r.version,
              state: r.state,
              ...(typeof r.exitCode === 'number' ? { exitCode: r.exitCode } : {}),
              startedAt: r.startedAt,
              ...(typeof r.endedAt === 'number' ? { endedAt: r.endedAt } : {}),
              evidenceFiles: r.evidenceFiles ?? [],
            }))
          },
        }
      : {}),
    ...(services.logs.getLaunchEvidence
      ? {
          async readLaunchEvidence(input: {
            instanceId: ReturnType<typeof asInstanceId>
            launchId: string
            evidence: 'game.log' | 'debug.log' | 'crash-report.txt' | 'launcher-output.log'
            tailLines?: number
          }) {
            let launchId = input.launchId
            if (launchId === 'latest') {
              if (!services.logs.listLaunches) {
                throw Object.assign(new Error('Launch history listing is not available to resolve "latest"'), {
                  code: 'unavailable',
                  retryable: false,
                })
              }
              const launches = await services.logs.listLaunches(input.instanceId)
              if (!launches.length) {
                throw Object.assign(new Error('No launch history found for this instance'), {
                  code: 'not_found',
                  retryable: false,
                })
              }
              launchId = launches[0].launchId
            }
            const content = await services.logs.getLaunchEvidence!(input.instanceId, launchId, input.evidence)
            if (content === undefined) {
              throw Object.assign(
                new Error(`Evidence "${input.evidence}" not found for launch "${launchId}"`),
                { code: 'not_found', retryable: false },
              )
            }
            const limit = Math.min(Math.max(input.tailLines ?? 200, 1), 2000)
            const allLines = content.split(/\r?\n/)
            const truncated = allLines.length > limit
            const lines = truncated ? allLines.slice(-limit) : allLines
            return {
              launchId,
              evidence: input.evidence,
              lines,
              truncated,
              returned: lines.length,
            }
          },
        }
      : {}),
    ...(services.saves?.importSave
      ? {
          async importWorld(input: {
            instanceId: ReturnType<typeof asInstanceId>
            path: string
            name?: string
          }) {
            const path = await services.saves!.importSave!({
              instancePath: input.instanceId,
              path: input.path,
              ...(input.name ? { saveName: input.name } : {}),
            })
            return { path }
          },
        }
      : {}),
    ...(services.saves?.exportSave
      ? {
          async exportWorld(input: {
            instanceId: ReturnType<typeof asInstanceId>
            world: string
            destination: string
            zip?: boolean
          }) {
            const zip = input.zip ?? true
            await services.saves!.exportSave!({
              instancePath: input.instanceId,
              saveName: input.world,
              destination: input.destination,
              zip,
            })
            return { destination: input.destination, zip }
          },
        }
      : {}),
    ...(services.saves?.cloneSave
      ? {
          async cloneWorld(input: {
            instanceId: ReturnType<typeof asInstanceId>
            world: string
            name?: string
            destinationInstanceId?: ReturnType<typeof asInstanceId>
          }) {
            const destinationInstanceId = input.destinationInstanceId ?? input.instanceId
            const resolvedName =
              input.name ?? (destinationInstanceId === input.instanceId ? `${input.world} (copy)` : undefined)
            await services.saves!.cloneSave!({
              srcInstancePath: input.instanceId,
              destInstancePath: destinationInstanceId,
              saveName: input.world,
              newSaveName: resolvedName,
            })
            return {
              world: input.world,
              ...(resolvedName ? { name: resolvedName } : {}),
              destinationInstanceId,
            }
          },
        }
      : {}),
  }
}
