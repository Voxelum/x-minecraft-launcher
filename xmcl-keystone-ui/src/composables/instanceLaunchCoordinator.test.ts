vi.mock('./commandHost', () => ({ useRendererCommandHost: vi.fn() }))
import type { LaunchService } from '@xmcl/runtime-api'
import { effectScope } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import type { RendererCommandHost } from './commandHost'
import { useInstanceLaunchCoordinator } from './instanceLaunchCoordinator'

function createHarness(initialProcesses: Promise<any[]> = Promise.resolve([])) {
  const listeners = new Map<string, Set<(event: any) => void>>()
  const launchService = {
    getGameProcesses: vi.fn().mockReturnValue(initialProcesses),
    on: vi.fn((event: string, listener: (event: any) => void) => {
      const eventListeners = listeners.get(event) ?? new Set()
      eventListeners.add(listener)
      listeners.set(event, eventListeners)
    }),
    removeListener: vi.fn((event: string, listener: (event: any) => void) => {
      listeners.get(event)?.delete(listener)
    }),
  } as unknown as LaunchService
  const commandHost = {
    dispatch: vi.fn(),
  } as unknown as RendererCommandHost
  const scope = effectScope()
  const coordinator = scope.run(() => useInstanceLaunchCoordinator(commandHost, launchService))!
  const emit = (event: string, payload: any) => {
    for (const listener of listeners.get(event) ?? []) listener(payload)
  }

  return { coordinator, commandHost, emit, scope }
}

describe('instance launch coordinator', () => {
  it('deduplicates launch operations by instance path', async () => {
    const { coordinator, scope } = createHarness()
    let finish!: () => void
    const runner = vi.fn(() => new Promise<void>((resolve) => { finish = resolve }))

    const first = coordinator.launch('instance-a', runner)
    const second = coordinator.launch('instance-a', runner)

    expect(second).toBe(first)
    expect(runner).toHaveBeenCalledOnce()
    expect(coordinator.isLaunching('instance-a')).toBe(true)

    finish()
    await first

    expect(coordinator.isLaunching('instance-a')).toBe(false)
    scope.stop()
  })

  it('does not hand a different target the pending PID, and cancels the actual command signal', async () => {
    const { coordinator, commandHost, scope } = createHarness()
    const dispatch = vi.mocked(commandHost.dispatch)
    let finish!: (pid: number | undefined) => void
    dispatch.mockImplementation(() => new Promise(resolve => { finish = resolve }) as any)
    const server = { host: '127.0.0.1', port: 1234 }
    const pending = coordinator.launch('path', undefined, server)
    expect(coordinator.launch('path', undefined, server)).toBe(pending)
    await expect(coordinator.launch('path')).resolves.toBeUndefined()
    await expect(coordinator.launch('path', undefined, { ...server, port: 2345 })).resolves.toBeUndefined()
    expect(dispatch).toHaveBeenCalledExactlyOnceWith('instance.launch', { instance: 'path', server }, expect.any(AbortSignal))
    expect(coordinator.cancelCommandLaunch('path')).toBe(true)
    expect(dispatch.mock.calls[0][2]?.aborted).toBe(true)
    finish(undefined)
    await pending
    expect(coordinator.isLaunching('path')).toBe(false)
    scope.stop()
  })

  it('tracks running processes by instance path', () => {
    const { coordinator, emit, scope } = createHarness()

    emit('minecraft-start', { pid: 1, gameDirectory: 'instance-a' })
    emit('minecraft-start', { pid: 2, gameDirectory: 'instance-a' })
    expect(coordinator.isRunning('instance-a')).toBe(true)

    emit('minecraft-exit', { pid: 1 })
    expect(coordinator.isRunning('instance-a')).toBe(true)

    emit('minecraft-exit', { pid: 2 })
    expect(coordinator.isRunning('instance-a')).toBe(false)
    scope.stop()
  })

  it('marks the instance running as soon as the launch command returns a pid', async () => {
    const { coordinator, scope } = createHarness()

    await coordinator.launch('instance-a', async () => 42)

    expect(coordinator.isLaunching('instance-a')).toBe(false)
    expect(coordinator.isRunning('instance-a')).toBe(true)
    scope.stop()
  })

  it('does not restore a process that exits before the initial snapshot resolves', async () => {
    let resolveProcesses!: (processes: any[]) => void
    const initialProcesses = new Promise<any[]>((resolve) => { resolveProcesses = resolve })
    const { coordinator, emit, scope } = createHarness(initialProcesses)

    emit('minecraft-exit', { pid: 42 })
    resolveProcesses([{ pid: 42, options: { gameDirectory: 'instance-a' } }])
    await initialProcesses
    await Promise.resolve()

    expect(coordinator.isRunning('instance-a')).toBe(false)
    scope.stop()
  })
})