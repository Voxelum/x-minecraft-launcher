import { EventEmitter } from 'events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AUTHORITY_MICROSOFT } from '@xmcl/runtime-api'
import { ObjectFactory } from '~/app/objectRegistry'
import { kClientToken, kIsNewClient } from '~/infra/client_token'
import { kFlights } from '~/infra/flights'
import { kSettings } from '~/settings/settings'
import * as telemetryContext from '~/infra/telemetry_context'

vi.mock('@azure/monitor-opentelemetry-exporter', () => ({
  AzureMonitorLogExporter: vi.fn().mockImplementation(function () { return { export: vi.fn(), shutdown: vi.fn() } }),
  AzureMonitorTraceExporter: vi.fn().mockImplementation(function () { return { export: vi.fn(), shutdown: vi.fn() } }),
}))

vi.mock('../telemetry_resource', () => ({
  setupResourceTelemetryClient: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('~/instance', () => ({ InstanceService: Symbol('InstanceService') }))
vi.mock('~/java', () => ({ JavaService: Symbol('JavaService') }))
vi.mock('~/launch', () => ({ LaunchService: Symbol('LaunchService') }))
vi.mock('~/user', () => ({ UserService: Symbol('UserService') }))
vi.mock('~/xmclAccount', () => ({ XmclAccountService: Symbol('XmclAccountService') }))
vi.mock('~/service', () => ({ ServiceStateManager: Symbol('ServiceStateManager') }))
vi.mock('~/resource', () => ({
  kResourceDatabaseTelemetry: Symbol('kResourceDatabaseTelemetry'),
  kResourceManager: Symbol('kResourceManager'),
}))
const mockTakeCompletedMigration = vi.fn<() => any>(() => undefined)
vi.mock('~/app/migrate', () => ({ takeCompletedMigrationTelemetry: () => mockTakeCompletedMigration() }))
vi.mock('../errors/ErrorDiagnose', () => ({
  ErrorDiagnose: vi.fn().mockImplementation(function () { return { processError: () => false } }),
}))

describe('pluginTelemetry startup ordering and consent enforcement', () => {
  afterEach(() => {
    telemetryContext.setRuntimeTelemetryEnabled(false)
    vi.restoreAllMocks()
  })

  it('buffers app-booted before identity/settings resolve, emits app-start before app-ready, and respects bulk settings.config opt-out', async () => {
    const trackEventSpy = vi.spyOn(telemetryContext.runtimeTelemetry, 'trackEvent')

    const registry = new ObjectFactory()
    registry.register(kFlights, {})

    const ipcHandlers = new Map<string, (...args: any[]) => any>()
    const app = Object.assign(new EventEmitter(), {
      env: 'test',
      version: '1.0.0',
      build: 1,
      platform: { os: 'osx', arch: 'arm64', osRelease: '14.0' },
      registry,
      logEmitter: new EventEmitter(),
      controller: {
        handle: vi.fn((channel: string, fn: (...args: any[]) => any) => {
          ipcHandlers.set(channel, fn)
        }),
      },
      getLogger: () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() }),
      waitEngineReady: () => new Promise(() => {}),
      registryDisposer: vi.fn(),
    })

    const { pluginTelemetry } = await import('./telemetry')
    const pluginPromise = pluginTelemetry(app as any, {} as any)

    // app-booted fires BEFORE kClientToken / kIsNewClient / kSettings even resolve!
    app.emit('app-booted', {} as any)
    expect(trackEventSpy).not.toHaveBeenCalled()

    registry.register(kClientToken, 'client-device-1')
    registry.register(kIsNewClient, true)
    await pluginPromise

    const subs = new Map<string, Array<(...args: any[]) => void>>()
    const settings = {
      disableTelemetry: false,
      apiSetsPreference: '',
      subscribe: vi.fn((event: string, fn: (...args: any[]) => void) => {
        const list = subs.get(event) ?? []
        list.push(fn)
        subs.set(event, list)
      }),
    }
    registry.register(kSettings, settings as any)

    await vi.waitFor(() => {
      expect(telemetryContext.isRuntimeTelemetryEnabled()).toBe(true)
      expect(trackEventSpy).toHaveBeenCalledWith(expect.objectContaining({ name: 'app-start' }))
      expect(trackEventSpy).toHaveBeenCalledWith(expect.objectContaining({ name: 'app-ready' }))
    })

    // Verify app-start was emitted BEFORE app-ready
    const eventNames = trackEventSpy.mock.calls.map((c) => c[0].name)
    expect(eventNames.indexOf('app-start')).toBeLessThan(eventNames.indexOf('app-ready'))

    // Repeated app-booted must not emit duplicate app-ready
    trackEventSpy.mockClear()
    app.emit('app-booted', {} as any)
    expect(trackEventSpy).not.toHaveBeenCalledWith(expect.objectContaining({ name: 'app-ready' }))

    // Setup-phase microsoft-auth-telemetry and UserService.login (x://microsoft) work before InstanceService exists
    app.emit('microsoft-auth-telemetry', {
      name: 'microsoft-auth-xbox-failed',
      properties: { authAttemptId: 'attempt-1', reason: 'NO_XBOX_PROFILE', xErrKnown: true },
    })
    expect(trackEventSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'microsoft-auth-xbox-failed',
        operationId: 'attempt-1',
      }),
    )

    app.emit('service-call-end', 'UserService', 'login', 120, false, 'auth', {
      payload: [{ authority: AUTHORITY_MICROSOFT }],
      exceptionType: 'userExchangeXboxTokenFailed',
    })
    expect(trackEventSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'user-login-result',
        properties: expect.objectContaining({
          authService: 'microsoft',
          outcome: 'failed',
          failureCategory: 'auth',
          exceptionType: 'userExchangeXboxTokenFailed',
        }),
      }),
    )

    // Renderer event sanitization enforces allowlist at export boundary
    trackEventSpy.mockClear()
    const rendererHandler = ipcHandlers.get('renderer-telemetry-event')!
    rendererHandler(undefined, {
      name: 'funnel-step',
      properties: {
        funnel: 'local_modpack',
        step: 'open_archive',
        outcome: 'failed',
        reason: 'private-pack.jar',
        minecraft: 'https://secret.local/?k=v',
        extraLeak: 'C:\\Users\\alice',
      },
    })
    expect(trackEventSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'funnel-step',
        properties: expect.objectContaining({
          reason: 'other',
          minecraft: 'custom',
        }),
      }),
    )
    expect(JSON.stringify(trackEventSpy.mock.calls)).not.toContain('alice')
    expect(JSON.stringify(trackEventSpy.mock.calls)).not.toContain('private-pack.jar')

    // Resumed plan with malformed on-disk operationId must NOT leak as planId
    trackEventSpy.mockClear()
    app.emit('instance-files-install', {
      instancePath: '/instances/pack',
      upstreamType: 'modrinth-modpack',
      fileCount: 3,
      unresolvedCount: 0,
      resuming: true,
      success: true,
      outcome: 'succeeded',
      failureCategory: 'none',
      durationMs: 50,
      operationId: 'private-pack.jar',
    })
    expect(trackEventSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'instance-files-install',
        operationId: undefined,
      }),
    )
    expect((trackEventSpy.mock.calls[0][0].properties as Record<string, unknown> | undefined)?.planId).toBeUndefined()
    expect(JSON.stringify(trackEventSpy.mock.calls)).not.toContain('private-pack.jar')

    // Late migration completion signaled via root-migrated flushes migration telemetry
    const trackCompletedSpanSpy = vi.spyOn(telemetryContext, 'trackCompletedSpan')
    mockTakeCompletedMigration.mockReturnValueOnce({
      startTime: 1000,
      endTime: 2500,
      outcome: 'success',
      copiedBytes: 1024,
      copiedFiles: 4,
    })
    app.emit('root-migrated', '/new/root')
    expect(trackCompletedSpanSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'data_root.migrate.execute',
        outcome: 'success',
      }),
    )

    // Backup restore / rollback calls settings.config(...) with disableTelemetry=true
    trackEventSpy.mockClear()
    settings.disableTelemetry = true
    for (const fn of subs.get('config') ?? []) fn(settings)
    expect(telemetryContext.isRuntimeTelemetryEnabled()).toBe(false)

    rendererHandler(undefined, {
      name: 'funnel-step',
      properties: { funnel: 'direct_play', step: 'launch_start', outcome: 'started' },
    })
    expect(trackEventSpy).not.toHaveBeenCalled()
  })
})
