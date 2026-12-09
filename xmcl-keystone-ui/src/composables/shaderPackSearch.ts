import { injection } from '@/util/inject'
import { groupLocalShaderPackFiles } from '@/util/shaderPackFiles'
import { ModFile } from '@/util/mod'
import { ProjectEntry } from '@/util/search'
import { Ref } from 'vue'
import { CurseforgeBuiltinClassId } from './curseforge'
import { useCurseforgeSearch } from './curseforgeSearch'
import { InstanceShaderFile } from './instanceShaderPack'
import { useMarketCollectionSearch } from './marketCollectionSearch'
import { kModrinthAuthenticatedAPI } from './modrinthAuthenticatedAPI'
import { useModrinthSearch } from './modrinthSearch'
import { SearchModel } from './search'
import { useMergedProjects, useProjectsSort } from './useMergedProjects'
import { useLocalStorage } from '@vueuse/core'
import { LocalSort } from './sortBy'
import { mergeSorted } from '@/util/sort'

export enum ShaderLoaderFilter {
  optifine = 'optifine',
  iris = 'iris',
}

/**
 * Represent a mod project
 */
export type ShaderPackProject = ProjectEntry<InstanceShaderFile>

function useLocalSearch(shaderProjectFiles: Ref<InstanceShaderFile[]>, { keyword }: SearchModel) {
  // 每个 zip 独立成卡：原包与译制包使用不同文件名，必须分别显示在列表里
  const all = computed(() => groupLocalShaderPackFiles(shaderProjectFiles.value))
  const filtered = computed(() => all.value.filter(v => v.title.toLowerCase().includes(keyword.value.toLowerCase())))

  const loadingCached = ref(false)

  function effect() {
  }

  return {
    all,
    filtered,
    loadingCached,
    effect,
  }
}

export function useShaderPackSearch(shaderPacks: Ref<InstanceShaderFile[]>,
  { collections, follows } = injection(kModrinthAuthenticatedAPI), searchModel: SearchModel) {
  const { loadMoreModrinth, loadingModrinth, modrinth, modrinthError, effect: modrinthEffect } = useModrinthSearch<ShaderPackProject>('shader', {
    ...searchModel,
    modLoaders: [ShaderLoaderFilter.optifine, ShaderLoaderFilter.iris],
  })
  const { loadMoreCurseforge, loadingCurseforge, curseforge, curseforgeError, effect: onCurseforgeEffect } = useCurseforgeSearch<ProjectEntry<ModFile>>(CurseforgeBuiltinClassId.shaderPack, searchModel)
  const { filtered, all, loadingCached, effect: localEffect } = useLocalSearch(shaderPacks, searchModel)
  const loading = computed(() => loadingModrinth.value || loadingCached.value || loadingCurseforge.value)
  const { currentView } = searchModel
  const { items: collectionItems, effect: onCollectionsEffect } = useMarketCollectionSearch('shader', searchModel, collections, follows)
  const sortBy = useLocalStorage<LocalSort>('shaderPackSort', '' as LocalSort, { writeDefaults: false })

  const error = computed(() => curseforgeError.value || modrinthError.value)

  function effect() {
    modrinthEffect()
    onCurseforgeEffect()
    localEffect()
    onCollectionsEffect()
    searchModel.effect(() => undefined)
  }

  const merged = useMergedProjects<ShaderPackProject>(
    computed(() => {
      const view = currentView.value
      // local 视图不走合并（见下方 items）：这里返回空源，避免按项目 ID 去重把
      // 复制了原包元数据的译制包并进原包卡片。
      if (view === 'local') {
        return [[], []]
      }
      if (view === 'favorite') {
        return [collectionItems.value, all.value]
      }
      return [
        mergeSorted(
          modrinth.value,
          curseforge.value,
        ),
        all.value,
      ]
    }),
  )

  const mergedItems = useProjectsSort(
    searchModel.keyword,
    merged,
    currentView,
  )

  // 本地光影每个 zip 独立成卡；远程/收藏仍用合并后的列表
  const localItems = useProjectsSort(
    searchModel.keyword,
    filtered,
    currentView,
  )

  const items = computed(() => currentView.value === 'local' ? localItems.value : mergedItems.value)

  function loadMore() {
    loadMoreModrinth()
    loadMoreCurseforge()
  }

  return {
    sortBy,
    error,
    items,
    collectionItems,
    loadMore,
    loading,
    effect,
  }
}
