<template>
  <v-dialog v-model="isShown" :width="javaIssue ? 580 : 380">
    <v-card class="launch-status-card visible-scroll flex max-h-full flex-col overflow-y-auto">
      <v-card-title v-if="exiting || javaIssue" class="flex shrink-0 items-center gap-3">
        <div
          class="surface-rounded-item flex h-10 w-10 shrink-0 items-center justify-center"
          :class="javaIssue ? 'bg-warning/15 text-warning' : 'bg-error/15 text-error'"
        >
          <v-icon size="24">{{ javaIssue ? 'warning' : 'logout' }}</v-icon>
        </div>
        <span class="min-w-0 whitespace-normal text-base font-bold">
          {{ exiting ? t('launchStatus.exit') : javaHints[0] }}
        </span>
      </v-card-title>

      <v-card-text v-if="javaIssue && javaHints[1]" class="shrink-0 text-sm opacity-80">
        {{ javaHints[1] }}
      </v-card-text>

      <div
        v-if="!javaIssue && (launching || !windowReady)"
        class="flex shrink-0 flex-col items-center gap-4 px-5 py-6 text-center"
      >
        <div class="relative flex items-center justify-center">
          <v-progress-circular color="primary" :size="64" :width="4" indeterminate />
          <v-icon class="absolute" color="primary" size="28">sports_esports</v-icon>
        </div>
        <div class="flex flex-col items-center gap-1">
          <VTypical class="blink text-base font-semibold" :steps="launchingSteps" />
          <div v-if="hint" class="text-sm opacity-65">
            {{ hint }}
          </div>
        </div>
      </div>

      <v-alert
        v-if="showElyByWarning && !javaIssue"
        type="warning"
        variant="tonal"
        density="compact"
        class="surface-rounded-item mx-4 mb-2 shrink-0"
      >
        <div class="text-sm">
          {{ t('launchStatus.elyByWarning') }}
        </div>
      </v-alert>

      <v-card-actions
        v-if="exiting || javaIssue || refreshUserTimeout || authLibTimeout"
        class="flex shrink-0 flex-wrap justify-end gap-2"
      >
        <v-btn
          v-if="exiting || javaIssue"
          class="mr-auto"
          @click="onCancel"
          variant="text"
          rounded="pill"
        >
          {{ t('shared.cancel') }}
        </v-btn>

        <v-btn v-if="exiting" color="error" @click="onKill" variant="text" rounded="pill">
          <v-icon start> exit_to_app </v-icon>
          {{ t('shared.yes') }}
        </v-btn>

        <v-btn v-if="exiting" color="error" @click="onForceKill" variant="tonal" rounded="pill">
          <v-icon start> dangerous </v-icon>
          {{ t('launch.forceKill') }}
        </v-btn>

        <template v-if="javaIssue && !selected">
          <v-btn
            v-if="javaIssue !== 'missing'"
            color="warning"
            :loading="selected"
            @click="onLaunchAnyway"
            variant="text"
            rounded="pill"
          >
            <v-icon start> play_arrow </v-icon>
            {{ t('launch.launchAnyway') }}
          </v-btn>

          <v-btn
            v-if="status?.preferredJava"
            color="primary"
            :loading="selected"
            @click="selectLocalJava"
            variant="elevated"
            rounded="pill"
          >
            <v-icon start> play_arrow </v-icon>
            {{
              t('HomeJavaIssueDialog.optionSwitch.name', {
                version: status?.javaVersion
                  ? status?.javaVersion.majorVersion
                  : status?.javaVersion
                    ? status?.javaVersion.majorVersion
                    : '',
              })
            }}
          </v-btn>
        </template>

        <v-btn
          v-if="refreshUserTimeout"
          color="primary"
          @click="skipRefresh()"
          variant="text"
          rounded="pill"
        >
          <v-icon> skip_next </v-icon>
          {{ t('shared.skipForNow') }}
        </v-btn>

        <v-btn
          v-if="authLibTimeout"
          color="primary"
          @click="skipAuthLib()"
          variant="text"
          rounded="pill"
        >
          {{ t('shared.skipForNow') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script lang="ts" setup>
import VTypical from '@/components/VTyping.vue'
import { useService } from '@/composables'
import { kInstance } from '@/composables/instance'
import { kInstanceJava } from '@/composables/instanceJava'
import { kInstanceLaunch } from '@/composables/instanceLaunch'
import { injection } from '@/util/inject'
import { InstanceServiceKey } from '@xmcl/runtime-api'
import { useDialog } from '../composables/dialog'
import { LaunchStatusDialogKey } from '../composables/launch'
import { kInstanceJavaDiagnose, type InstanceJavaIssue } from '@/composables/instanceJavaDiagnose'
import { kUserContext } from '@/composables/user'
import { kSettingsState } from '@/composables/setting'
import { getInstanceFunnelFlow, trackFunnelStep, trackRendererTelemetryEvent, type FunnelContext } from '@/funnelTelemetry'

const { t } = useI18n()
const { launching, windowReady, kill, launchingStatus, launch, skipRefresh, skipAuthLib } =
  injection(kInstanceLaunch)
const { bypass } = injection(kInstanceJavaDiagnose)
const { userProfile } = injection(kUserContext)
const { state: settings } = injection(kSettingsState)
const { instance } = injection(kInstance)

const exiting = ref(false)
const selected = ref(false)
const javaIssue = ref<InstanceJavaIssue | undefined>()
const dialogFunnelContext = ref<FunnelContext | undefined>()
const dialogInstancePath = ref<string | undefined>()
let javaChoiceRecorded = false

const isElyBy = computed(() => userProfile.value.authority.indexOf('authserver.ely.by') !== -1)
const disableElyByAuthlib = computed(
  () => instance.value.disableElybyAuthlib ?? settings.value?.globalDisableElyByAuthlib ?? false,
)
const showElyByWarning = computed(
  () => isElyBy.value && !disableElyByAuthlib.value && launching.value,
)

const { isShown, show, hide } = useDialog(
  LaunchStatusDialogKey,
  (param) => {
    exiting.value = !!param?.isKill
    javaIssue.value = param?.javaIssue
    dialogFunnelContext.value = param?.funnelContext
    dialogInstancePath.value = param?.instancePath
    javaChoiceRecorded = false
  },
  () => {
    if (javaIssue.value && !javaChoiceRecorded) {
      emitJavaIssueChoice('cancel')
    }
    exiting.value = false
    selected.value = false
    refreshUserTimeout.value = false
    authLibTimeout.value = false
    javaIssue.value = undefined
    dialogFunnelContext.value = undefined
    dialogInstancePath.value = undefined
    javaChoiceRecorded = false
  },
)

const { path } = injection(kInstance)
const { editInstance } = useService(InstanceServiceKey)
const emitJavaIssueChoice = (choice: 'select-local-java' | 'launch-anyway' | 'cancel') => {
  if (!javaIssue.value || javaChoiceRecorded) return
  javaChoiceRecorded = true
  const flow = dialogFunnelContext.value ?? getInstanceFunnelFlow(dialogInstancePath.value ?? path.value)
  void trackRendererTelemetryEvent('launch-blocked', {
    reason: `java-${javaIssue.value}`,
    choice,
    ...(flow ? { funnel: flow.funnel, flowId: flow.flowId } : {}),
  })
  void trackFunnelStep({
    funnel: flow?.funnel ?? 'direct_play',
    step: 'launch_preflight',
    outcome: choice === 'cancel' ? 'cancelled' : 'succeeded',
    flowId: flow?.flowId,
    source: flow?.source,
    reason: `java-${javaIssue.value}-${choice}`,
  })
}
async function selectLocalJava() {
  const flow = dialogFunnelContext.value
  emitJavaIssueChoice('select-local-java')
  selected.value = true
  if (status.value?.preferredJava) {
    const javaPath = status.value.preferredJava.path
    await editInstance({ instancePath: dialogInstancePath.value ?? path.value, java: javaPath })
    await launch('client', {
      java: javaPath,
    }, undefined, flow)
  }
}

const refreshUserTimeout = ref(false)
const authLibTimeout = ref(false)
watch(launchingStatus, (newStat) => {
  if (newStat === 'refreshing-user') {
    setTimeout(() => {
      if (launchingStatus.value === 'refreshing-user') {
        refreshUserTimeout.value = true
      }
    }, 5000)
  } else {
    refreshUserTimeout.value = false
  }
  if (newStat === 'preparing-authlib') {
    setTimeout(() => {
      if (launchingStatus.value === 'preparing-authlib') {
        authLibTimeout.value = true
      }
    }, 5000)
  } else {
    authLibTimeout.value = false
  }
})

const hint = computed(() =>
  launchingStatus.value === 'preparing-authlib'
    ? t('launchStatus.injectingAuthLib')
    : launchingStatus.value === 'checking-java-update'
      ? t('launchStatus.checkingJavaUpdate')
      : launchingStatus.value === 'confirming-java-update'
        ? t('launchStatus.confirmingJavaUpdate')
        : launchingStatus.value === 'confirming-sandbox-fallback'
          ? t('launchStatus.confirmingSandboxFallback')
          : launchingStatus.value === 'updating-java'
          ? t('launchStatus.updatingJava')
          : launchingStatus.value === 'assigning-memory'
            ? t('launchStatus.assigningMemory')
            : launchingStatus.value === 'refreshing-user'
              ? t('launchStatus.refreshingUser')
              : launchingStatus.value === 'spawning-process'
                ? t('launchStatus.spawningProcess')
                : '',
)

const { status } = injection(kInstanceJava)
const javaHints = computed(() => {
  const type = javaIssue.value
  if (!type) {
    return []
  }

  const stat = status.value
  if (!stat) {
    return []
  }

  if (type === 'invalid') {
    return [t('diagnosis.invalidJava.name')]
  }
  if (type === 'incompatible') {
    return [
      t('HomeJavaIssueDialog.incompatibleJava', {
        javaVersion: stat.java?.version ?? stat.javaPath ?? '',
      }),
      t('diagnosis.incompatibleJava.name', {
        version: stat.preference.requirement,
        javaVersion: stat.java?.version || '',
      }),
    ]
  }
  if (type === 'missing') {
    return [t('HomeJavaIssueDialog.missingJava'), t('HomeJavaIssueDialog.missingJavaHint')]
  }
  return []
})

const launchingSteps = computed(() => [
  t('launchStatus.launching'),
  4000,
  t('launchStatus.launchingSlow'),
])

const onKill = () => {
  kill()
  hide()
}
const onForceKill = () => {
  // gh #1395 — force-terminate the JVM process tree when graceful kill fails.
  kill('client', true)
  hide()
}
const onCancel = () => {
  emitJavaIssueChoice('cancel')
  hide()
}

watch(windowReady, (ready) => {
  if (ready && isShown.value) {
    hide()
  }
})

// Safety net: a late show can land with every content block hidden — e.g.
// after the selection moved to an instance whose process list is empty,
// windowReady is vacuously true while nothing is launching. Dismiss instead
// of sitting open on an empty card.
watch(
  [isShown, exiting, javaIssue, refreshUserTimeout, authLibTimeout, launching, windowReady],
  ([shown, ex, ji, rut, alt, lng, wr]) => {
    if (shown && !ex && !ji && !rut && !alt && !lng && wr) hide()
  },
  { immediate: true },
)

function onLaunchAnyway() {
  const flow = dialogFunnelContext.value
  emitJavaIssueChoice('launch-anyway')
  selected.value = true
  launch('client', undefined, undefined, flow)
  bypass()
}
</script>

<style scoped>
.blink::after {
  content: '|';
  animation: blink 1s infinite step-start;
}

@keyframes blink {
  50% {
    opacity: 0;
  }
}
</style>
