import { LaunchServiceKey } from '@xmcl/runtime-api'
import type { LaunchService } from '@xmcl/runtime-api'
import { InjectionKey, onScopeDispose, shallowRef } from 'vue'
import { RendererCommandHost, useRendererCommandHost } from './commandHost'
import { useService } from './service'

export const kInstanceLaunchCoordinator: InjectionKey<ReturnType<typeof useInstanceLaunchCoordinator>> = Symbol('InstanceLaunchCoordinator')

export function useInstanceLaunchCoordinator(
  commandHost: RendererCommandHost = useRendererCommandHost(),
  launchService: LaunchService = useService(LaunchServiceKey),
) {
  const operations = new Map<string, { promise: Promise<unknown>; target: string; controller: AbortController; custom: boolean }>()
  const processInstances = new Map<number, string>()
  const exitedBeforeInitialization = new Set<number>()
  let initialized = false
  const launchingInstances = shallowRef<Record<string, boolean>>({})
  const runningInstances = shallowRef<Record<string, number>>({})

  function isLaunching(instancePath: string) {
    return launchingInstances.value[instancePath] === true
  }

  function isRunning(instancePath: string) {
    return (runningInstances.value[instancePath] ?? 0) > 0
  }

  function markRunning(instancePath: string, pid: number) {
    if (processInstances.has(pid)) return
    processInstances.set(pid, instancePath)
    runningInstances.value = {
      ...runningInstances.value,
      [instancePath]: (runningInstances.value[instancePath] ?? 0) + 1,
    }
  }

  function markStopped(pid: number) {
    const instancePath = processInstances.get(pid)
    if (!instancePath) return
    processInstances.delete(pid)
    const count = (runningInstances.value[instancePath] ?? 1) - 1
    const next = { ...runningInstances.value }
    if (count > 0) {
      next[instancePath] = count
    } else {
      delete next[instancePath]
    }
    runningInstances.value = next
  }

  const onMinecraftStart = ({ pid, gameDirectory }: { pid: number; gameDirectory: string }) => {
    exitedBeforeInitialization.delete(pid)
    markRunning(gameDirectory, pid)
  }
  const onMinecraftExit = ({ pid }: { pid: number }) => {
    if (!initialized && !processInstances.has(pid)) exitedBeforeInitialization.add(pid)
    markStopped(pid)
  }
  launchService.on('minecraft-start', onMinecraftStart)
  launchService.on('minecraft-exit', onMinecraftExit)
  void launchService.getGameProcesses().then((processes) => {
    for (const process of processes) {
      if (exitedBeforeInitialization.has(process.pid)) continue
      markRunning(process.options.gameDirectory, process.pid)
    }
  }).catch(console.error).finally(() => {
    initialized = true
    exitedBeforeInitialization.clear()
  })

  onScopeDispose(() => {
    for (const op of operations.values()) op.controller.abort()
    launchService.removeListener('minecraft-start', onMinecraftStart)
    launchService.removeListener('minecraft-exit', onMinecraftExit)
  })

  function launch(instancePath: string, runner?: (signal: AbortSignal) => Promise<unknown>, server?: { host: string; port?: number }) {
    const target = server ? JSON.stringify([server.host, server.port]) : 'client'
    const existed = operations.get(instancePath)
    // An in-flight direct launch cannot satisfy a request to join a different world/server.
    if (existed) return existed.target === target ? existed.promise : Promise.resolve(undefined)

    const controller = new AbortController()
    launchingInstances.value = { ...launchingInstances.value, [instancePath]: true }
    const operation = (runner ? runner(controller.signal) : commandHost.dispatch('instance.launch', {
      instance: instancePath, ...(server ? { server } : {}),
    }, controller.signal))
      .then((pid) => {
        if (typeof pid === 'number') markRunning(instancePath, pid)
        return pid
      })
      .finally(() => {
        if (operations.get(instancePath)?.promise === operation) {
          operations.delete(instancePath)
          const next = { ...launchingInstances.value }
          delete next[instancePath]
          launchingInstances.value = next
        }
      })
    operations.set(instancePath, { promise: operation, target, controller, custom: !!runner })
    return operation
  }

  /** False for custom (home button) runners, which also have their own abort controller. */
  function cancelCommandLaunch(instancePath: string) {
    const operation = operations.get(instancePath)
    if (!operation) return false
    operation.controller.abort()
    return !operation.custom
  }

  return {
    cancelCommandLaunch,
    isLaunching,
    isRunning,
    launch,
    launchingInstances,
    runningInstances,
  }
}