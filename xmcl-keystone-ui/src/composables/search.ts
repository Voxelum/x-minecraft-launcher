import { computed, InjectionKey, ref, watch } from 'vue'
import { useLocalStorage } from '@vueuse/core'
import { useMarketSort } from './marketSort'
import { searlizers, useQuery, useQueryOverride } from './query'
import type { MaybeRef } from 'vue'
import { RuntimeVersions } from '@xmcl/instance'

/**
 * The common modloader for modrinth and curseforge
 */
export enum ModLoaderFilter {
  fabric = 'fabric',
  forge = 'forge',
  quilt = 'quilt',
  neoforge = 'neoforge',
}

export type SearchModel = ReturnType<typeof useSearchModel>

export const kSearchModel: InjectionKey<SearchModel> = Symbol('SearchModel')

export function useSearchModel(runtime: Ref<RuntimeVersions>, instanceType?: () => string | undefined) {
  const keyword = ref('')
  const modLoader = ref<string | undefined>(undefined)
  const modLoaders = computed(() => modLoader.value ? [modLoader.value] : [] as string[]) as MaybeRef<string[]>
  const gameVersion = ref('')
  const modrinthCategories = ref([] as string[])
  const curseforgeCategory = ref(undefined as number | undefined)
  const sort = ref(0)
  // Provider visibility is a launcher-wide preference, not an instance
  // filter. Keep it in local storage so changing it for one instance is
  // reflected by every market page and survives instance switches/restarts.
  const isCurseforgeActive = useLocalStorage('marketCurseforgeActive', true, { writeDefaults: false })
  const isModrinthActive = useLocalStorage('marketModrinthActive', true, { writeDefaults: false })
  const source = ref('remote' as 'local' | 'remote' | 'favorite')
  const notRemote = computed(() => source.value !== 'remote')
  const selectedCollection = ref(undefined as string | undefined)
  const modrinthEnvironment = ref('' as '' | 'all' | 'client' | 'server')
  // Dedicated servers cannot run client-only mods: when the user has not
  // picked an environment explicitly, default the Modrinth market filter to
  // server-side mods for dedicated-server instances (the filter panel can
  // still override it). Derived at request time instead of written back into
  // the URL-synced `modrinthEnvironment` ref: mount-time query overrides reset
  // that ref, which raced the one-shot default and left the filter off.
  // `all` marks an explicit "show every environment" choice so it survives
  // on dedicated servers instead of snapping back to the server default.
  // CurseForge exposes no client/server side info in its API, so its results
  // are unaffected by this default either way.
  const modrinthEnvironmentEffective = computed(() => {
    if (modrinthEnvironment.value === 'client' || modrinthEnvironment.value === 'server') {
      return modrinthEnvironment.value
    }
    if (modrinthEnvironment.value === 'all') {
      return ''
    }
    return instanceType?.() === 'serverInstance' ? 'server' : ''
  })

  const currentView = computed(() => {
    const sourceValue = source.value
    if (sourceValue === 'local') {
      return 'local'
    }

    if (sourceValue === 'favorite') {
      return 'favorite'
    }

    return 'remote'
  })

  const { modrinthSort, curseforgeSort } = useMarketSort(sort)

  const isModrinthDisabled = computed(() => notRemote.value || !isModrinthActive.value)
  const isCurseforgeDisabled = computed(() => notRemote.value || !isCurseforgeActive.value)

  // Keep the game version filter aligned with the selected instance's Minecraft
  // version. This watcher lives for the whole app lifetime (the model is created
  // once in the root context), so it fires even when no search view is mounted —
  // covering instance switches and async instance loads where runtime.minecraft
  // transitions from '' to the real version. Without this, the mod detail page
  // could keep filtering files by a stale game version that no longer matches
  // the instance. Only re-sync when the filter was still tracking the instance
  // default (empty, or equal to the previous version), so an explicit user
  // override that intentionally differs from the instance version is preserved.
  watch(() => runtime.value.minecraft, (minecraft, oldMinecraft) => {
    if (!gameVersion.value || gameVersion.value === oldMinecraft) {
      gameVersion.value = minecraft
    }
  })

  function effect(getModloaders: () => string | undefined) {
    useQueryOverride('keyword', keyword, '', searlizers.string)
    useQueryOverride('gameVersion', gameVersion, computed(() => runtime.value.minecraft), searlizers.string)
    useQueryOverride('modLoader', modLoader, computed(() => getModloaders()), {
      fromString: (v) => !v ? undefined : v,
      toString: (v) => v || '',
    })
    useQueryOverride('modLoaders', modrinthCategories, [], searlizers.stringArray)
    useQueryOverride('curseforgeCategory', curseforgeCategory, undefined, searlizers.number)
    useQueryOverride('sort', sort, 0, searlizers.number)
    // These preferences intentionally use the current persisted value as the
    // query fallback instead of resetting to `true` whenever another instance
    // or market page calls `effect()`.
    useQueryOverride('curseforgeActive', isCurseforgeActive, isCurseforgeActive, searlizers.boolean)
    useQueryOverride('modrinthActive', isModrinthActive, isModrinthActive, searlizers.boolean)
    useQueryOverride('source', source, 'local', searlizers.string)
    useQueryOverride('modrinthEnvironment', modrinthEnvironment, '', searlizers.string)
    selectedCollection.value = undefined

    watch(runtime, () => {
      modLoader.value = getModloaders()
    }, { deep: true })
  }

  return {
    modLoader,
    modLoaders,
    keyword,
    gameVersion,
    modrinthCategories,
    curseforgeCategory,
    sort,
    isCurseforgeActive,
    isModrinthActive,
    source,
    currentView,
    notRemote,
    selectedCollection,
    modrinthSort,
    curseforgeSort,
    isModrinthDisabled,
    isCurseforgeDisabled,
    modrinthEnvironment,
    modrinthEnvironmentEffective,
    effect,
  }
}
