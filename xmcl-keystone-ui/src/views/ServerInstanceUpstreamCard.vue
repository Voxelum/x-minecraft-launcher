<template>
  <v-card
    v-if="status"
    class="server-upstream-card pa-4"
    data-testid="server-upstream-card"
    :color="cardColor"
    :style="{ 'backdrop-filter': `blur(${blurCard}px)` }"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex min-w-0 items-center gap-2">
        <v-icon size="20" color="primary">
          {{ status === 'outdated' ? 'update' : 'check_circle' }}
        </v-icon>
        <div class="min-w-0 ml-2">
          <div class="truncate">{{ statusText }}</div>
          <!-- Mirror the Java update dialog: the pack version pair reads
               current -> newest in mono, newest in the primary color. -->
          <div
            v-if="status === 'outdated' && installedVersionName"
            class="mt-0.5 flex min-w-0 items-center gap-1 font-mono text-xs"
          >
            <span class="truncate text-medium-emphasis">{{ installedVersionName }}</span>
            <v-icon aria-hidden="true" class="shrink-0" color="primary" size="14">
              arrow_forward
            </v-icon>
            <span class="truncate text-primary">{{ latestVersionName }}</span>
          </div>
        </div>
      </div>
      <v-btn
        v-if="status === 'outdated'"
        color="primary"
        data-testid="server-upstream-card-open"
        size="small"
        variant="tonal"
        @click="router.push('/server-upstream')"
      >
        {{ t('server.viewVersions') }}
      </v-btn>
    </div>
  </v-card>
</template>

<script lang="ts" setup>
import { getCurseforgeProjectFilesModel } from '@/composables/curseforge'
import { kInstance } from '@/composables/instance'
import { getModrinthVersionModel } from '@/composables/modrinthVersions'
import { useSWRVModel } from '@/composables/swrv'
import { kTheme } from '@/composables/theme'
import { injection } from '@/util/inject'

const router = useRouter()
const { t } = useI18n()
const { instance } = injection(kInstance)
const { cardColor, blurCard } = injection(kTheme)
const upstream = computed(() => instance.value.upstream)

// Market data behind the update check. CurseForge releases carry the
// server-pack availability per file, so versions without server files are
// skipped; Modrinth mrpacks are server-compatible by construction and only
// recency matters there.
const curseforgeFiles = useSWRVModel(
  getCurseforgeProjectFilesModel(
    computed(() => (upstream.value?.type === 'curseforge-modpack' ? upstream.value.modId : -1)),
    ref(undefined),
    ref(undefined),
  ),
)
const modrinthVersions = useSWRVModel(
  getModrinthVersionModel(
    computed(() => (upstream.value?.type === 'modrinth-modpack' ? upstream.value.projectId : '')),
    undefined,
    ref(undefined),
    ref(undefined),
  ),
)

const latest = computed(() => {
  const up = upstream.value
  if (up?.type === 'curseforge-modpack') {
    const files = (curseforgeFiles.data.value?.data || []).filter((f) => f.serverPackFileId)
    let best: (typeof files)[number] | undefined
    for (const f of files) {
      if (!best || new Date(f.fileDate).getTime() > new Date(best.fileDate).getTime()) best = f
    }
    return best ? { id: best.id.toString(), name: best.displayName } : undefined
  }
  if (up?.type === 'modrinth-modpack') {
    const versions = modrinthVersions.data.value || []
    let best: (typeof versions)[number] | undefined
    for (const v of versions) {
      if (!best || new Date(v.date_published).getTime() > new Date(best.date_published).getTime())
        best = v
    }
    return best ? { id: best.id, name: best.name } : undefined
  }
  return undefined
})

const installedId = computed(() => {
  const up = upstream.value
  if (up?.type === 'curseforge-modpack') return up.fileId.toString()
  if (up?.type === 'modrinth-modpack') return up.versionId
  return undefined
})

const status = computed<'uptodate' | 'outdated' | undefined>(() => {
  if (!installedId.value || !latest.value) return undefined
  return latest.value.id === installedId.value ? 'uptodate' : 'outdated'
})

const statusText = computed(() => {
  if (status.value === 'uptodate') return t('server.upstreamStatusUpToDate')
  return t('server.upstreamStatusUpdateAvailable')
})

// The installed pack version label, resolved from the same market data that
// feeds `latest`; the arrow line stays hidden until it arrives.
const installedVersionName = computed(() => {
  const up = upstream.value
  if (up?.type === 'curseforge-modpack') {
    const files = curseforgeFiles.data.value?.data || []
    const installed = files.find((f) => f.id.toString() === up.fileId.toString())
    return installed?.displayName
  }
  if (up?.type === 'modrinth-modpack') {
    const versions = modrinthVersions.data.value || []
    return versions.find((v) => v.id === up.versionId)?.name
  }
  return undefined
})
const latestVersionName = computed(() => latest.value?.name)
</script>
