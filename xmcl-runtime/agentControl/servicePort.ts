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
import { asInstanceId } from '@xmcl/runtime-api'
import type { ProjectVersion, SearchResult } from '@xmcl/modrinth'
import { curseforgeUnavailablePlan, type DependencyPlan } from './dependencies'
import { resolveLoaderSentinels, type LoaderCatalog } from './loaderResolve'
import type { InstanceSummary, LauncherPort, ModrinthVersionChoice } from './port'

export interface XmclControlServices {
  instances: {
    getSharedInstancesState(): Promise<{
      instances: Array<{ path: string; name: string; runtime?: object; version?: string }>
      all: Record<string, { runtime?: object; version?: string }>
    }>
    createInstance(options: { name: string; runtime?: Record<string, string> }): Promise<string>
    deleteInstance?(path: string, deleteData?: boolean): Promise<void>
    editInstance?(options: { instancePath: string; version: string }): Promise<void>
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
      options: { query?: string; limit?: number; facets?: string },
      signal?: AbortSignal,
    ): Promise<SearchResult>
    getProjectVersions(
      projectId: string,
      query?: { loaders?: string[]; gameVersions?: string[] },
      signal?: AbortSignal,
    ): Promise<ProjectVersion[]>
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
      }>
    }>
  }
  shaderPacks?: {
    watch(instancePath: string): Promise<{
      files: Array<{
        fileName: string
        name?: string
        path: string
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
  return {
    versionId: version.id,
    versionNumber: version.version_number,
    gameVersions: version.game_versions,
    loaders: version.loaders,
    ref: `modrinth:${version.project_id}@${version.id}`,
  }
}

async function marketContext(services: XmclControlServices, instanceId?: string) {
  if (!instanceId) return { minecraft: '', loaders: [] as string[] }
  const state = await services.instances.getSharedInstancesState()
  return instanceContext(runtimeFields(state.all[instanceId]))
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
      const context = await marketContext(services, input.instanceId)
      const facets = [['project_type:mod']]
      if (context.minecraft) facets.push([`versions:${context.minecraft}`])
      for (const loader of context.loaders) facets.push([`categories:${loader}`])
      let result: SearchResult
      try {
        result = await services.catalog.searchProjects(
          {
            query: input.query,
            limit: input.limit ?? 5,
            facets: JSON.stringify(facets),
          },
          input.signal,
        )
      } catch (error) {
        catalogFailure(error)
      }
      const hits = []
      for (const hit of result.hits) {
        let best: ModrinthVersionChoice | null = null
        try {
          const versions = await services.catalog.getProjectVersions(
            hit.project_id,
            {
              loaders: context.loaders.length > 0 ? context.loaders : undefined,
              gameVersions: context.minecraft ? [context.minecraft] : undefined,
            },
            input.signal,
          )
          const first = versions[0]
          if (first) best = versionChoice(first)
        } catch (error) {
          catalogFailure(error)
        }
        hits.push({
          projectId: hit.project_id,
          slug: hit.slug,
          title: hit.title,
          description: hit.description.slice(0, 240),
          projectType: hit.project_type,
          best,
        })
      }
      return { query: input.query, context, total: result.total_hits, hits }
    },
    async listModrinthVersions(input) {
      if (!services.catalog) catalogFailure(new Error('Modrinth catalog is not configured in this process'))
      const context = await marketContext(services, input.instanceId)
      let versions: ProjectVersion[]
      try {
        versions = await services.catalog.getProjectVersions(
          input.project,
          {
            loaders: input.instanceId && context.loaders.length > 0 ? context.loaders : undefined,
            gameVersions: input.instanceId && context.minecraft ? [context.minecraft] : undefined,
          },
          input.signal,
        )
      } catch (error) {
        catalogFailure(error)
      }
      return {
        project: input.project,
        context,
        versions: versions.slice(0, input.limit ?? 5).map(versionChoice),
      }
    },
    async planMarket(input) {
      if (!services.dependencies) return uninspectedPlan(input.ref)
      return services.dependencies.plan(input)
    },
    async stageMarket(input) {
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
            return (state.files ?? []).map((file) => ({
              fileName: file.fileName,
              name: file.name ?? file.fileName,
              path: file.path,
            }))
          },
        }
      : {}),
    ...(services.shaderPacks
      ? {
          async listShaderPacks(instanceId) {
            const state = await services.shaderPacks!.watch(instanceId)
            return (state.files ?? []).map((file) => ({
              fileName: file.fileName,
              name: file.name ?? file.fileName,
              path: file.path,
            }))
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
              const settings = { ...(current.settings ?? {}), customCssEnabled: input.enabled }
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
  }
}
