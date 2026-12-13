import { InjectionKey } from '~/app/objectRegistry'

/**
 * A main-process helper that dispatches a service method call exactly like the
 * renderer service bridge does, but without crossing an IPC boundary.
 *
 * It is registered by `pluginServicesHandler` so user plugins can reuse every
 * launcher service from the main process.
 */
export interface ServiceCaller {
  call<T = any>(service: string, method: string, ...payload: any[]): Promise<T>
}

export const kServiceCaller: InjectionKey<ServiceCaller> = Symbol('ServiceCaller')
