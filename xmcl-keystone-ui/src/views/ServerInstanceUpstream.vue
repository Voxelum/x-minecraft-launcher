<template>
  <!-- Same content container as the dedicated-server console page so the
       list keeps the page family spacing (top gap below the sticky tab
       bar, capped width, bottom breathing room). -->
  <main class="mx-auto w-full max-w-[88rem] px-4 pb-8 pt-3">
    <HomeUpstreamCurseforge
      v-if="upstream?.type === 'curseforge-modpack'"
      :id="upstream.modId"
    />
    <HomeUpstreamModrinth
      v-else-if="upstream?.type === 'modrinth-modpack'"
      :id="upstream.projectId"
    />
  </main>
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
