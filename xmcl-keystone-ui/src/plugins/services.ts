import type { ServiceChannel, ServiceChannels } from '@xmcl/runtime-api'

function getServiceChannels(): ServiceChannels {
  const channels = (globalThis as any).serviceChannels as ServiceChannels | undefined
  if (!channels) {
    throw new Error('The launcher service bridge is not available in this window.')
  }
  return channels
}

/**
 * A small renderer-side service API for user plugins. Service keys are plain
 * strings in the launcher runtime API, so plugins can call any service without
 * importing the launcher source.
 */
export function createServiceApi() {
  const opened = new Map<string, ServiceChannel<any>>()

  const open = (service: string): ServiceChannel<any> => {
    let channel = opened.get(service)
    if (!channel) {
      channel = getServiceChannels().open(service as any)
      opened.set(service, channel)
    }
    return channel
  }

  return {
    call<T = any>(service: string, method: string, ...payload: any[]): Promise<T> {
      return open(service).call(method as any, ...(payload as any)) as Promise<T>
    },
    get<T = Record<string, any>>(service: string): T {
      const channel = open(service)
      return new Proxy({} as any, {
        get(_target, method) {
          if (typeof method !== 'string') return undefined
          return (...payload: any[]) => channel.call(method as any, ...(payload as any))
        },
      }) as T
    },
    on(service: string, event: string, listener: (...args: any[]) => void) {
      const channel = open(service)
      channel.on(event as any, listener)
      return () => channel.removeListener(event as any, listener)
    },
  }
}
