<template>
  <HomeUpstreamCurseforge
    v-if="upstream?.type === 'curseforge-modpack'"
    :id="upstream.modId"
  />
  <HomeUpstreamModrinth
    v-else-if="upstream?.type === 'modrinth-modpack'"
    :id="upstream.projectId"
  />
</template>

<script lang="ts" setup>
import { kInstance } from '@/composables/instance'
import { injection } from '@/util/inject'
import HomeUpstreamCurseforge from './HomeUpstreamCurseforge.vue'
import HomeUpstreamModrinth from './HomeUpstreamModrinth.vue'

// The upstream version list of a dedicated server -- the server-instance
// counterpart of the overview section client instances get. HomeLayout
// redirects client instances parked on this route, so the adapters only
// ever see a server target.
const { instance } = injection(kInstance)
const upstream = computed(() => instance.value.upstream)
</script>
