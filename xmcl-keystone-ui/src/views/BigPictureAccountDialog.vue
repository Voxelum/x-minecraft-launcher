<template>
  <v-dialog
    v-model="model"
    max-width="580"
    content-class="elevation-0"
    transition="dialog-transition"
  >
    <div
      class="bp-subpage-card !m-0 !p-8 flex flex-col gap-3 max-h-[85vh] overflow-y-auto custom-scrollbar"
    >
      <!-- Header -->
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-3">
          <div class="w-12 h-12 rounded-2xl bg-primary/20 flex items-center justify-center">
            <v-icon size="28" color="primary">manage_accounts</v-icon>
          </div>
          <div>
            <h2 class="text-2xl font-black text-white tracking-wide">
              {{ t('bigPicture.accountSwitcherTitle') }}
            </h2>
            <p class="text-xs text-white/50">
              {{ t('bigPicture.accountSwitcherHint') }}
            </p>
          </div>
        </div>

        <button
          type="button"
          class="w-10 h-10 rounded-full border-0 bg-white/5 hover:bg-white/15 flex items-center justify-center transition-colors text-white/70"
          :aria-label="t('shared.close')"
          data-gamepad-focusable
          @click="model = false"
        >
          <span v-if="gamepadActive" class="bp-glyph bp-glyph--b !mr-0">{{ buttonBLabel }}</span>
          <v-icon v-else size="20">close</v-icon>
        </button>
      </div>

      <v-divider class="my-0" />

      <!-- Account List (sibling buttons so Remove never nests inside Select) -->
      <div class="flex flex-col gap-3">
        <div
          v-for="entry in accountEntries"
          :key="entry.key"
          class="flex items-center justify-between gap-2 p-2 rounded-2xl border-2 transition-all"
          :class="
            entry.isCurrent
              ? 'bg-primary/20 border-primary shadow-lg shadow-primary/10'
              : 'bg-white/5 border-transparent hover:bg-white/10 hover:border-white/20'
          "
        >
          <button
            type="button"
            class="flex items-center gap-4 min-w-0 flex-1 text-left bg-transparent border-0 p-2 cursor-pointer outline-none"
            data-gamepad-focusable
            @click="onSwitchAccount(entry)"
          >
            <PlayerAvatar
              class="overflow-hidden rounded-full ring-2 flex-shrink-0"
              :class="entry.isCurrent ? 'ring-primary' : 'ring-white/20'"
              :src="entry.profile?.textures?.SKIN?.url || ''"
              :dimension="48"
            />
            <div class="flex flex-col min-w-0">
              <div class="flex items-center gap-2">
                <span class="font-bold text-base text-white truncate">
                  {{ entry.profile?.name || entry.user.username }}
                </span>
                <v-chip
                  v-if="entry.isCurrent"
                  size="x-small"
                  color="primary"
                  label
                  class="font-bold uppercase tracking-wider"
                >
                  {{ t('bigPicture.currentAccount') }}
                </v-chip>
              </div>
              <div class="flex items-center gap-2 text-xs text-white/60">
                <span>{{ getAuthorityLabel(entry.user.authority) }}</span>
                <span v-if="isUserExpired(entry.user)" class="text-error font-semibold">
                  · {{ t('bigPicture.tokenExpired') }}
                </span>
              </div>
            </div>
          </button>

          <div class="flex items-center gap-2 pr-2 shrink-0">
            <button
              v-if="entry.canRemoveAccount"
              type="button"
              class="w-9 h-9 rounded-xl bg-red-500/10 hover:bg-red-500/25 text-red-400 flex items-center justify-center transition-colors border-0 cursor-pointer"
              :title="t('bigPicture.removeAccount')"
              :aria-label="t('bigPicture.removeAccount')"
              data-gamepad-focusable
              @click="requestRemoveAccount(entry)"
            >
              <v-icon size="18">delete</v-icon>
            </button>
            <div
              v-if="entry.isCurrent"
              class="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-black"
            >
              <v-icon size="18" color="black">check</v-icon>
            </div>
          </div>
        </div>
      </div>

      <!-- Add Account Button -->
      <button
        type="button"
        class="bp-play-btn bp-add-account-btn !py-4 font-bold flex items-center justify-center gap-3 w-full"
        data-gamepad-focusable
        @click="onAddAccount"
      >
        <span v-if="gamepadActive" class="bp-glyph bp-glyph--a">{{ buttonALabel }}</span>
        <v-icon size="22">person_add</v-icon>
        <span>{{ t('bigPicture.addAccount') }}</span>
      </button>
    </div>

    <!-- Confirm Account Removal Dialog -->
    <v-dialog v-model="confirmRemoveDialog" max-width="440">
      <div class="bp-subpage-card !m-0 !p-6 flex flex-col gap-4">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-red-500/20 flex items-center justify-center">
            <v-icon color="error" size="24">person_remove</v-icon>
          </div>
          <div>
            <h3 class="text-lg font-bold text-white">{{ t('bigPicture.removeAccount') }}</h3>
            <div class="text-xs text-white/50">
              {{ pendingRemoveUser?.username }}
            </div>
          </div>
        </div>
        <p class="text-sm text-white/70">
          {{ t('bigPicture.removeAccountConfirm', { name: pendingRemoveUser?.username || '' }) }}
        </p>
        <div class="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            class="bp-sec-btn !px-5 !py-2.5 text-sm"
            :disabled="removingAccount"
            data-gamepad-focusable
            @click="confirmRemoveDialog = false"
          >
            <span>{{ t('shared.cancel') }}</span>
          </button>
          <button
            type="button"
            class="bp-play-btn !bg-red-600 hover:!bg-red-500 !px-6 !py-2.5 text-sm font-bold"
            :disabled="removingAccount"
            data-gamepad-focusable
            @click="confirmRemoveAccount"
          >
            <v-icon size="18">delete</v-icon>
            <span>{{ t('delete.yes') }}</span>
          </button>
        </div>
      </div>
    </v-dialog>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import PlayerAvatar from '@/components/PlayerAvatar.vue'
import { useGamepad } from '@/composables/gamepad'
import { useService } from '@/composables'
import { injection } from '@/util/inject'
import { kUserContext } from '@/composables/user'
import { useUserMenuControl } from '@/composables/userMenu'
import {
  AUTHORITY_DEV,
  AUTHORITY_MICROSOFT,
  AUTHORITY_MOJANG,
  UserServiceKey,
  type GameProfileAndTexture,
  type UserProfile,
} from '@xmcl/runtime-api'

const props = defineProps<{
  modelValue: boolean
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
}>()

const model = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})

const { t } = useI18n()
const gamepad = useGamepad()
const gamepadActive = gamepad.isActive
const buttonALabel = gamepad.buttonA
const buttonBLabel = gamepad.buttonB

const { users, userProfile, select } = injection(kUserContext)
const { removeUser, selectUserGameProfile } = useService(UserServiceKey)
const { show: showUserMenu } = useUserMenuControl()

interface AccountEntry {
  key: string
  user: UserProfile
  profile: GameProfileAndTexture | undefined
  isCurrent: boolean
  canRemoveAccount: boolean
}

const accountEntries = computed<AccountEntry[]>(() => {
  const entries: AccountEntry[] = []
  const canDeleteOtherUsers = users.value.length > 1
  for (const u of users.value) {
    const isActiveUser = u.id === userProfile.value.id
    const profileIds = Object.keys(u.profiles)
    if (profileIds.length === 0) {
      entries.push({
        key: u.id,
        user: u,
        profile: undefined,
        isCurrent: isActiveUser,
        canRemoveAccount: !isActiveUser && canDeleteOtherUsers,
      })
      continue
    }
    profileIds.forEach((pid, index) => {
      entries.push({
        key: `${u.id}:${pid}`,
        user: u,
        profile: u.profiles[pid],
        isCurrent: isActiveUser && pid === u.selectedProfile,
        // Never allow removing the active user via a sibling profile, and show remove only once per user.
        canRemoveAccount: !isActiveUser && canDeleteOtherUsers && index === 0,
      })
    })
  }
  return entries
})

function getAuthorityLabel(authority: string) {
  switch (authority) {
    case AUTHORITY_MICROSOFT:
      return t('userServices.microsoft.name')
    case AUTHORITY_MOJANG:
      return t('userServices.mojang.name')
    case AUTHORITY_DEV:
      return t('userServices.offline.name')
  }
  return authority
}

function isUserExpired(u: UserProfile) {
  return u.invalidated || u.expiredAt < Date.now()
}

async function onSwitchAccount(entry: AccountEntry) {
  if (entry.profile && entry.user.selectedProfile !== entry.profile.id) {
    await selectUserGameProfile(entry.user, entry.profile.id)
  }
  select(entry.user.id)
  model.value = false
}

const confirmRemoveDialog = ref(false)
const removingAccount = ref(false)
const pendingRemoveUser = ref<UserProfile | null>(null)

function requestRemoveAccount(entry: AccountEntry) {
  if (!entry.canRemoveAccount) return
  pendingRemoveUser.value = entry.user
  confirmRemoveDialog.value = true
}

async function confirmRemoveAccount() {
  const target = pendingRemoveUser.value
  if (!target || removingAccount.value) return
  if (target.id === userProfile.value.id) {
    confirmRemoveDialog.value = false
    return
  }
  removingAccount.value = true
  try {
    await removeUser(target)
    confirmRemoveDialog.value = false
  } finally {
    removingAccount.value = false
    pendingRemoveUser.value = null
  }
}

function onAddAccount() {
  model.value = false
  showUserMenu('login')
}
</script>

<style scoped>
.bp-add-account-btn:hover,
.bp-add-account-btn:focus-visible {
  transform: none;
}
</style>
