import { useDocumentVisibility, useLocalStorage } from '@vueuse/core'
import { XMCL_API_ENVIRONMENT_FLIGHT, resolveXmclApiEnvironment } from '@xmcl/runtime-api'
import { computed, inject, ref, watch, type Ref } from 'vue'
import { kFlights } from './flights'

// Reconciliation is active work (bootstrap/release), not just a UI refresh. Keep
// desktop polling alive until a Big Picture panel actually has work to take over.
const bigPicturePollers = ref(0)

export function useDedicatedPollingSuspended(bigPicturePanel: boolean, hasTransitions: Ref<boolean>) {
  if (bigPicturePanel) {
    watch(hasTransitions, (active, _, onCleanup) => {
      if (!active) return
      bigPicturePollers.value++
      onCleanup(() => { bigPicturePollers.value-- })
    }, { immediate: true })
  }
  return computed(() => !bigPicturePanel && bigPicturePollers.value > 0)
}

// Ready servers can stop remotely. Refresh visible panels more slowly, without taking
// over reconciliation from the desktop just because Big Picture has a ready server.
export function useDedicatedPolling(bigPicturePanel: boolean, hasTransitions: Ref<boolean>, hasReady: Ref<boolean>, tick: () => void) {
  const suspended = useDedicatedPollingSuspended(bigPicturePanel, hasTransitions)
  const visibility = useDocumentVisibility()
  const interval = computed(() => suspended.value ? 0 : hasTransitions.value ? 6000
    : hasReady.value && visibility.value === 'visible' ? 30000 : 0)
  watch(interval, (ms, _, onCleanup) => {
    if (!ms) return
    const timer = setInterval(tick, ms)
    onCleanup(() => clearInterval(timer))
  }, { immediate: true })
  watch(visibility, (state) => {
    if (state === 'visible' && hasReady.value && !suspended.value) tick()
  })
  return suspended
}

// Polling replaces the record, not the editing session. Only initialize the
// draft when opening the dialog or switching to another service.
export function watchDedicatedSettingsTarget<T extends { serviceId: string }>(
  props: { readonly modelValue: boolean, readonly service?: T },
  initialize: (service: T) => void,
) {
  return watch([() => props.modelValue, () => props.service?.serviceId], ([open]) => {
    if (open && props.service) initialize(props.service)
  }, { immediate: true })
}

export type DedicatedServerBindingMap = Record<string, string>

export const DEDICATED_SERVER_BINDINGS_STORAGE_KEY = 'dedicatedServerInstanceBindings'

export function setDedicatedServerBinding(
  bindings: DedicatedServerBindingMap,
  serviceId: string,
  instancePath: string,
): DedicatedServerBindingMap {
  const next: DedicatedServerBindingMap = {}
  for (const [sid, path] of Object.entries(bindings)) {
    if (sid !== serviceId && path !== instancePath) {
      next[sid] = path
    }
  }
  next[serviceId] = instancePath
  return next
}

export function removeDedicatedServerBinding(
  bindings: DedicatedServerBindingMap,
  serviceId: string,
): DedicatedServerBindingMap {
  if (!(serviceId in bindings)) return bindings
  const next = { ...bindings }
  delete next[serviceId]
  return next
}

export function findServiceIdForInstance(
  bindings: DedicatedServerBindingMap,
  instancePath: string,
): string | undefined {
  for (const [serviceId, path] of Object.entries(bindings)) {
    if (path === instancePath) return serviceId
  }
  return undefined
}

export function resolveBoundInstance<T extends { path: string }>(
  bindings: DedicatedServerBindingMap,
  serviceId: string,
  instances: readonly T[],
): T | undefined {
  const instancePath = bindings[serviceId]
  if (!instancePath) return undefined
  return instances.find((instance) => instance.path === instancePath)
}

export function resolveInstanceBoundService<T extends { serviceId: string; status: string }>(
  services: readonly T[],
  bindings: DedicatedServerBindingMap,
  instancePath: string,
): T | undefined {
  if (!instancePath) return undefined
  const serviceId = findServiceIdForInstance(bindings, instancePath)
  if (!serviceId) return undefined
  return services.find((service) => service.serviceId === serviceId && service.status === 'active')
}

export function getUnassignedDedicatedServices<T extends { serviceId: string; status: string }>(
  services: readonly T[],
  bindings: DedicatedServerBindingMap,
  instances: readonly { path: string }[],
): T[] {
  const existingPaths = new Set(instances.map((instance) => instance.path))
  return services.filter((service) => {
    if (service.status !== 'active') return false
    const boundPath = bindings[service.serviceId]
    return !boundPath || !existingPaths.has(boundPath)
  })
}

export function useDedicatedServerBindings() {
  const bindings = useLocalStorage<DedicatedServerBindingMap>(
    DEDICATED_SERVER_BINDINGS_STORAGE_KEY,
    {},
  )

  function bind(serviceId: string, instancePath: string) {
    bindings.value = setDedicatedServerBinding(bindings.value, serviceId, instancePath)
  }

  function unbind(serviceId: string) {
    bindings.value = removeDedicatedServerBinding(bindings.value, serviceId)
  }

  function getBoundInstancePath(serviceId: string) {
    return bindings.value[serviceId]
  }

  function getBoundServiceId(instancePath: string) {
    return findServiceIdForInstance(bindings.value, instancePath)
  }

  function getBoundInstance<T extends { path: string }>(
    serviceId: string,
    instances: readonly T[],
  ) {
    return resolveBoundInstance(bindings.value, serviceId, instances)
  }

  return {
    bindings,
    bind,
    unbind,
    getBoundInstancePath,
    getBoundServiceId,
    getBoundInstance,
  }
}

export function useDedicatedServersFeatureEnabled() {
  const flights = inject(kFlights, {})
  return computed(
    () =>
      resolveXmclApiEnvironment(flights[XMCL_API_ENVIRONMENT_FLIGHT]) === 'staging' ||
      flights.dedicatedRentalV1 === true,
  )
}
