<template>
  <v-menu
    :key="generation"
    v-model="shown"
    :target="[x, y]"
    :offset="0"
    absolute
    eager
    z-index="300"
    transition="fade-transition"
    :open-delay="0"
    :close-delay="0"
    class="app-context-menu"
  >
    <v-list density="compact">
      <template
        v-for="(item, index) in items"
        :key="item.text"
      >
        <v-menu
          v-if="item.children"
          location="end"
          :offset="0"
          open-on-hover
          transition="fade-transition"
          :open-delay="0"
          :close-delay="100"
        >
          <template #activator="{ props }">
            <v-list-item
              class="min-w-40"
              :title="item.text"
              v-bind="props"
              @click="item.onClick"
            >
              <template
                v-if="item.icon"
                #prepend
              >
                <v-icon
                  :size="item.icon === 'xmcl:curseforge' ? 22 : undefined"
                  :color="item.color || ''"
                >
                  {{ item.icon }}
                </v-icon>
              </template>
              <template #append>
                <v-icon size="small">{{ submenuIcon }}</v-icon>
              </template>
            </v-list-item>
          </template>

          <v-list
            density="compact"
            :color="isDark ? 'secondary' : ''"
          >
            <v-list-item
              v-for="child in item.children"
              :key="child.text"
              :title="child.text"
              class="min-w-40"
              @click="child.onClick(); shown = false"
            >
              <template
                v-if="child.icon"
                #prepend
              >
                <v-icon
                  :size="child.icon === 'xmcl:curseforge' ? 22 : undefined"
                  :color="child.color || ''"
                >
                  {{ child.icon }}
                </v-icon>
              </template>
            </v-list-item>
          </v-list>
        </v-menu>

        <v-list-item
          v-else
          class="min-w-40"
          :title="item.text"
          @click="item.onClick"
        >
          <template
            v-if="item.icon"
            #prepend
          >
            <v-icon
              :size="item.icon === 'xmcl:curseforge' ? 22 : undefined"
              :color="item.color || ''"
            >
              {{ item.icon }}
            </v-icon>
          </template>
        </v-list-item>
        <v-divider
          v-if="index !== items.length - 1 && showDividerAfter(index)"
        />
      </template>
    </v-list>
  </v-menu>
</template>

<script lang=ts setup>
import { injection } from '@/util/inject';
import { useContextMenuData } from '../composables/contextMenu'
import { kTheme } from '@/composables/theme';
import { useRtl } from 'vuetify'

const { isDark } = injection(kTheme)
const { isRtl } = useRtl()
const submenuIcon = computed(() => isRtl.value ? 'arrow_left' : 'arrow_right')

const { x, y, items, shown, generation } = useContextMenuData()

// When at least one item declares a section, only render a divider between
// items belonging to different sections. Otherwise fall back to the legacy
// behavior of a divider between every item.
const hasSections = computed(() => items.value.some((i) => i.section !== undefined))
function showDividerAfter(index: number) {
  if (!hasSections.value) return true
  return items.value[index].section !== items.value[index + 1].section
}

document.addEventListener('keyup', (e) => {
  if (e.key === 'Escape' && shown.value) {
    shown.value = false
    e.preventDefault()
    e.stopPropagation()
  }
}, { capture: true })
</script>

<style>
/*
  Speed up the fade-transition globally for snappier context menus.
  v-menu teleports its content out of this component, so a non-scoped
  selector is required. The Vue transition classes are applied to
  .v-overlay__content for menus.
 */
.v-menu > .v-overlay__content.fade-transition-enter-active,
.v-menu > .v-overlay__content.fade-transition-leave-active {
  transition-duration: 80ms !important;
}
</style>

