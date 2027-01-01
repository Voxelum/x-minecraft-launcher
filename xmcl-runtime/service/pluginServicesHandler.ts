import { Exception, ServiceKey, type ServiceCallTraceContext } from '@xmcl/runtime-api'
import { SpanStatusCode, type Span } from '@opentelemetry/api'
import { Client, LauncherAppPlugin } from '../app'
import { AbstractService, ServiceConstructor, getServiceKey } from './Service'
import { ServiceStateManager } from './ServiceStateManager'
import { isStateObject } from './stateUtils'
import { serviceCaller } from './serviceCaller'
import { AnyError } from '@xmcl/utils'
import {
  getNormalizeException,
  getSerializedError,
  getServiceExceptionType,
  getServiceFailureCategory,
} from '~/infra/errors'
import {
  runWithRendererServiceTrace,
  runWithServiceTrace,
  trackRuntimeExceptionOnce,
} from '~/infra'

export const pluginServicesHandler =
  (services: ServiceConstructor[]): LauncherAppPlugin =>
  (app, manifest) => {
    const logger = app.getLogger('Services')
    const registered: Record<string, ServiceConstructor> = {}
    const instances: Record<string, AbstractService> = {}

    const serviceStateManager = new ServiceStateManager(app)
    app.registry.register(ServiceStateManager, serviceStateManager)

    const get = async <T extends AbstractService>(
      skey: ServiceKey<T>,
      serviceMethod: string,
    ): Promise<T> => {
      if (!instances[skey as string]) {
        const ServiceConstructor = registered[skey as string]
        if (!ServiceConstructor) {
          throw new AnyError(
            'ServiceNotFoundError',
            `Cannot execute service call ${serviceMethod} from service ${skey}.`,
          )
        }
        const service = await app.registry.getOrCreate(ServiceConstructor)

        instances[skey as string] = service
        logger.log(`Create service ${skey as string}`)
        await service.initialize()

        return service as T
      }
      return instances[skey as string] as T
    }

    const handleServiceFailure = async (
      error: unknown,
      serviceName: string,
      serviceMethod: string,
      operation: 'service-initialize' | 'service-call',
      span?: Span,
    ) => {
      const knownException = error instanceof Exception ? error : getNormalizeException(error)
      if (knownException) {
        span?.setAttribute('error.type', knownException.exception.type)
        span?.setStatus({ code: SpanStatusCode.ERROR, message: knownException.exception.type })
        logger.warn(`Expected service failure ${serviceName}.${serviceMethod}: ${knownException.message || knownException.exception.type}`)
      } else {
        const err = error instanceof Error ? error : new AnyError('ServiceUnknownError', String(error))
        span?.setStatus({ code: SpanStatusCode.ERROR, message: err.message })
        trackRuntimeExceptionOnce(err, {
          'error.operation': operation,
          'rpc.service': serviceName,
          'rpc.method': serviceMethod,
        })
        logger.warn(`Error during service call ${serviceName}.${serviceMethod}:`)
        logger.error(err, serviceName)
      }
      return {
        error: await getSerializedError(knownException || error, {
          origin: 'runtime-service',
          serviceName,
          serviceMethod,
          remoteStack: error instanceof Error ? error.stack : undefined,
        }),
      }
    }

    /**
     * Handle a service call from a client.
     *
     * If the result of the service call is a state object, this will try to trace the sync state of the state object.
     *
     * @param client The client calling this service
     * @param serviceName The service name
     * @param serviceMethod The service function name
     * @param payload The payload
     * @returns The service call result
     */
    const handleServiceCall = async (
      client: Client,
      serviceName: string,
      serviceMethod: string,
      span: Span | undefined,
      ...payload: any[]
    ) => {
      let serv: AbstractService | undefined
      try {
        serv = await get(serviceName, serviceMethod)
      } catch (error) {
        return handleServiceFailure(error, serviceName, serviceMethod, 'service-initialize', span)
      }

      if (typeof (serv as any)[serviceMethod] !== 'function') {
        const error = new AnyError(
          'ServiceMethodNotFoundError',
          `Cannot execute service call ${serviceMethod} from service ${serviceName}. The service doesn't have such method!`,
          undefined,
          { method: serviceMethod },
        )
        span?.setStatus({ code: SpanStatusCode.ERROR, message: error.message })
        trackRuntimeExceptionOnce(error, {
          'error.operation': 'service-dispatch',
          'rpc.service': serviceName,
          'rpc.method': serviceMethod,
        })
        logger.error(error)
        return {
          error: await getSerializedError(error, {
            origin: 'runtime-service',
            serviceName,
            serviceMethod,
          }),
        }
      }

      const start = Date.now()
      let result: any
      let succeeded = false
      let caughtError: unknown
      try {
        result = await serviceCaller.run(client, () => (serv as any)[serviceMethod](...payload))
        succeeded = true
      } catch (e) {
        caughtError = e
      }

      const duration = Date.now() - start
      try {
        if (succeeded) {
          app.emit('service-call-end', serviceName, serviceMethod, duration, true, undefined, {
            payload,
            result,
          })
        } else {
          app.emit(
            'service-call-end',
            serviceName,
            serviceMethod,
            duration,
            false,
            getServiceFailureCategory(caughtError),
            {
              payload,
              exceptionType: getServiceExceptionType(caughtError),
            },
          )
        }
      } catch (emitError) {
        logger.warn(`Telemetry listener failed for ${serviceName}.${serviceMethod}:`, emitError)
      }

      if (succeeded) {
        if (isStateObject(result)) {
          return { result: serviceStateManager.serializeAndTrack(client, result) }
        }
        return { result }
      }
      return handleServiceFailure(caughtError, serviceName, serviceMethod, 'service-call', span)
    }

    const handleTracedServiceCall = async (
      client: Client,
      traceContext: ServiceCallTraceContext | undefined,
      service: string,
      name: string,
      payload: any[],
    ) => {
      try {
        return traceContext
          ? await runWithRendererServiceTrace(traceContext, service, name, (span) =>
              handleServiceCall(client, service, name, span, ...payload),
            )
          : await runWithServiceTrace(undefined, service, name, (span) =>
              handleServiceCall(client, service, name, span, ...payload),
            )
      } catch (error) {
        // The service method itself is guarded by handleServiceCall, but trace
        // context extraction/span creation can fail before that guard runs.
        // Never let an instrumentation failure escape ipcMain.handle: Electron
        // then has no normal service envelope to return to the renderer.
        const err =
          error instanceof Error
            ? error
            : new AnyError(
                'ServiceUnknownError',
                typeof error === 'string' ? error : String(error),
                undefined,
              )

        logger.error(err, `Failed to handle traced service call ${service}.${name}`)

        return {
          error: await getSerializedError(error, {
            origin: 'runtime-service',
            serviceName: service,
            serviceMethod: name,
          }),
        }
      }
    }

    app.controller.handle('service-call', (e, service: string, name: string, ...payload: any[]) => {
      return handleTracedServiceCall(e.sender, undefined, service, name, payload)
    })
    app.controller.handle(
      'service-call-traced',
      (
        e,
        traceContext: ServiceCallTraceContext,
        service: string,
        name: string,
        ...payload: any[]
      ) => {
        return handleTracedServiceCall(e.sender, traceContext, service, name, payload)
      },
    )

    for (const type of services) {
      const key = getServiceKey(type)
      if (key) {
        registered[key] = type
      }
    }
  }
