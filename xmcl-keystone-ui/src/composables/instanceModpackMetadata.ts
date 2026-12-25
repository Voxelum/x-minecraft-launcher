import { injection } from '@/util/inject';
import { useDebounceFn } from '@vueuse/core';
import { InstanceModpackMetadataSchema, InstanceServiceKey } from '@xmcl/runtime-api';
import { kInstance } from './instance';
import { useService } from './service';
import { instanceModpackVersionBus } from './modpackVersionSuffix';

export function useInstanceModpackMetadata() {
  const { path } = injection(kInstance)
  const { getInstanceModpackMetadata, setInstanceModpackMetadata } = useService(InstanceServiceKey)
  const modpackMetadata = shallowReactive<InstanceModpackMetadataSchema>({
    version: 0,
    exportDirectory: '',
    modpackVersion: '0.0.1',
    emitCurseforge: true,
    emitModrinth: true,
    emitModrinthStrict: true,
    emitOffline: false,
    emitPackwiz: false,
    emittedFiles: [],
    emittedServerFiles: [],
    serverPackFiles: [],
    filesEnvironments: {},
    modrinth: {
      projectId: '',
      profile: 'client',
      versionType: 'release',
      pendingProjectStatus: undefined,
      lastVersionId: '',
      lastPublishedAt: 0,
      lastPublishedFiles: [],
      artifacts: [],
    },
  })

  const ready = ref(false)
  let readyPromise: Promise<void> = Promise.resolve()
  let loadVersion = 0
  let dirty = false

  const persistNow = async () => {
    const instancePath = path.value
    if (!instancePath || !ready.value) return
    dirty = false
    await setInstanceModpackMetadata(instancePath, JSON.parse(JSON.stringify(modpackMetadata)))
    instanceModpackVersionBus.emit(instancePath)
  }

  watch(path, (instancePath) => {
    const version = ++loadVersion
    ready.value = false
    dirty = false
    if (!instancePath) {
      readyPromise = Promise.resolve()
      return
    }
    readyPromise = (async () => {
      const metadata = await getInstanceModpackMetadata(instancePath)
      if (version === loadVersion) {
        if (metadata) {
          Object.assign(modpackMetadata, metadata)
        }
        ready.value = true
      }
    })()
  }, { immediate: true })

  const saveMetadata = useDebounceFn(() => {
    void persistNow()
  }, 1000)

  watch(modpackMetadata, () => {
    if (!ready.value) return
    dirty = true
    saveMetadata()
  }, { deep: true })

  const flushSave = async () => {
    if (!dirty) return
    await persistNow()
  }

  const waitUntilReady = () => readyPromise

  return {
    modpackMetadata,
    ready,
    waitUntilReady,
    flushSave,
  }
}
