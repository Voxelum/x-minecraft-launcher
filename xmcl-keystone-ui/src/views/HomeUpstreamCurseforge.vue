<script lang="ts" setup>
import { useService } from '@/composables'
import { getCurseforgeProjectFilesModel, getCurseforgeProjectModel, serverPackVersionLabel, useCurseforgeUpstreamHeader } from '@/composables/curseforge'
import { getCurseforgeChangelogModel } from '@/composables/curseforgeChangelog'
import { useDateString } from '@/composables/date'
import { classifyRendererErrorReason, createFunnelContext, trackFunnelStep } from '@/funnelTelemetry'
import { useDialog } from '@/composables/dialog'
import { kInstance } from '@/composables/instance'
import { kInstances } from '@/composables/instances'
import { AddInstanceDialogKey } from '@/composables/instanceTemplates'
import { InstanceInstallDialog } from '@/composables/instanceUpdate'
import { useNotifier } from '@/composables/notifier'
import { useSWRVModel } from '@/composables/swrv'
import { kSWRVConfig } from '@/composables/swrvConfig'
import { clientCurseforgeV1 } from '@/util/clients'
import { getCurseforgeFileGameVersions, getCursforgeFileModLoaders } from '@/util/curseforge'
import { getErrorMessage } from '@/util/error'
import { injection } from '@/util/inject'
import { getSWRV } from '@/util/swrvGet'
import { ModpackServiceKey } from '@xmcl/runtime-api'
import HomeUpstreamBase from './HomeUpstreamBase.vue'
import { ProjectVersionProps } from './HomeUpstreamVersion.vue'
import type { File as CurseforgeFile } from '@xmcl/curseforge'
import { CurseforgeUpstream } from '@xmcl/instance'
import { throttledRef, useLocalStorage } from '@vueuse/core'

const props = defineProps<{
  id: number
}>()

const { instance } = injection(kInstance)
const upstream = computed(() => instance.value?.upstream as CurseforgeUpstream)
const { selectedInstance } = injection(kInstances)
const router = useRouter()
const { notify } = useNotifier()
const { t } = useI18n()
const isServerTarget = computed(() => instance.value?.instanceType === 'serverInstance')

const { data: project } = useSWRVModel(getCurseforgeProjectModel(computed(() => props.id)))
const { getDateString } = useDateString()
const headerData = useCurseforgeUpstreamHeader(project)
const changelogs = shallowRef({} as Record<string, string>)
const changelogsThrottled = throttledRef(changelogs, 500)

const { data: files, isValidating: loadingFiles } = useSWRVModel(getCurseforgeProjectFilesModel(computed(() => props.id), ref(undefined), ref(undefined)))
const currentVersion = computed(() => {
  const val = upstream.value
  if (!val || val.type !== 'curseforge-modpack') return undefined
  const ver = files.value?.data?.find(v => v.id === val?.fileId)
  if (!ver) return undefined
  const packFile = canonicalServerFile(ver)
  const result: ProjectVersionProps = reactive({
    id: ver.id.toString(),
    name: packFile ? `${ver.displayName} (${packFile.displayName})` : ver.displayName,
    versionType: ver.releaseType === 1 ? 'release' : ver.releaseType === 2 ? 'beta' : 'alpha',
    versionNumber: ver.fileName,
    loaders: getCursforgeFileModLoaders(ver),
    gameVersions: getCurseforgeFileGameVersions(ver),
    datePublished: (ver.fileDate),
    downloads: ver.downloadCount,
    serverPackAvailable: isServerTarget.value ? !!ver.serverPackFileId : undefined,
    versionLabel: serverPackVersionLabel(project.value?.name, ver.displayName),
    changelog: changelogsThrottled.value[ver.id] ?? '',
  })
  return result
})
const limit = ref(10)
const onlyCurrentVersion = useLocalStorage(computed(() => `instanceUpstreamOnlyShowCurrentVersion/${instance.value.path}`), false, { writeDefaults: false })

// CurseForge's file listing omits server-pack entries; a release links its
// server files via serverPackFileId and alternateFileId. For server targets,
// every row names itself "version (server file)": release rows append their
// canonical pack, additional linked files get their own rows (mirroring the
// CurseForge file page). The linked files' metadata is fetched per id.
const serverFileMeta = shallowRef({} as Record<string, CurseforgeFile>)
const serverFileMetaInFlight = new Set<number>()
function validServerFileId(id: number | undefined): id is number {
  return Number.isSafeInteger(id) && !!id && id > 0
}
function linkedServerFileIds(d: CurseforgeFile): number[] {
  if (!isServerTarget.value) return []
  return [...new Set([d.serverPackFileId, d.alternateFileId]
    .filter((id): id is number => validServerFileId(id) && id !== d.id))]
}
const linkedServerFileIdList = computed(() => {
  const ids: number[] = []
  for (const d of files.value?.data || []) ids.push(...linkedServerFileIds(d))
  return ids
})
watch(linkedServerFileIdList, (ids) => {
  for (const fileId of ids) {
    const key = fileId.toString()
    if (serverFileMeta.value[key] || serverFileMetaInFlight.has(fileId)) continue
    serverFileMetaInFlight.add(fileId)
    clientCurseforgeV1.getModFile(props.id, fileId)
      .then((file) => {
        if (file.id === fileId && file.modId === props.id) {
          serverFileMeta.value = { ...serverFileMeta.value, [key]: markRaw(file) }
        }
      })
      .catch(() => undefined)
      .finally(() => serverFileMetaInFlight.delete(fileId))
  }
}, { immediate: true })
/** The release's canonical server-pack file, once its metadata loaded. */
function canonicalServerFile(d: CurseforgeFile): CurseforgeFile | undefined {
  const pack = d.serverPackFileId
  if (!validServerFileId(pack) || pack === d.id) return undefined
  return serverFileMeta.value[pack.toString()]
}
/** The additional linked server file, when it differs from the canonical pack. */
function alternateServerFile(d: CurseforgeFile): CurseforgeFile | undefined {
  const pack = d.serverPackFileId
  const alt = d.alternateFileId
  if (!validServerFileId(pack) || !validServerFileId(alt) || alt === pack || alt === d.id) return undefined
  return serverFileMeta.value[alt.toString()]
}

const items = computed(() => {
  const result = {} as Record<string, ProjectVersionProps[]>

  let all = files.value?.data || []
  if (onlyCurrentVersion.value) {
    all = all.filter(d => d.gameVersions.includes(instance.value.runtime.minecraft))
  }
  for (const d of all.slice(0, limit.value)) {
    const date = getDateString(d.fileDate, { dateStyle: 'long' })
    if (currentVersion.value?.id !== d.id.toString()) {
      if (!result[date]) {
        result[date] = []
      }
      const packFile = canonicalServerFile(d)
      result[date].push(markRaw({
        id: d.id.toString(),
        name: packFile ? `${d.displayName} (${packFile.displayName})` : d.displayName,
        versionType: d?.releaseType === 1 ? 'release' : d?.releaseType === 2 ? 'beta' : 'alpha',
        versionNumber: d.fileName,
        loaders: getCursforgeFileModLoaders(d),
        gameVersions: getCurseforgeFileGameVersions(d),
        datePublished: (d.fileDate),
        downloads: d.downloadCount,
        serverPackAvailable: isServerTarget.value ? !!d.serverPackFileId : undefined,
        versionLabel: serverPackVersionLabel(project.value?.name, d.displayName),
        changelog: changelogsThrottled.value[d.id] || '',
      }))
    }
    // Additional server files linked to the release (beyond the canonical
    // server pack) get their own rows for server targets.
    const extra = alternateServerFile(d)
    if (extra) {
      if (!result[date]) {
        result[date] = []
      }
      result[date].push(markRaw({
        id: extra.id.toString(),
        name: `${d.displayName} (${extra.displayName})`,
        versionType: extra.releaseType === 1 ? 'release' : extra.releaseType === 2 ? 'beta' : 'alpha',
        versionNumber: extra.fileName,
        loaders: getCursforgeFileModLoaders(extra),
        gameVersions: getCurseforgeFileGameVersions(extra),
        datePublished: extra.fileDate,
        downloads: extra.downloadCount,
        serverPackAvailable: true,
        changelog: '',
        isServerFile: true,
        parentFileId: d.id.toString(),
        versionLabel: serverPackVersionLabel(project.value?.name, d.displayName),
      }))
    }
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
  downloadCurseforgeServerPack,
  downloadCurseforgeServerFile,
  installCurseforgeServerPack,
  installCurseforgeServerFile,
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
    const [modpack] = await installModapckFromMarket({
      market: 1,
      file: { fileId: Number(v.id), icon: project.value?.logo.url || '' },
    })
    show({
      type: 'upstream',
      modpack,
      instancePath,
      upstream: {
        type: 'curseforge-modpack',
        modId: Number(props.id),
        fileId: Number(v.id),
      }
    })
  } finally {
    updating.value = false
  }
}

// Dedicated servers update in place through the install window: it diffs
// the downloaded pack against the recorded emitted-file manifest (the same
// replace/keep/remove selection as client instances) and confirm applies it
// via updateServerInstance, including upstream bookkeeping.
async function updateServerVersion(v: ProjectVersionProps) {
  try {
    const modpack = v.isServerFile
      ? await downloadCurseforgeServerFile(Number(props.id), Number(v.id))
      : await downloadCurseforgeServerPack(Number(props.id), Number(v.id))
    show({
      type: 'server-pack',
      instancePath: instance.value.path,
      archive: modpack,
      version: v.versionLabel ?? serverPackVersionLabel(project.value?.name, v.name),
      // Server-file rows track their parent release so the status card and
      // version rows keep matching the release, not the extra upload.
      upstream: { type: 'curseforge-modpack', modId: Number(props.id), fileId: Number(v.parentFileId ?? v.id) },
    })
  } catch (e) {
    notify({ level: 'error', title: t('server.installPack'), body: getErrorMessage(e) })
  }
}

const { show: showAddInstanceDialog } = useDialog(AddInstanceDialogKey)
const duplicating = ref(false)
const onDuplicate = async (v: ProjectVersionProps) => {
  if (isServerTarget.value) {
    // Mirror the store's server install: create a separate server instance
    // for this version instead of opening the client add-instance dialog.
    duplicating.value = true
    try {
      const path = v.isServerFile
        ? await installCurseforgeServerFile(Number(props.id), Number(v.id), Number(v.parentFileId), { version: v.versionLabel ?? serverPackVersionLabel(project.value?.name, v.name) })
        : await installCurseforgeServerPack(Number(props.id), Number(v.id), { version: v.versionLabel ?? serverPackVersionLabel(project.value?.name, v.name) })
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
  const funnelContext = createFunnelContext('market_modpack', 'curseforge')
  const startedAt = Date.now()
  void trackFunnelStep({
    funnel: funnelContext.funnel,
    step: 'download_archive',
    outcome: 'started',
    flowId: funnelContext.flowId,
    source: funnelContext.source,
  })
  try {
    const [modpack] = await installModapckFromMarket({
      market: 1,
      file: { fileId: Number(v.id), icon: project.value?.logo.url || '' },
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
      path: modpack,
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

const config = inject(kSWRVConfig)
const loadChangelog = async (v: ProjectVersionProps) => {
  const changelog = await getSWRV(getCurseforgeChangelogModel(ref(props.id), ref(Number(v.id))), { ...config, dedupingInterval: Infinity }).catch(() => '')
  if (changelog) {
    changelogs.value = {
      ...changelogs.value,
      [v.id]: changelog
    }
  }
}

</script>
<template>
  <HomeUpstreamBase
    :items="items"
    :current-version="currentVersion"
    :header="headerData"
    :duplicating="duplicating"
    v-model:only-current-version="onlyCurrentVersion"
    :updating="updating"
    :loading="loadingFiles"
    @duplicate="onDuplicate"
    @update="onUpdate"
    @changelog="loadChangelog"
  />
</template>
