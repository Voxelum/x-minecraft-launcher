<template>
  <div class="log-view-container flex flex-col h-full">
    <div class="log-toolbar flex items-center gap-2 p-2 flex-shrink-0 flex-grow-0">
      <v-text-field
        v-model="searchText"
        :placeholder="t('logView.searchPlaceholder')"
        density="compact"
        hide-details
        variant="outlined"
        clearable
        prepend-inner-icon="search"
        class="max-w-xs"
      />
    </div>
    <div
      ref="scroller"
      class="visible-scroll rounded p-2 text-sm flex-grow overflow-auto"
      @wheel="onWheel"
    >
      <div
        ref="container"
        :style="{
          height: preload ? undefined : `${totalHeight}px`,
          position: 'relative',
          width: '100%',
          marginTop: preload ? undefined : `${-offsetTop}px`,
        }"
      >
        <div
          v-for="row in rows"
          :key="preload ? row.index : displayLogs[row.index].raw + row.index"
          :ref="preload ? undefined : measureElement"
          :data-index="row.index"
          :style="
            preload
              ? undefined
              : {
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${row.start}px)`,
                }
          "
        >
          <div :class="levelClasses[displayLogs[row.index].level]" class="log-record">
            <div>
              <span class="level">{{
                levelText[displayLogs[row.index].level]
                  ? levelText[displayLogs[row.index].level]
                  : displayLogs[row.index].level.toUpperCase()
              }}</span>
              <span v-if="displayLogs[row.index].date" class="date">{{
                displayLogs[row.index].date
              }}</span>
              <span v-if="displayLogs[row.index].source" class="source">{{
                displayLogs[row.index].source
              }}</span>
              <span
                v-if="
                  displayLogs[row.index].groupCount && Number(displayLogs[row.index].groupCount) > 1
                "
                class="group-count"
                >×{{ displayLogs[row.index].groupCount }}</span
              >
            </div>
            <span class="content">{{ displayLogs[row.index].content }}</span>
          </div>
        </div>
      </div>

      <v-fab-transition>
        <v-btn
          v-if="!locked"
          class="z-10 absolute right-6 bottom-4"
          elevation="2"
          color="primary"
          @click="scrollToBottom"
          icon
        >
          <v-icon>arrow_downward</v-icon>
        </v-btn>
      </v-fab-transition>
    </div>
  </div>
</template>
<script lang="ts" setup>
import { injection } from '@/util/inject'
import { LogRecord } from '../util/log'
import { kTheme } from '@/composables/theme'
import { useDebounceFn, useScroll } from '@vueuse/core'
import { VirtualItem, VirtualizerOptions, useVirtualizer } from '@tanstack/vue-virtual'
import { filter as fuzzyFilter } from 'fuzzy'

interface DisplayLogRecord extends LogRecord {
  groupCount?: number
  _contentParts?: string[]
  _rawParts?: string[]
}

const props = defineProps<{
  logs: LogRecord[]
  preload?: boolean
}>()
const { isDark } = injection(kTheme)

const container = ref<HTMLElement>()
const offsetTop = ref(0)
const scroller = ref<HTMLElement>()
const searchText = ref('')

// Debounced search text for filtering
const debouncedSearchText = ref('')
const updateDebouncedSearch = useDebounceFn((val: string) => {
  debouncedSearchText.value = val
}, 200)
watch(searchText, updateDebouncedSearch)

// Filter logs based on search text using fuzzy search
const filteredLogs = computed(() => {
  if (!debouncedSearchText.value) {
    return props.logs
  }
  const results = fuzzyFilter(debouncedSearchText.value, props.logs, {
    extract: (log: LogRecord) => `${log.level} ${log.source} ${log.content}`,
  })
  // eslint-disable-next-line
  return results.filter((r) => r.original != null).map((r) => r.original as LogRecord)
})

// Group consecutive logs with identical metadata (level, date, source) to reduce repetition
const displayLogs = computed<DisplayLogRecord[]>(() => {
  const logs = filteredLogs.value
  if (logs.length === 0) {
    return logs
  }

  const result: DisplayLogRecord[] = []
  let currentGroup: DisplayLogRecord | null = null

  for (const log of logs) {
    if (
      currentGroup &&
      currentGroup.level === log.level &&
      currentGroup.date === log.date &&
      currentGroup.source === log.source
    ) {
      // Same metadata - add to current group
      currentGroup.groupCount = (currentGroup.groupCount || 1) + 1
      // Collect parts in arrays, join later
      if (!currentGroup._contentParts) {
        currentGroup._contentParts = [currentGroup.content]
        currentGroup._rawParts = [currentGroup.raw]
      }
      currentGroup._contentParts.push(log.content)

      currentGroup._rawParts!.push(log.raw)
    } else {
      // Finalize previous group's concatenation if needed
      if (currentGroup && currentGroup._contentParts) {
        currentGroup.content = currentGroup._contentParts.join('\n')
        currentGroup.raw = currentGroup._rawParts!.join('\n')
      }
      // Different metadata - start new group
      currentGroup = { ...log, groupCount: 1 }
      result.push(currentGroup)
    }
  }

  // Finalize last group
  if (currentGroup && currentGroup._contentParts) {
    currentGroup.content = currentGroup._contentParts.join('\n')
    currentGroup.raw = currentGroup._rawParts!.join('\n')
  }

  return result
})

watch(container, (container) => {
  if (container) {
    nextTick().then(() => {
      offsetTop.value = container.offsetTop
    })
  }
})
const virtualizerOptions = computed(
  () =>
    ({
      count: props.preload ? 0 : displayLogs.value.length,
      getScrollElement: () => scroller.value || null,
      estimateSize: () => 56,
      overscan: 10,
      paddingStart: offsetTop.value,
    }) satisfies Partial<VirtualizerOptions<HTMLElement, HTMLElement>>,
)
const totalHeight = computed(() => virtualizer.value.getTotalSize())
const virtualRows = computed(
  () => virtualizer.value.getVirtualItems() as (Omit<VirtualItem, 'key'> & { key: number })[],
)
const rows = computed(() =>
  props.preload ? displayLogs.value.map((_, index) => ({ index, start: 0 })) : virtualRows.value,
)

const measureElement = (el: any) => {
  if (!el) return

  virtualizer.value.measureElement(el)
}

const { arrivedState } = useScroll(scroller)

const virtualizer = useVirtualizer(virtualizerOptions)

const { t } = useI18n()
const levelText: Record<string, string> = reactive({
  info: computed(() => t('logLevel.info')),
  error: computed(() => t('logLevel.error')),
  warn: computed(() => t('logLevel.warning')),
})
const levelClasses: Record<string, string> = reactive({
  info: computed(() => (isDark.value ? 'text-gray-300' : 'text-black-500')),
  warn: computed(() => 'text-orange-600'),
  error: computed(() => 'text-rose-600'),
})

const locked = ref(true)
watch(
  computed(() => arrivedState.bottom),
  (bottom) => {
    if (bottom) {
      locked.value = true
    }
  },
)

watch(
  () => displayLogs.value.length,
  () => {
    if (locked.value) {
      nextTick(() => {
        scrollToBottom()
      })
    }
  },
)

// Follow the end when locked. Watch totalHeight (not displayLogs.length)
// because consecutive identical logs are merged into a single group: a new log
// can grow an existing group's content/height without changing the row count,
// and we still want to track the end in that case.
watch(totalHeight, () => {
  if (locked.value) {
    nextTick(() => {
      scrollToBottom()
    })
  }
})

function onWheel(e: WheelEvent) {
  if (e.deltaY < 0) {
    locked.value = false
  }
}

function scrollToBottom() {
  if (props.preload) {
    scroller.value?.scrollTo({ top: scroller.value.scrollHeight })
  } else {
    virtualizer.value.scrollToIndex(displayLogs.value.length - 1, { align: 'end' })
  }
}
</script>

<style scoped>
.log-view-container {
  @apply relative;
}

.log-toolbar {
  @apply border-b border-gray-600;
}

.level {
  @apply select-none rounded border border-current border-solid p-1 mr-1;
}

.source {
  @apply text-yellow-400 rounded border border-current border-dotted p-1 select-none rounded mr-1;
}

.date {
  @apply p-1 text-gray-400 rounded border border-current border-dashed select-none rounded mr-1;
}

.group-count {
  @apply text-purple-400 font-bold mr-1 select-none;
}

.content {
  @apply whitespace-pre-wrap break-words;
}

.log-record {
  @apply px-2 leading-7 border-l-3 border-current rounded-xl pt-2;
}

.log-record:hover {
  @apply bg-[rgba(255,255,255,0.05)] cursor-text;
}
</style>
