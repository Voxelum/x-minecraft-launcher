<template>
  <v-dialog
    :model-value="modelValue"
    max-width="850"
    content-class="elevation-0"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="bp-subpage-card !m-0 !p-6 max-h-[85vh] flex flex-col overflow-hidden">
      <div class="flex items-center justify-between pb-4 border-b border-[var(--color-border)]">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center">
            <v-icon color="primary" size="24">palette</v-icon>
          </div>
          <div>
            <h2 class="text-xl font-bold">{{ t('resourcepack.name', 2) }}</h2>
            <div class="text-xs text-white/60">
              {{ t('bigPicture.resourcePacksSummary', { enabled: enabledPacks.length, total: allPacks.length }) }}
            </div>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <v-btn
            color="primary"
            variant="tonal"
            prepend-icon="shopping_bag"
            class="rounded-xl font-semibold"
            data-gamepad-focusable
            @click="onBrowseMore"
          >
            {{ t('bigPicture.discover') }}
          </v-btn>
          <v-btn
            icon="close"
            variant="text"
            size="small"
            :aria-label="t('shared.close')"
            data-gamepad-focusable
            @click="$emit('update:modelValue', false)"
          />
        </div>
      </div>

      <div class="flex-1 overflow-y-auto py-3 custom-scrollbar flex flex-col gap-2">
        <div v-if="refreshing && allPacks.length === 0" class="flex justify-center py-12">
          <v-progress-circular indeterminate color="primary" />
        </div>

        <div
          v-else-if="allPacks.length === 0"
          class="flex flex-col items-center justify-center py-14 text-center text-white/50 gap-2"
        >
          <v-icon size="44" class="opacity-50">palette</v-icon>
          <div class="text-sm font-bold text-white/70">{{ t('bigPicture.resourcePacksEmpty') }}</div>
        </div>

        <template v-else>
          <template v-if="enabledPacks.length > 0">
            <div class="text-xs font-bold uppercase tracking-wider text-primary px-1 pt-1">
              {{ t('bigPicture.enabledPacks') }} ({{ enabledPacks.length }})
            </div>
            <div
              v-for="(pack, idx) in enabledPacks"
              :key="pack.id"
              class="bp-setting-row !py-3 !px-4 !border-primary/40 !bg-primary/10"
              tabindex="0"
              role="checkbox"
              aria-checked="true"
              data-gamepad-focusable
              @click="onDisablePack(pack)"
              @keydown.enter.prevent="onDisablePack(pack)"
              @keydown.space.prevent="onDisablePack(pack)"
            >
              <div class="flex items-center gap-3 min-w-0 flex-1">
                <img
                  :src="pack.icon || BuiltinImages.unknownServer"
                  class="w-10 h-10 rounded-lg object-cover bg-black/30 shrink-0"
                  alt=""
                />
                <div class="min-w-0 flex-1">
                  <div class="text-sm font-bold text-white truncate">{{ pack.name || pack.fileName }}</div>
                  <div class="text-xs text-white/50 truncate">{{ pack.fileName }}</div>
                </div>
              </div>

              <div class="flex items-center gap-1 shrink-0" @click.stop>
                <v-btn
                  v-if="idx > 0"
                  icon="arrow_upward"
                  size="x-small"
                  variant="text"
                  data-gamepad-focusable
                  @click="onMovePack(idx, idx - 1)"
                />
                <v-btn
                  v-if="idx < enabledPacks.length - 1"
                  icon="arrow_downward"
                  size="x-small"
                  variant="text"
                  data-gamepad-focusable
                  @click="onMovePack(idx, idx + 1)"
                />
                <v-switch
                  :model-value="true"
                  color="primary"
                  hide-details
                  density="compact"
                  inset
                  data-gamepad-skip
                  tabindex="-1"
                  @update:model-value="onDisablePack(pack)"
                />
              </div>
            </div>
          </template>

          <template v-if="disabledPacks.length > 0">
            <div class="text-xs font-bold uppercase tracking-wider text-white/50 px-1 pt-2">
              {{ t('bigPicture.availablePacks') }} ({{ disabledPacks.length }})
            </div>
            <div
              v-for="pack in disabledPacks"
              :key="pack.id"
              class="bp-setting-row !py-3 !px-4"
              tabindex="0"
              role="checkbox"
              aria-checked="false"
              data-gamepad-focusable
              @click="onEnablePack(pack)"
              @keydown.enter.prevent="onEnablePack(pack)"
              @keydown.space.prevent="onEnablePack(pack)"
            >
              <div class="flex items-center gap-3 min-w-0 flex-1">
                <img
                  :src="pack.icon || BuiltinImages.unknownServer"
                  class="w-10 h-10 rounded-lg object-cover bg-black/30 shrink-0"
                  alt=""
                />
                <div class="min-w-0 flex-1">
                  <div class="text-sm font-bold text-white truncate">{{ pack.name || pack.fileName }}</div>
                  <div class="text-xs text-white/50 truncate">{{ pack.fileName }}</div>
                </div>
              </div>

              <v-switch
                :model-value="false"
                color="primary"
                hide-details
                density="compact"
                inset
                data-gamepad-skip
                tabindex="-1"
                @click.stop
                @update:model-value="onEnablePack(pack)"
              />
            </div>
          </template>
        </template>
      </div>
    </div>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  kInstanceResourcePacks,
  type InstanceResourcePack,
} from '@/composables/instanceResourcePack'
import { useBigPicture } from '@/composables/bigPicture'
import { injection } from '@/util/inject'
import { BuiltinImages } from '@/constant'

withDefaults(
  defineProps<{
    modelValue?: boolean
  }>(),
  {
    modelValue: false,
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', val: boolean): void
  (e: 'browse-market'): void
}>()

const { t } = useI18n()
const { playSound } = useBigPicture()
const { enabled, disabled, enable, disable, insert, refreshing } =
  injection(kInstanceResourcePacks)

const enabledPacks = computed(() =>
  enabled.value.filter((p) => p.id !== 'vanilla' && p.id !== 'fabric' && p.id !== 'mod_resources'),
)
const disabledPacks = computed(() => disabled.value)
const allPacks = computed(() => [...enabledPacks.value, ...disabledPacks.value])

function onEnablePack(pack: InstanceResourcePack) {
  playSound('confirm')
  void enable([pack])
}

function onDisablePack(pack: InstanceResourcePack) {
  playSound('back')
  void disable([pack])
}

function onMovePack(fromIdx: number, toIdx: number) {
  const realFrom = enabled.value.findIndex((p) => p.id === enabledPacks.value[fromIdx]?.id)
  const realTo = enabled.value.findIndex((p) => p.id === enabledPacks.value[toIdx]?.id)
  if (realFrom >= 0 && realTo >= 0) {
    playSound('navigate')
    void insert(realFrom, realTo)
  }
}

function onBrowseMore() {
  playSound('confirm')
  emit('update:modelValue', false)
  emit('browse-market')
}
</script>
