<template>
  <img
    v-if="imgSrc"
    :src="imgSrc"
    :alt="name"
    class="mc-icon-img select-none object-contain"
    :style="{ width: `${size}px`, height: `${size}px` }"
  >
  <!-- Pixel-art Redstone Dust -->
  <svg
    v-else-if="name === 'redstone'"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    fill="none"
    shape-rendering="crispEdges"
  >
    <rect x="6" y="2" width="3" height="2" fill="#ff3b3b" />
    <rect x="4" y="4" width="7" height="2" fill="#ef1c1c" />
    <rect x="2" y="6" width="11" height="3" fill="#dc1414" />
    <rect x="4" y="9" width="9" height="2" fill="#b91c1c" />
    <rect x="6" y="11" width="5" height="2" fill="#991b1b" />
    <rect x="5" y="5" width="2" height="2" fill="#ff9e9e" />
    <rect x="9" y="6" width="2" height="2" fill="#ff6b6b" />
    <rect x="3" y="10" width="2" height="2" fill="#ef4444" />
    <rect x="12" y="4" width="2" height="2" fill="#f87171" />
  </svg>
  <!-- Pixel-art Diamond Sword (PvP) -->
  <svg
    v-else-if="name === 'pvp'"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    fill="none"
    shape-rendering="crispEdges"
  >
    <rect x="12" y="1" width="3" height="3" fill="#67e8f9" />
    <rect x="10" y="3" width="3" height="3" fill="#22d3ee" />
    <rect x="8" y="5" width="3" height="3" fill="#06b6d4" />
    <rect x="6" y="7" width="3" height="3" fill="#0891b2" />
    <rect x="11" y="2" width="1" height="1" fill="#ecfeff" />
    <rect x="9" y="4" width="1" height="1" fill="#cffafe" />
    <rect x="4" y="6" width="2" height="2" fill="#fbbf24" />
    <rect x="8" y="10" width="2" height="2" fill="#fbbf24" />
    <rect x="5" y="8" width="3" height="3" fill="#f59e0b" />
    <rect x="3" y="10" width="2" height="2" fill="#92400e" />
    <rect x="1" y="12" width="3" height="3" fill="#78350f" />
    <rect x="2" y="13" width="1" height="1" fill="#fbbf24" />
  </svg>
  <!-- Pixel-art Brick Block (Builder) -->
  <svg
    v-else-if="name === 'builder'"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    fill="none"
    shape-rendering="crispEdges"
  >
    <rect x="1" y="1" width="14" height="14" fill="#d6d3d1" />
    <rect x="1" y="1" width="6" height="3" fill="#b94a3e" />
    <rect x="8" y="1" width="7" height="3" fill="#a23c31" />
    <rect x="1" y="5" width="3" height="3" fill="#9a342a" />
    <rect x="5" y="5" width="6" height="3" fill="#c25245" />
    <rect x="12" y="5" width="3" height="3" fill="#a23c31" />
    <rect x="1" y="9" width="6" height="3" fill="#b94a3e" />
    <rect x="8" y="9" width="7" height="3" fill="#9a342a" />
    <rect x="1" y="13" width="3" height="2" fill="#c25245" />
    <rect x="5" y="13" width="6" height="2" fill="#a23c31" />
    <rect x="12" y="13" width="3" height="2" fill="#b94a3e" />
  </svg>
  <!-- Pixel-art Command Block / Server -->
  <svg
    v-else-if="name === 'server'"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    fill="none"
    shape-rendering="crispEdges"
  >
    <rect x="1" y="2" width="14" height="5" rx="1" fill="#334155" />
    <rect x="2" y="3" width="12" height="3" fill="#1e293b" />
    <rect x="3" y="4" width="2" height="1" fill="#22c55e" />
    <rect x="6" y="4" width="2" height="1" fill="#38bdf8" />
    <rect x="1" y="9" width="14" height="5" rx="1" fill="#334155" />
    <rect x="2" y="10" width="12" height="3" fill="#1e293b" />
    <rect x="3" y="11" width="2" height="1" fill="#22c55e" />
    <rect x="6" y="11" width="2" height="1" fill="#22c55e" />
  </svg>
  <!-- Modrinth Emblem -->
  <svg
    v-else-if="name === 'modrinth'"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
  >
    <circle cx="12" cy="12" r="10" fill="#1bd96a" fill-opacity="0.18" stroke="#1bd96a" stroke-width="2" />
    <path d="M12 6.5a5.5 5.5 0 1 0 5.3 7l-2.3-.7a3.2 3.2 0 1 1-1.3-3.6l1.7-1.7A5.5 5.5 0 0 0 12 6.5Z" fill="#1bd96a" />
    <path d="M13 11l4-4 1.5 1.5-4 4L13 11Z" fill="#1bd96a" />
  </svg>
  <!-- CurseForge Anvil Flame Emblem -->
  <svg
    v-else-if="name === 'curseforge'"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
  >
    <path d="M4 7h16l-2.5 5H9l-1 3h8l1.5 3H6.5L8 15l-4-8Z" fill="#f97316" />
    <circle cx="15" cy="9.5" r="1.2" fill="#fff7ed" />
  </svg>
  <!-- Full Mode Nether Star -->
  <svg
    v-else-if="name === 'full'"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    fill="none"
    shape-rendering="crispEdges"
  >
    <rect x="7" y="1" width="2" height="14" fill="#34d399" />
    <rect x="1" y="7" width="14" height="2" fill="#34d399" />
    <rect x="4" y="4" width="8" height="8" fill="#6ee7b7" />
    <rect x="6" y="6" width="4" height="4" fill="#ecfdf5" />
  </svg>
  <!-- Fallback Material Icon -->
  <v-icon v-else :size="size">
    {{ fallbackIcon || 'apps' }}
  </v-icon>
</template>

<script lang="ts" setup>
import craftingtableImg from '@/assets/craftingtable.webp'
import forgeImg from '@/assets/forge.webp'
import logoImg from '@/assets/logo.webp'
import minecraftImg from '@/assets/minecraft.webp'
import prismImg from '@/assets/prism.png'

const props = withDefaults(defineProps<{
  name: string
  size?: number
  fallbackIcon?: string
}>(), {
  size: 24,
  fallbackIcon: 'apps',
})

const IMAGE_MAP: Record<string, string> = {
  xmcl: logoImg,
  vanilla: minecraftImg,
  modded: forgeImg,
  modpack: craftingtableImg,
  prism: prismImg,
}

const imgSrc = computed(() => IMAGE_MAP[props.name])
</script>

<style scoped>
.mc-icon-img {
  image-rendering: pixelated;
}
</style>
