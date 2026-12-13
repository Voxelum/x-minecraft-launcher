import { clientFTB } from '@/util/clients'
import { getFTBTemplateAndFile } from '@/util/ftb'
import { injection } from '@/util/inject'
import { generateDistinctName } from '@/util/instanceName'
import { CachedFTBModpackVersionManifest, CreateInstanceOption, FTBModpackManifest, FTBModpackVersionManifest, FTBVersion, InstanceInstallServiceKey, InstanceServiceKey } from '@xmcl/runtime-api'
import useSWRV from 'swrv'
import { Ref } from 'vue'
import { useLocalStorage } from '@vueuse/core'
import { kInstanceVersion } from './instanceVersion'
import { kInstanceVersionInstall } from './instanceVersionInstall'
import { kInstances } from './instances'
import { kJavaContext } from './java'
import { useService } from './service'
import { kSWRVConfig } from './swrvConfig'
import { withRendererAction } from '@/rendererAction'
import {
  bindInstanceFunnelFlow,
  classifyRendererErrorReason,
  createFunnelFlowId,
  trackFunnelStep,
} from '@/funnelTelemetry'

interface FeedTheBeastProps {
  keyword?: string
}

export function useFeedTheBeast(props: FeedTheBeastProps) {
  const router = useRouter()

  const currentKeyword = computed({
    get() { return props.keyword ?? '' },
    set(v: string) {
      router.replace({ query: { ...router.currentRoute.value.query, keyword: v } })
    },
  })

  const { data, isValidating: refreshing, error } = useSWRV(computed(() => `/ftb?keyword=${currentKeyword.value}`), async () => {
    return !currentKeyword.value ? await clientFTB.getFeaturedModpacks() : await clientFTB.searchModpacks({ keyword: currentKeyword.value })
  }, inject(kSWRVConfig))

  return {
    data,
    refreshing,
    error,
    currentKeyword,
  }
}

export function getFeedTheBeastProjectModel(id: Ref<number>) {
  return {
    key: computed(() => `/ftb/${id.value}`),
    fetcher: () => clientFTB.getModpackManifest(id.value),
  }
}

export function getFeedTheBeastVersionModel(id: Ref<number>, version: Ref<FTBVersion>) {
  return {
    key: computed(() => `/ftb/${id.value}/${version.value.id}`),
    fetcher: () => clientFTB.getModpackVersionManifest({
      modpack: id.value,
      version: version.value,
    }),
  }
}

export function getFeedTheBeastVersionChangelogModel(id: Ref<number>, version: Ref<number>) {
  return {
    key: computed(() => `/ftb/${id.value}/${version.value}/changelog`),
    fetcher: () => clientFTB.getModpackVersionChangelog({
      modpack: id.value,
      version: { id: version.value },
    }),
  }
}

export function useGetFeedTheBeastVersionsCache() {
  function getFTBModpackVersionManifests() {
    const item = localStorage.getItem('cachedFTB')
    if (item) {
      try {
        return JSON.parse(item) as CachedFTBModpackVersionManifest[]
      } catch { }
    }
    return []
  }

  return {
    getFeaturedModpacks: getFTBModpackVersionManifests,
  }
}

export function useFeedTheBeastVersionsCache() {
  const ftb: Ref<CachedFTBModpackVersionManifest[]> = useLocalStorage<CachedFTBModpackVersionManifest[]>('cachedFTB', [], { deep: true, writeDefaults: false })

  function dispose() {
    ftb.value = []
  }

  return {
    cache: ftb,
    dispose,
  }
}

export function useFeedTheBeastModpackInstall() {
  const { cache } = useFeedTheBeastVersionsCache()
  const { createInstance } = useService(InstanceServiceKey)
  const { all } = injection(kJavaContext)
  const { instances, selectedInstance } = injection(kInstances)
  const { getVersionHeader, getResolvedVersion } = injection(kInstanceVersion)
  const { currentRoute, push } = useRouter()
  const { getInstallInstruction, handleInstallInstruction, getInstanceLock } = injection(kInstanceVersionInstall)
  const { installInstanceFiles } = useService(InstanceInstallServiceKey)

  async function installModpack(versionManifest: FTBModpackVersionManifest, man: FTBModpackManifest) {
    const flowId = createFunnelFlowId()
    return withRendererAction(
      'user_action.modpack.install',
      async (action) => {
        const importStartedAt = Date.now()
        void trackFunnelStep({
          funnel: 'market_modpack',
          step: 'import_modpack',
          outcome: 'started',
          flowId,
          source: 'ftb',
        })
        let config: ReturnType<typeof getFTBTemplateAndFile>[0]
        let files: ReturnType<typeof getFTBTemplateAndFile>[1]
        let existed: ReturnType<typeof getVersionHeader>
        let options: CreateInstanceOption
        let path: string
        try {
          const cached = {
            ...versionManifest,
            iconUrl: man.art.find(a => a.type === 'square')?.url ?? '',
            projectName: man.name,
            authors: man.authors,
          }
          cache.value.push(cached)

          ;[config, files] = getFTBTemplateAndFile(cached, all.value)

          const name = generateDistinctName(config.name, instances.value.map(i => i.name))

          existed = getVersionHeader(config.runtime, '')
          options = {
            ...config,
            name,
          }
          if (existed) {
            options.version = existed.id
          }

          path = await action.run(() => createInstance(options))
        } catch (error) {
          const reason = classifyRendererErrorReason(error)
          void trackFunnelStep({
            funnel: 'market_modpack',
            step: 'import_modpack',
            outcome: reason === 'cancelled' ? 'cancelled' : 'failed',
            flowId,
            source: 'ftb',
            reason,
            durationMs: Date.now() - importStartedAt,
          })
          throw error
        }
        bindInstanceFunnelFlow(path, 'market_modpack', flowId, 'ftb')
        selectedInstance.value = path
        if (currentRoute.value.path !== '/') {
          push('/')
        }

        const filesInstall = action.run(() =>
          installInstanceFiles({
            path: path,
            upstream: {
              type: 'ftb-modpack',
              id: man.id,
              versionId: versionManifest.id,
            },
            files: files,
          }),
        ).then(
          () => {
            void trackFunnelStep({
              funnel: 'market_modpack',
              step: 'import_modpack',
              outcome: 'succeeded',
              flowId,
              source: 'ftb',
              minecraft: config.runtime.minecraft,
              durationMs: Date.now() - importStartedAt,
            })
          },
          (error) => {
            const reason = classifyRendererErrorReason(error)
            void trackFunnelStep({
              funnel: 'market_modpack',
              step: 'import_modpack',
              outcome: reason === 'cancelled' ? 'cancelled' : 'failed',
              flowId,
              source: 'ftb',
              minecraft: config.runtime.minecraft,
              reason,
              durationMs: Date.now() - importStartedAt,
            })
            throw error
          },
        )

        const versionStartedAt = Date.now()
        void trackFunnelStep({
          funnel: 'market_modpack',
          step: 'install_version',
          outcome: 'started',
          flowId,
          source: 'ftb',
          minecraft: config.runtime.minecraft,
        })
        const lock = getInstanceLock(path)
        const runtimeInstall = lock.runExclusive(async () => {
          const resolved = existed ? await getResolvedVersion(existed) : undefined
          const instruction = await getInstallInstruction(path, config.runtime, options.version || '', resolved, all.value, undefined, action)
          return await handleInstallInstruction(instruction, action)
        }).then(
          (result) => {
            const stepOutcome =
              result?.outcome === 'cancelled'
                ? 'cancelled'
                : result?.outcome === 'failed'
                  ? 'failed'
                  : result?.outcome === 'skipped'
                    ? 'skipped'
                    : 'succeeded'
            void trackFunnelStep({
              funnel: 'market_modpack',
              step: 'install_version',
              outcome: stepOutcome,
              flowId,
              source: 'ftb',
              minecraft: config.runtime.minecraft,
              reason: result?.reason,
              durationMs: Date.now() - versionStartedAt,
            })
          },
          (error) => {
            const reason = classifyRendererErrorReason(error)
            void trackFunnelStep({
              funnel: 'market_modpack',
              step: 'install_version',
              outcome: reason === 'cancelled' ? 'cancelled' : 'failed',
              flowId,
              source: 'ftb',
              minecraft: config.runtime.minecraft,
              reason,
              durationMs: Date.now() - versionStartedAt,
            })
            throw error
          },
        )
        // Keep progress and errors attached to the initiating install action.
        await Promise.all([filesInstall, runtimeInstall])
      },
      {
        'modpack.market': 'ftb',
        'modpack.operation': 'install',
      },
    )
  }
  return {
    installModpack,
  }
}
