<script lang="ts" setup>
import { useService } from '@/composables'
import { useLocalStorage } from '@vueuse/core'
import { useDateString } from '@/composables/date'
import { classifyRendererErrorReason, createFunnelContext, trackFunnelStep } from '@/funnelTelemetry'
import { useDialog } from '@/composables/dialog'
import { kInstance } from '@/composables/instance'
import { kInstances } from '@/composables/instances'
import { AddInstanceDialogKey } from '@/composables/instanceTemplates'
import { InstanceInstallDialog } from '@/composables/instanceUpdate'
import { useMarkdown } from '@/composables/markdown'
import { useModrinthHeaderData } from '@/composables/modrinth'
import { getModrinthProjectModel } from '@/composables/modrinthProject'
import { getModrinthVersionModel } from '@/composables/modrinthVersions'
import { useNotifier } from '@/composables/notifier'
import { useSWRVModel } from '@/composables/swrv'
import { getErrorMessage } from '@/util/error'
import { injection } from '@/util/inject'
import { ModpackServiceKey } from '@xmcl/runtime-api'
import HomeUpstreamBase from './HomeUpstreamBase.vue'
import { ProjectVersionProps } from './HomeUpstreamVersion.vue'
import { ModrinthUpstream } from '@xmcl/instance'

const props = defineProps<{
  id: string
}>()

const { instance } = injection(kInstance)
const upstream = computed(() => instance.value?.upstream as ModrinthUpstream)
const { selectedInstance } = injection(kInstances)
const router = useRouter()
const { notify } = useNotifier()
const { t } = useI18n()
const isServerTarget = computed(() => instance.value?.instanceType === 'serverInstance')

const { data: project } = useSWRVModel(getModrinthProjectModel(computed(() => props.id)))
const { getDateString } = useDateString()
const headerData = useModrinthHeaderData(project)
const { data } = useSWRVModel(getModrinthVersionModel(computed(() => props.id), undefined, ref(undefined), ref(undefined)))
const { render } = useMarkdown()
const currentVersion = computed(() => {
  const val = upstream.value
  if (!val || val.type !== 'modrinth-modpack') return undefined
  const ver = data.value?.find(v => v.id === val?.versionId)
  if (!ver) return undefined
  const result: ProjectVersionProps = {
    id: ver.id,
    name: ver.name,
    versionType: ver.version_type as any,
    versionNumber: ver.version_number,
    loaders: ver.loaders,
    gameVersions: ver.game_versions,
    datePublished: (ver.date_published),
    downloads: ver.downloads,
    changelog: ver.changelog ? render(ver.changelog) : '',
  }
  return result
})
const limit = ref(10)
const onlyCurrentVersion = useLocalStorage(computed(() => `instanceUpstreamOnlyShowCurrentVersion/${instance.value.path}`), false, { writeDefaults: false })
const items = computed(() => {
  const result = {} as Record<string, ProjectVersionProps[]>

  let all = data.value || []
  if (onlyCurrentVersion.value) {
    all = all.filter(d => d.game_versions.includes(instance.value.runtime.minecraft))
  }
  for (const d of all.slice(0, limit.value)) {
    if (d.id === currentVersion.value?.id) continue
    const date = getDateString(d.date_published, { dateStyle: 'long' })
    if (!result[date]) {
      result[date] = []
    }
    result[date].push(markRaw({
      id: d.id,
      name: d.name,
      versionType: d.version_type as any,
      versionNumber: d.version_number,
      loaders: d.loaders,
      gameVersions: d.game_versions,
      datePublished: (d.date_published),
      downloads: d.downloads,
      changelog: d.changelog ? render(d.changelog) : '',
    }))
  }

  return result
})

const state = inject('scroll', {
  bottom: false,
})

watch(computed(() => state.bottom), (reached) => {
  if (reached) {
    limit.value += 10
  }
})

const { show } = useDialog(InstanceInstallDialog)
const {
  installModapckFromMarket,
  installModrinthServerPack,
} = useService(ModpackServiceKey)
const updating = ref(false)
async function onUpdate(v: ProjectVersionProps) {
  updating.value = true

  try {
    if (isServerTarget.value) {
      await updateServerVersion(v)
      return
    }
    const instancePath = instance.value.path
    const [result] = await installModapckFromMarket({
      market: 0,
      version: { versionId: v.id, icon: project.value?.icon_url },
    })
    show({
      type: 'upstream',
      modpack: result,
      instancePath,
      upstream: {
        type: 'modrinth-modpack',
        versionId: v.id,
        projectId: props.id,
      }
    })
  } finally {
    updating.value = false
  }
}

// Dedicated servers update in place through the install window: it diffs
// the downloaded mrpack against the recorded emitted-file manifest (the same
// replace/keep/remove selection as client instances) and confirm applies it
// via updateServerInstance, including upstream bookkeeping.
async function updateServerVersion(v: ProjectVersionProps) {
  try {
    const [modpack] = await installModapckFromMarket({
      market: 0,
      version: { versionId: v.id, icon: project.value?.icon_url },
    })
    show({
      type: 'server-pack',
      instancePath: instance.value.path,
      archive: modpack,
      modrinth: true,
      upstream: { type: 'modrinth-modpack', projectId: props.id, versionId: v.id },
    })
  } catch (e) {
    notify({ level: 'error', title: t('server.installPack'), body: getErrorMessage(e) })
  }
}

const { show: showAddInstanceDialog } = useDialog(AddInstanceDialogKey)
const duplicating = ref(false)
async function onDuplicate(v: ProjectVersionProps) {
  if (isServerTarget.value) {
    // Mirror the store's server install: create a separate server instance
    // for this version instead of opening the client add-instance dialog.
    duplicating.value = true
    try {
      const path = await installModrinthServerPack(props.id, v.id)
      selectedInstance.value = path
      await router.push('/server-instance')
    } catch (e) {
      notify({ level: 'error', title: t('server.installPack'), body: getErrorMessage(e) })
    } finally {
      duplicating.value = false
    }
    return
  }
  duplicating.value = true
  const funnelContext = createFunnelContext('market_modpack', 'modrinth')
  const startedAt = Date.now()
  void trackFunnelStep({
    funnel: funnelContext.funnel,
    step: 'download_archive',
    outcome: 'started',
    flowId: funnelContext.flowId,
    source: funnelContext.source,
  })
  try {
    const [result] = await installModapckFromMarket({
      market: 0,
      version: { versionId: v.id, icon: project.value?.icon_url },
    })
    void trackFunnelStep({
      funnel: funnelContext.funnel,
      step: 'download_archive',
      outcome: 'succeeded',
      flowId: funnelContext.flowId,
      source: funnelContext.source,
      durationMs: Date.now() - startedAt,
    })
    showAddInstanceDialog({
      format: 'modpack',
      path: result,
      funnelContext,
    })
  } catch (e) {
    const reason = classifyRendererErrorReason(e)
    void trackFunnelStep({
      funnel: funnelContext.funnel,
      step: 'download_archive',
      outcome: reason === 'cancelled' ? 'cancelled' : 'failed',
      flowId: funnelContext.flowId,
      source: funnelContext.source,
      reason,
      durationMs: Date.now() - startedAt,
    })
    throw e
  } finally {
    duplicating.value = false
  }
}

</script>
<template>
  <HomeUpstreamBase
    :items="items"
    :current-version="currentVersion"
    :header="headerData"
    :updating="updating"
    :duplicating="duplicating"
    v-model:only-current-version="onlyCurrentVersion"
    @update="onUpdate"
    @duplicate="onDuplicate"
  />
</template>
