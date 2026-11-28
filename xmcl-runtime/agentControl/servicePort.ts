import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { asInstanceId } from '@xmcl/runtime-api'
import { curseforgeUnavailablePlan, type DependencyPlan } from './dependencies'
import type { LauncherPort } from './port'

export interface XmclControlServices {
  instances: {
    getSharedInstancesState(): Promise<{
      instances: Array<{ path: string; name: string; runtime?: object; version?: string }>
      all: Record<string, { runtime?: object; version?: string }>
    }>
    createInstance(options: { name: string; runtime?: { minecraft?: string } }): Promise<string>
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
  }
  environment?: {
    modrinthServerSide(projectId: string, signal?: AbortSignal): Promise<string>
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

/**
 * Adapt existing launcher services onto the agent-control port.
 * Launch goes through the allowlisted `instance.launch` command so account
 * tokens stay inside that command and are not part of this port's result.
 */
export function createServiceLauncherPort(services: XmclControlServices): LauncherPort {
  return {
    async listInstances() {
      const state = await services.instances.getSharedInstancesState()
      return state.instances.map((instance) => ({
        id: asInstanceId(instance.path),
        name: instance.name,
      }))
    },
    instanceRoot(id) {
      return id
    },
    async createInstance(input) {
      const runtime = input.minecraft
        ? { minecraft: input.minecraft, ...(input.fabricLoader ? { fabricLoader: input.fabricLoader } : {}) }
        : undefined
      const path = await services.instances.createInstance({
        name: input.name,
        runtime,
      })
      return { id: asInstanceId(path), name: input.name }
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
      if (side === 'server') {
        const version = await services.versions.install({
          type: 'server',
          runtime: instance.runtime ?? {},
          path: instanceId,
        })
        return { version, side }
      }
      const installed = await services.versions.installInstance({
        type: 'instance',
        instancePath: instanceId,
        runtime: instance.runtime ?? {},
        selectedVersion: instance.version,
      })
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
        throw error
      }
      if (typeof pid !== 'number') {
        throw Object.assign(new Error('Launch did not return a process id'), {
          code: 'launch_failed',
          retryable: false,
        })
      }
      return { pid }
    },
    async listProcesses(instanceId) {
      const processes = await services.processes.getGameProcesses()
      return processes
        .filter((process) => process.options.gameDirectory === instanceId)
        .map((process) => ({ pid: process.pid, side: process.side, ready: process.ready }))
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
  }
}
