import { UpdateResourcePayload } from '@xmcl/resource'
import {
  AGENT_TELEMETRY_FLIGHT,
  APP_INSIGHT_KEY,
  Exception,
  LaunchService as ILaunchService,
  getInstanceModStateKey,
  type RendererActionEnd,
  type RendererActionStart,
  type RendererEventTelemetry,
  type RendererExceptionTelemetry,
  type XmclAccountSnapshot,
} from '@xmcl/runtime-api'
import type { ResourceState } from '@xmcl/resource'
import {
  AzureMonitorLogExporter,
  AzureMonitorTraceExporter,
} from '@azure/monitor-opentelemetry-exporter'
import { logs } from '@opentelemetry/api-logs'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { BatchLogRecordProcessor, LoggerProvider } from '@opentelemetry/sdk-logs'
import { BatchSpanProcessor, ParentBasedSampler } from '@opentelemetry/sdk-trace-base'
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'
import { randomUUID } from 'crypto'
import { LauncherAppPlugin } from '~/app'
import { IS_DEV } from '~/constant'
import {
  kClientToken,
  kFlights,
  kIsNewClient,
  getActiveTraceparent,
  launcherSessionId,
  endRendererAction,
  isErrorTelemetryRecorded,
  runtimeTelemetry,
  startRendererAction,
  setRuntimeTelemetryEnabled,
  setRuntimeTelemetryIdentity,
  setRuntimeTelemetryUserId,
  trackCompletedSpan,
} from '~/infra'
import { takeCompletedMigrationTelemetry } from '~/app/migrate'
import { InstanceService } from '~/instance'
import { JavaService } from '~/java'
import { LaunchService } from '~/launch'
import { createPostprocessTelemetryTracker } from '~/install/postprocessTelemetry'
import { createInstallStageTelemetryTracker } from '~/install/installStageTelemetry'
import { kResourceDatabaseTelemetry, kResourceManager } from '~/resource'
import { ServiceStateManager } from '~/service'
import { kSettings } from '~/settings'
import { UserService } from '~/user'
import { XmclAccountService } from '~/xmclAccount'
import { ErrorDiagnose } from '../errors/ErrorDiagnose'
import {
  classifyAuthService,
  classifyUpstreamType,
  createAnonymousInstanceKey,
  getCountBucket,
  getFileCountBucket,
  getMinecraftExitTelemetry,
  getMinecraftStartTelemetry,
  type ModLoaderTelemetry,
} from '../launchTelemetry'
import { setupResourceTelemetryClient } from '../telemetry_resource'
import {
  AGENT_SUCCESS_SAMPLE_RATE,
  DOWNLOAD_SESSION_SAMPLE_RATE,
  isDeterministicallySampled,
  XmclRootTraceSampler,
} from '../telemetry_sampling'
import { disableAzureMonitorDiagnostics } from '../telemetry_exporter'
import { sanitizeCorrelationId, sanitizeRendererEvent } from './rendererEventSanitizer'
import { extractServiceCallTelemetry } from './serviceTelemetry'

function getActiveOperationId(): string | undefined {
  const traceparent = getActiveTraceparent()
  if (!traceparent) return undefined
  const parts = traceparent.split('-')
  return parts.length >= 2 && parts[1] ? parts[1] : undefined
}

export const pluginTelemetry: LauncherAppPlugin = async (app) => {
  const logger = app.getLogger('Telemtry')
  const diagnose = new ErrorDiagnose(app)
  disableAzureMonitorDiagnostics()

  // Attach app-booted synchronously BEFORE awaiting registry tokens so an early
  // boot signal is never missed while identity files are being read.
  let pendingAppBootedUptimeMs: number | undefined
  let appReadyEmitted = false
  let telemetryInitialized = false
  let disposed = false
  let currentSettings: { disableTelemetry: boolean } | undefined

  const isTelemetryAllowed = () =>
    !disposed && telemetryInitialized && currentSettings !== undefined && !currentSettings.disableTelemetry

  const emitAppReadyOnce = (uptimeMs: number) => {
    if (appReadyEmitted || !isTelemetryAllowed()) return
    appReadyEmitted = true
    runtimeTelemetry.trackEvent({
      name: 'app-ready',
      measurements: {
        uptimeMs,
      },
    })
  }

  app.on('app-booted', () => {
    if (appReadyEmitted) return
    const uptimeMs = process.uptime() * 1_000
    if (telemetryInitialized) {
      emitAppReadyOnce(uptimeMs)
    } else if (pendingAppBootedUptimeMs === undefined) {
      pendingAppBootedUptimeMs = uptimeMs
    }
  })

  const clientSession = await app.registry.get(kClientToken)
  const isNewClient = await app.registry.get(kIsNewClient)

  const resource = resourceFromAttributes({
    'service.name': app.env,
    'service.namespace': 'xmcl',
    'service.version': IS_DEV ? '0.0.0' : `${app.version}#${app.build}`,
    'service.instance.id': launcherSessionId,
    'device.id': clientSession,
    'device.model.identifier': app.platform.arch,
    'os.type': app.platform.os,
    'os.version': app.platform.osRelease,
  })
  const traceProvider = new NodeTracerProvider({
    resource,
    sampler: new ParentBasedSampler({
      root: new XmclRootTraceSampler(),
    }),
    spanProcessors: [
      new BatchSpanProcessor(
        new AzureMonitorTraceExporter({
          connectionString: APP_INSIGHT_KEY,
        }),
      ),
    ],
  })
  traceProvider.register()
  const logProvider = new LoggerProvider({
    resource,
    processors: [
      new BatchLogRecordProcessor({
        exporter: new AzureMonitorLogExporter({
          connectionString: APP_INSIGHT_KEY,
        }),
      }),
    ],
  })
  logs.setGlobalLoggerProvider(logProvider)
  setRuntimeTelemetryIdentity(clientSession)

  const flushCompletedMigration = () => {
    if (!isTelemetryAllowed()) return
    const migration = takeCompletedMigrationTelemetry()
    if (!migration) return
    trackCompletedSpan({
      name: 'data_root.migrate.execute',
      traceparent: migration.traceparent,
      startTime: migration.startTime,
      endTime: migration.endTime,
      outcome: migration.outcome,
      error: migration.error,
      properties: {
        'migration.copied_bytes': migration.copiedBytes,
        'migration.copied_files': migration.copiedFiles,
      },
    })
  }

  app.controller.handle(
    'renderer-telemetry-exception',
    (_, payload: RendererExceptionTelemetry) => {
      if (!isTelemetryAllowed()) return
      if (!payload || typeof payload.name !== 'string' || typeof payload.message !== 'string') {
        throw new TypeError('Invalid renderer exception telemetry payload')
      }
      const exception = new Error(payload.message)
      exception.name = payload.name
      if (typeof payload.stack === 'string') {
        exception.stack = payload.stack
      }
      runtimeTelemetry.trackException({
        exception,
        properties: {
          ...payload.properties,
          'xmcl.client.type': 'Browser',
          'xmcl.telemetry.origin': 'renderer',
        },
      })
    },
  )
  app.controller.handle('renderer-telemetry-event', (_, payload: RendererEventTelemetry) => {
    if (!payload || typeof payload.name !== 'string' || !/^[a-z0-9_.-]{1,64}$/i.test(payload.name)) {
      throw new TypeError('Invalid renderer event telemetry payload')
    }
    if (!isTelemetryAllowed()) return
    const sanitized = sanitizeRendererEvent(payload)
    if (!sanitized) return
    runtimeTelemetry.trackEvent({
      name: sanitized.name,
      properties: {
        ...sanitized.properties,
        'xmcl.client.type': 'Browser',
        'xmcl.telemetry.origin': 'renderer',
      },
      measurements: sanitized.measurements,
      operationId: sanitized.operationId,
    })
  })
  app.controller.handle('renderer-telemetry-flush', async () => {
    await Promise.all([traceProvider.forceFlush(), logProvider.forceFlush()])
  })
  app.controller.handle('renderer-telemetry-action-start', (_, action: RendererActionStart) => {
    if (!isTelemetryAllowed()) return undefined
    return startRendererAction(action)
  })
  app.controller.handle('renderer-telemetry-action-end', (_, action: RendererActionEnd) => {
    return endRendererAction(action)
  })

  logger.log('Telemetry client started')

  app.registryDisposer(async () => {
    disposed = true
    if (currentSettings && !currentSettings.disableTelemetry) {
      runtimeTelemetry.trackEvent({
        name: 'app-stop',
      })
    }
    setRuntimeTelemetryEnabled(false)
    await Promise.all([traceProvider.shutdown(), logProvider.shutdown()])
  })

  app.on('download-cdn', (reason, _file) => {
    if (!isTelemetryAllowed()) return
    runtimeTelemetry.trackEvent({
      name: 'download-cdn',
      properties: {
        reason: /^[a-zA-Z0-9_.-]{1,64}$/.test(reason) ? reason : 'other',
      },
    })
  })

  app.on('agent-run-trace', (payload) => {
    if (
      payload.outcome === 'completed' &&
      !isDeterministicallySampled(payload.runId, AGENT_SUCCESS_SAMPLE_RATE)
    ) {
      return
    }
    app.registry.get(kSettings).then((settings) => {
      if (settings.disableTelemetry || disposed) return
      app.registry.get(kFlights).then((flights) => {
        if (settings.disableTelemetry || disposed) return
        if (flights[AGENT_TELEMETRY_FLIGHT] !== true) return
        runtimeTelemetry.trackTrace({
          message: 'agent-run',
          properties: {
            name: 'agent-run',
            runId: payload.runId,
            agentId: payload.agentId,
            provider: payload.provider,
            model: payload.model,
            outcome: payload.outcome,
            stopReason: payload.stopReason,
            tools: JSON.stringify(payload.tools).slice(0, 2048),
            toolSuccesses: JSON.stringify(payload.toolSuccesses).slice(0, 2048),
            toolFailures: JSON.stringify(payload.toolFailures).slice(0, 2048),
            turnCount: String(payload.turnCount),
            toolCallCount: String(payload.toolCallCount),
            toolFailureCount: String(payload.toolFailureCount),
            providerRequestCount: String(payload.providerRequestCount),
            providerResponseCount: String(payload.providerResponseCount),
            providerStatusClass: payload.providerStatusClass,
            firstResponseDurationMs: String(payload.firstResponseDurationMs),
            firstToolDurationMs: String(payload.firstToolDurationMs),
            documentCount: String(payload.documentCount),
            failureStage: payload.failureStage,
            failureCode: payload.failureCode,
            inputTokens: String(payload.inputTokens),
            outputTokens: String(payload.outputTokens),
            durationMs: String(payload.durationMs),
          },
        })
      })
    })
  })

  // Enable telemetry as soon as kSettings resolves — do NOT block on
  // XmclAccountService or InstanceService (which wait on renderer mount or
  // first-run Setup completion), otherwise app-ready, app-start(isNewClient),
  // setup-wizard-start, and Setup-phase microsoft-auth/service events are lost.
  app.registry.get(kSettings).then(async (settings) => {
    if (disposed) return
    currentSettings = settings

    interface ActiveLaunchMeta {
      operationId?: string
      startedAt: number
      windowReady: boolean
      side: 'client' | 'server'
      loader: ModLoaderTelemetry
      minecraft: string
      upstreamType: string
      instanceKey?: string
    }
    const activeLaunches = new Map<number, ActiveLaunchMeta>()

    const trackPostprocess = createPostprocessTelemetryTracker((payload) => {
      if (!isTelemetryAllowed()) return
      runtimeTelemetry.trackEvent({
        name: 'install-postprocess',
        properties: payload.properties,
        measurements: payload.measurements,
        operationId: payload.operationId,
        operationName: 'install-postprocess',
      })
    }, randomUUID)

    const trackInstallStage = createInstallStageTelemetryTracker(
      (payload) => {
        if (!isTelemetryAllowed()) return
        runtimeTelemetry.trackEvent({
          name: 'install-stage',
          properties: payload.properties,
          measurements: payload.measurements,
          operationId: payload.operationId,
          operationName: 'install-stage',
        })
      },
      getActiveOperationId,
      isTelemetryAllowed,
    )

    const syncTelemetryEnabled = () => {
      const enabled = !disposed && !settings.disableTelemetry
      setRuntimeTelemetryEnabled(enabled)
      if (!enabled) {
        activeLaunches.clear()
        trackInstallStage.reset()
      }
    }

    telemetryInitialized = true
    syncTelemetryEnabled()
    settings.subscribe('disableTelemetrySet', syncTelemetryEnabled)
    // Also handle bulk settings.config(...) used by backup restore / rollback.
    settings.subscribe('config', syncTelemetryEnabled)

    // Emit app-start BEFORE draining buffered app-ready so lifecycle ordering is preserved.
    if (isTelemetryAllowed()) {
      runtimeTelemetry.trackEvent({
        name: 'app-start',
        properties: {
          isNewClient,
          hasCustomApiSets: Boolean(settings.apiSetsPreference),
        },
        measurements: {
          uptimeMs: process.uptime() * 1_000,
        },
      })
    }

    if (pendingAppBootedUptimeMs !== undefined) {
      emitAppReadyOnce(pendingAppBootedUptimeMs)
      pendingAppBootedUptimeMs = undefined
    }

    // Flush completed migration both now (if migration already finished) and once
    // engine is ready (if a long startup migration finished after kSettings loaded).
    flushCompletedMigration()
    app.on('root-migrated', flushCompletedMigration)

    // Attach account-aware telemetry identity asynchronously without blocking startup.
    void app.registry
      .get(XmclAccountService)
      .then((service) => service.getXmclAccountState())
      .then((state) => {
        if (disposed) return
        const setUserId = (accountId?: string) => {
          setRuntimeTelemetryUserId(accountId)
        }
        state.subscribe('snapshot', (snapshot: XmclAccountSnapshot) => {
          setUserId(snapshot.account?.accountId)
        })
        state.subscribe('guest', () => {
          setUserId()
        })
        setUserId(state.account?.accountId)
      })
      .catch(() => {
        logger.warn('Failed to initialize account-aware telemetry identity')
      })

    let instanceServiceRef: InstanceService | undefined
    let stateManagerRef: ServiceStateManager | undefined
    let javaServiceRef: JavaService | undefined
    void app.registry.get(ServiceStateManager).then((m) => {
      stateManagerRef = m
    })
    void app.registry.get(JavaService).then((s) => {
      javaServiceRef = s
    })

    // Emit instance profile snapshot once InstanceService is ready (post-Setup on first run).
    void app.registry
      .get(InstanceService)
      .then(async (instanceService) => {
        instanceServiceRef = instanceService
        const state = await instanceService.getSharedInstancesState()
        if (!isTelemetryAllowed()) return
        runtimeTelemetry.trackEvent({
          name: 'app-instances-ready',
          properties: {
            isNewClient,
            instanceCountBucket: getCountBucket(state.instances.length),
          },
          measurements: {
            instanceCount: state.instances.length,
          },
        })
      })
      .catch(() => {
        // InstanceService may not be ready in minimal/test environments
      })

    void app.registry.get(kResourceDatabaseTelemetry).then((resourceDatabase) => {
      if (!isTelemetryAllowed()) return
      runtimeTelemetry.trackEvent({
        name: 'resource-database-init',
        properties: {
          ready: resourceDatabase.ready,
          recovered: resourceDatabase.recovered,
        },
        measurements: {
          attempts: resourceDatabase.attempts,
          durationMs: resourceDatabase.durationMs,
          migrationFailures: resourceDatabase.migrationFailures,
        },
      })
    })

    void app.registry.get(kResourceManager).then((manager) => {
      manager.context.event.on(
        'resourceUpdateMetadataError',
        (payload: UpdateResourcePayload, err: any) => {
          if (!isTelemetryAllowed()) return
          runtimeTelemetry.trackException({
            exception: err,
            properties: {
              hasMetadata: Boolean(payload.metadata),
              uriCount: payload.uris?.length ?? 0,
              iconCount: payload.icons?.length ?? 0,
            },
          })
        },
      )
    })

    // resource data are enormous, so we need to handle them separately
    void app.waitEngineReady().then(async () => {
      if (disposed) return
      flushCompletedMigration()
      await setupResourceTelemetryClient(app, settings, clientSession)
    }).catch((err) => {
      logger.warn('Failed to initialize resource telemetry client', err)
    })

    const sampleDownloadPerformance = isDeterministicallySampled(
      launcherSessionId,
      DOWNLOAD_SESSION_SAMPLE_RATE,
    )
    app.on('download-performance', (payload) => {
      if (!isTelemetryAllowed()) return
      if (!sampleDownloadPerformance) return
      runtimeTelemetry.trackEvent({
        name: 'download-performance',
        properties: payload.properties,
        measurements: payload.measurements,
      })
    })

    app.on('install-manifest', (event) => {
      if (!isTelemetryAllowed()) return
      trackPostprocess(event)
      trackInstallStage(event)
    })

    app.on('instance-files-install', (payload) => {
      if (!isTelemetryAllowed()) return
      const instanceKey = createAnonymousInstanceKey(clientSession, payload.instancePath)
      const parentOperationId = getActiveOperationId()
      const sanitizedPlanId = sanitizeCorrelationId(payload.operationId)
      runtimeTelemetry.trackEvent({
        name: 'instance-files-install',
        properties: {
          upstreamType: classifyUpstreamType({ type: payload.upstreamType }),
          fileCountBucket: getFileCountBucket(payload.fileCount),
          resuming: payload.resuming,
          success: String(payload.success),
          outcome: payload.outcome,
          hasUnresolvedFiles: payload.unresolvedCount > 0,
          failureCategory: payload.failureCategory,
          ...(sanitizedPlanId ? { planId: sanitizedPlanId } : {}),
          ...(instanceKey ? { instanceKey } : {}),
        },
        measurements: {
          durationMs: payload.durationMs,
          fileCount: payload.fileCount,
          unresolvedCount: payload.unresolvedCount,
        },
        operationId: parentOperationId ?? sanitizedPlanId,
        operationName: 'instance-files-install',
      })
    })

    app.on('microsoft-auth-telemetry', (payload) => {
      if (!isTelemetryAllowed()) return
      runtimeTelemetry.trackEvent({
        name: payload.name,
        properties: payload.properties,
        measurements: payload.measurements,
        operationId: payload.properties.authAttemptId ? String(payload.properties.authAttemptId) : undefined,
        operationName: 'microsoft-auth',
      })
    })

    // Per-RPC install / launch / login telemetry with structured dimensions.
    // Note: this is an RPC-level outcome metric (separate from per-plan
    // `instance-files-install` and user-level `funnel-step` conversion metrics).
    // No raw payload or local paths are exported.
    app.on('service-call-end', (serviceName, serviceMethod, duration, success, failureCategory, details) => {
      if (!isTelemetryAllowed()) return
      const extracted = extractServiceCallTelemetry(
        serviceName,
        serviceMethod,
        details?.payload ?? [],
        details?.result,
        clientSession,
      )
      const activeOperationId = getActiveOperationId()

      if (extracted.install) {
        const effectiveSuccess =
          extracted.install.logicalSuccess !== undefined ? extracted.install.logicalSuccess : success
        const effectiveFailureCategory = effectiveSuccess
          ? 'none'
          : (extracted.install.logicalFailureCategory ?? failureCategory ?? 'unknown')
        runtimeTelemetry.trackEvent({
          name: 'install-operation',
          properties: {
            schemaVersion: '3',
            operation: extracted.install.operation,
            service: serviceName,
            method: serviceMethod,
            ...extracted.install.properties,
            success: String(effectiveSuccess),
            failureCategory: effectiveFailureCategory,
            ...(details?.exceptionType && !effectiveSuccess ? { exceptionType: details.exceptionType } : {}),
          },
          measurements: {
            durationMs: duration,
            ...extracted.install.measurements,
          },
          operationId: activeOperationId,
        })
      } else if (!success && extracted.launchFailure) {
        const launchOpId =
          typeof extracted.launchFailure.operationId === 'string'
            ? extracted.launchFailure.operationId
            : activeOperationId
        const { operationId: _omit, ...launchProps } = extracted.launchFailure
        runtimeTelemetry.trackEvent({
          name: 'launch-operation-failed',
          properties: {
            ...launchProps,
            failureCategory: failureCategory ?? 'unknown',
            ...(details?.exceptionType ? { exceptionType: details.exceptionType } : {}),
          },
          measurements: {
            durationMs: duration,
          },
          operationId: launchOpId,
        })
      } else if (extracted.loginOutcome) {
        const outcome = success
          ? 'success'
          : failureCategory === 'cancelled'
            ? 'cancelled'
            : 'failed'
        runtimeTelemetry.trackEvent({
          name: 'user-login-result',
          properties: {
            ...extracted.loginOutcome,
            outcome,
            failureCategory: success ? 'none' : (failureCategory ?? 'unknown'),
            ...(details?.exceptionType && !success ? { exceptionType: details.exceptionType } : {}),
          },
          measurements: {
            durationMs: duration,
          },
          operationId: activeOperationId,
        })
      } else if (
        !success &&
        serviceName === 'BaseService' &&
        ['checkUpdate', 'downloadUpdate', 'quitAndInstall'].includes(serviceMethod)
      ) {
        runtimeTelemetry.trackEvent({
          name: 'update-operation-failed',
          properties: {
            operation: serviceMethod,
            failureCategory: failureCategory ?? 'unknown',
          },
          measurements: {
            durationMs: duration,
          },
        })
      }
    })

    // Track game start and end (respecting opt-out before storing any metadata).
    void app.registry.get(LaunchService).then((service: ILaunchService) => {
      service
        .on('minecraft-start', (options) => {
          if (!isTelemetryAllowed()) return
          const instance = options.gameDirectory
            ? instanceServiceRef?.state.all[options.gameDirectory]
            : undefined
          const upstreamType = classifyUpstreamType(instance?.upstream)
          const modState = options.gameDirectory
            ? stateManagerRef?.get<ResourceState>(getInstanceModStateKey(options.gameDirectory))
            : undefined
          const modCount = modState?.files.length
          const instanceKey = createAnonymousInstanceKey(clientSession, options.gameDirectory)
          const javaMajorVersion = options.java
            ? javaServiceRef?.state.all.find((j) => j.path === options.java)?.majorVersion
            : undefined
          const startProps = getMinecraftStartTelemetry({
            ...options,
            upstreamType,
            modCount,
            instanceKey,
            javaMajorVersion,
          })
          activeLaunches.set(options.pid, {
            operationId: options.operationId,
            startedAt: Date.now(),
            windowReady: false,
            side: (startProps.side as 'client' | 'server') ?? 'client',
            loader: startProps.loader as ModLoaderTelemetry,
            minecraft: String(startProps.minecraft ?? 'unknown'),
            upstreamType,
            instanceKey,
          })
          runtimeTelemetry.trackEvent({
            name: 'minecraft-start',
            properties: startProps,
            operationId: options.operationId,
          })
        })
        .on('minecraft-window-ready', ({ pid }) => {
          const launch = activeLaunches.get(pid)
          if (!launch || !isTelemetryAllowed()) return
          launch.windowReady = true
          runtimeTelemetry.trackEvent({
            name: 'minecraft-window-ready',
            properties: {
              side: launch.side,
              loader: launch.loader,
              minecraft: launch.minecraft,
              upstreamType: launch.upstreamType,
              ...(launch.instanceKey ? { instanceKey: launch.instanceKey } : {}),
            },
            measurements: {
              durationMs: Date.now() - launch.startedAt,
            },
            operationId: launch.operationId,
          })
        })
        .on('minecraft-exit', ({ pid, code, signal, crashReport, operationId, duration }) => {
          const launch = activeLaunches.get(pid)
          activeLaunches.delete(pid)
          if (!isTelemetryAllowed()) return
          runtimeTelemetry.trackEvent({
            name: 'minecraft-exit',
            properties: getMinecraftExitTelemetry({
              code,
              signal,
              crashReport,
              windowReady: launch?.windowReady ?? false,
              upstreamType: launch?.upstreamType,
              loader: launch?.loader,
              minecraft: launch?.minecraft,
              side: launch?.side,
              instanceKey: launch?.instanceKey,
            }),
            measurements: { durationMs: duration },
            operationId: operationId ?? launch?.operationId,
          })
        })
    })

    app.logEmitter.on('failure', (destination, tag, e: Error) => {
      if (!isTelemetryAllowed()) return
      if (e instanceof Exception) {
        // Skip for exception
        return
      }
      if (diagnose.processError(e)) {
        return
      }
      setImmediate(() => {
        if (!isTelemetryAllowed() || isErrorTelemetryRecorded(e)) return
        runtimeTelemetry.trackException({
          exception: e,
          properties: {
            loggerDestination: destination,
            loggerTag: tag,
          },
        })
      }).unref()
    })

    // Track user authority login attempts (outcomes are tracked by user-login-result)
    void app.registry.get(UserService).then((service) => {
      service.on('user-login', (authority) => {
        if (!isTelemetryAllowed()) return
        runtimeTelemetry.trackEvent({
          name: 'user-login',
          properties: {
            authService: classifyAuthService(authority),
          },
        })
      })
    })
  })
}
