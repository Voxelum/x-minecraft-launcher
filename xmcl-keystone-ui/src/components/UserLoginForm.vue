<template>
  <Teleport to="body">
    <div
      v-if="authority === AUTHORITY_MICROSOFT"
      class="fixed top-0 left-0 right-0 z-[2500] px-6 py-3 flex flex-wrap items-center justify-center gap-4 shadow-xl border-b-2"
      :style="
        isMicrosoftAuthError
          ? 'background: rgb(var(--v-theme-error)); color: #fff; border-color: rgba(255, 255, 255, 0.35);'
          : 'background: rgb(var(--v-theme-warning)); color: #111; border-color: rgba(0, 0, 0, 0.2);'
      "
      data-testid="microsoft-login-fullscreen-banner"
    >
      <div class="flex items-center justify-center gap-2.5 text-center">
        <v-icon size="24" :color="isMicrosoftAuthError ? 'white' : '#111'" class="shrink-0">
          {{ isMicrosoftAuthError ? 'warning' : 'menu_book' }}
        </v-icon>
        <span class="text-base md:text-xl font-black uppercase tracking-wider leading-tight">
          {{ t('loginError.readGuideFirstBanner') }}
        </span>
      </div>
      <v-btn
        :color="isMicrosoftAuthError ? 'white' : 'black'"
        :variant="isMicrosoftAuthError ? 'flat' : 'flat'"
        size="small"
        class="font-black uppercase tracking-wide rounded-lg shrink-0"
        :style="isMicrosoftAuthError ? 'color: rgb(var(--v-theme-error));' : 'color: #fff;'"
        :href="microsoftLoginGuideUrl"
        target="browser"
      >
        <v-icon start size="16">open_in_new</v-icon>
        {{ t('loginError.openLoginGuide') }}
      </v-btn>
    </div>
  </Teleport>
  <Hint
    v-if="showDropHint"
    icon="save_alt"
    :text="t('login.dropHint').toString()"
    class="text-lg font-medium tracking-wide drop-shadow-md"
  />
  <div
    v-else
    class="login-form-container overflow-auto mx-auto w-full h-full max-w-md px-6 py-5 flex flex-col"
  >
    <div class="login-form-branding flex flex-col items-center mb-1">
      <div
        class="w-14 h-14 rounded-2xl flex items-center justify-center mb-2 flex-shrink-0"
        style="background-color: rgba(var(--v-theme-primary), 0.12)"
      >
        <v-icon size="28" color="primary">person</v-icon>
      </div>
    </div>

    <UserLoginAuthoritySelect
      v-model="authority"
      class="flex-grow-0"
      data-testid="login-authority"
      :items="items"
      density="default"
      hide-details
      @add-service="$emit('add-service')"
    />
    <v-combobox
      v-if="!streamerMode"
      ref="accountInput"
      class="flex-grow-0"
      v-model="data.username"
      data-testid="login-username"
      :items="history"
      prepend-inner-icon="person"
      variant="outlined"
      density="comfortable"
      rounded="lg"
      required
      :label="getUserServiceAccount(authority)"
      :rules="usernameRules"
      :error="!!errorMessage"
      hide-details="auto"
      @update:model-value="error = undefined"
      @keypress="error = undefined"
      @keypress.enter="onLogin"
    />
    <v-text-field
      v-else
      ref="accountInput"
      class="flex-grow-0"
      v-model="data.username"
      data-testid="login-username"
      prepend-inner-icon="person"
      variant="outlined"
      density="comfortable"
      rounded="lg"
      required
      type="password"
      :label="getUserServiceAccount(authority)"
      :rules="usernameRules"
      :error="!!errorMessage"
      hide-details="auto"
      @update:model-value="error = undefined"
      @keypress="error = undefined"
      @keypress.enter="onLogin"
    />
    <v-text-field
      v-if="!isOffline"
      v-model="data.password"
      data-testid="login-password"
      class="flex-grow-0"
      prepend-inner-icon="lock"
      variant="outlined"
      density="comfortable"
      rounded="lg"
      :type="passwordType"
      required
      :label="passwordLabel"
      :placeholder="passwordPlaceholder"
      :rules="!isPasswordReadonly ? passwordRules : []"
      :disabled="isPasswordDisabled"
      :readonly="isPasswordReadonly"
      :error="!!errorMessage"
      hide-details="auto"
      @update:model-value="error = undefined"
      @keypress.enter="onLogin"
    />
    <v-text-field
      v-else
      v-model="data.uuid"
      class="flex-grow-0"
      variant="outlined"
      density="comfortable"
      prepend-inner-icon="fingerprint"
      :placeholder="uuidLabel"
      :label="uuidLabel"
      hide-details
      @keypress.enter="onLogin"
    />

    <v-alert
      v-if="errorMessage"
      density="compact"
      variant="tonal"
      color="error"
      rounded="lg"
      class="text-left text-sm min-h-[min-content]"
    >
      <div>{{ errorMessage }}</div>
      <div
        v-if="isMicrosoftAuthError"
        class="mt-2 pt-2 border-t flex flex-col gap-1.5"
        style="border-color: rgba(var(--v-theme-error), 0.35)"
        data-testid="microsoft-error-help"
      >
        <div class="flex items-start gap-1.5 text-sm font-black uppercase tracking-wide leading-snug">
          <v-icon size="18" color="error" class="shrink-0 mt-0.5">warning</v-icon>
          <span>{{ t('loginError.readGuideFirstBanner') }}</span>
        </div>
        <div class="text-xs opacity-90 leading-snug">
          {{ t('loginError.xboxErrorGuideHint') }}
        </div>
        <div class="flex flex-wrap items-center gap-2 pt-0.5">
          <v-btn
            color="warning"
            variant="flat"
            size="small"
            class="font-bold rounded-lg flex-grow"
            :href="microsoftLoginGuideUrl"
            target="browser"
          >
            <v-icon start size="16">menu_book</v-icon>
            {{ t('loginError.openLoginGuide') }}
          </v-btn>
          <a
            target="browser"
            href="https://discord.gg/r7Sz9cAUSu"
            class="flex items-center justify-center gap-1 text-xs opacity-80 hover:opacity-100 hover:underline font-medium px-1"
          >
            <v-icon size="14">xmcl:discord</v-icon>
            {{ t('loginError.openDiscordSupport') }}
          </a>
        </div>
      </div>
    </v-alert>

    <v-checkbox
      v-if="allowDeviceCode"
      v-model="data.useDeviceCode"
      density="compact"
      hide-details
      color="primary"
      :label="t('userServices.microsoft.useDeviceCode')"
    />

    <div class="flex-grow" />

    <div @mouseenter="onMouseEnterLogin" @mouseleave="onMouseLeaveLogin">
      <v-btn
        block
        data-testid="login-submit"
        size="x-large"
        rounded="xl"
        class="text-white font-bold tracking-wider shadow-[0_10px_25px_-8px_rgba(var(--v-theme-primary),0.6)] hover:shadow-[0_15px_30px_-8px_rgba(var(--v-theme-primary),0.8)] transform hover:-translate-y-0.5 active:translate-y-0 transition-all duration-300"
        style="
          background: linear-gradient(
            to right,
            rgb(var(--v-theme-primary)),
            rgba(var(--v-theme-primary), 0.7)
          );
        "
        :loading="isLogining && !hovered"
        :prepend-icon="isLogining ? undefined : 'login'"
        @click="onLogin"
      >
        <template v-if="!isLogining">
          {{ t('login.login') }}
        </template>
        <template v-else>
          <v-icon start>close</v-icon>
          {{ t('shared.cancel') }}
        </template>
      </v-btn>
      <slot />
    </div>

    <v-alert
      v-if="data.verificationUri"
      density="compact"
      variant="tonal"
      color="info"
      rounded="lg"
      class="mt-3 text-left border border-info/30 min-h-[min-content]"
    >
      <a
        :href="data.verificationUri"
        target="browser"
        class="text-info underline break-all text-sm font-medium hover:text-info-dark transition-colors"
      >
        {{ t('login.manualLoginUrl') }}
      </a>
    </v-alert>

    <div class="mt-2 flex flex-col gap-2 items-center text-sm font-medium">
      <div
        v-if="authority === AUTHORITY_MICROSOFT && !isMicrosoftAuthError"
        class="flex flex-col gap-1.5 rounded-xl p-3 text-left border-2 w-full backdrop-blur-sm"
        style="
          background: rgba(var(--v-theme-warning), 0.12);
          border-color: rgba(var(--v-theme-warning), 0.55);
        "
        data-testid="microsoft-login-guide-card"
      >
        <div
          class="flex items-start gap-1.5 text-sm font-black uppercase tracking-wide leading-snug"
          style="color: rgb(var(--v-theme-warning))"
        >
          <v-icon size="18" color="warning" class="shrink-0 mt-0.5">menu_book</v-icon>
          <span>{{ t('loginError.readGuideFirstBanner') }}</span>
        </div>
        <div class="text-xs opacity-85 leading-snug">
          {{ t('loginError.microsoftLoginHelpCard') }}
        </div>
        <v-btn
          color="warning"
          variant="flat"
          size="small"
          block
          class="font-bold rounded-lg"
          :href="microsoftLoginGuideUrl"
          target="browser"
        >
          <v-icon start size="15">open_in_new</v-icon>
          {{ t('loginError.openLoginGuide') }}
        </v-btn>
      </div>
      <a
        v-if="authority === AUTHORITY_MICROSOFT"
        target="browser"
        href="https://my.minecraft.net/en-us/password/forgot/"
        class="hover:underline transition-colors opacity-70 hover:opacity-100"
        style="color: rgba(var(--v-theme-on-surface), 0.8)"
      >
        {{ t('login.forgetPassword') }}
      </a>
      <div
        v-if="signUpLink"
        class="flex items-center gap-3 flex-wrap justify-center py-2 px-4 rounded-xl border w-full backdrop-blur-sm"
        style="
          background: rgba(var(--v-theme-on-surface), 0.03);
          border-color: var(--color-border, rgba(var(--v-theme-on-surface), 0.08));
        "
      >
        <a
          target="browser"
          :href="signUpLink"
          class="hover:underline transition-colors opacity-70 hover:opacity-100"
          style="color: rgba(var(--v-theme-on-surface), 0.8)"
        >
          {{ t('login.signupDescription') }}
          {{ t('login.signup') }}
        </a>
        <span class="opacity-30" style="color: rgba(var(--v-theme-on-surface), 0.5)">|</span>
        <a
          class="hover:underline cursor-pointer transition-colors opacity-70 hover:opacity-100"
          style="color: rgba(var(--v-theme-on-surface), 0.8)"
          @click.stop="$emit('add-service')"
        >
          {{ manageAuthorityLabel }}
        </a>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { uiJourney } from '@/uiJourney'
import Hint from '@/components/Hint.vue'
import { useRefreshable, useService } from '@/composables'
import { useLocalStorage } from '@vueuse/core'
import { kSupportedAuthorityMetadata } from '@/composables/yggrasil'
import { injection } from '@/util/inject'
import {
  AUTHORITY_DEV,
  AUTHORITY_MICROSOFT,
  AUTHORITY_MOJANG,
  UserException,
  UserServiceKey,
  isDemoUserProfile,
  isException,
} from '@xmcl/runtime-api'
import { Ref, watch } from 'vue'
import { useNotifier } from '@/composables/notifier'
import { useAccountSystemHistory, useAuthorityItems } from '../composables/login'
import { kUserContext, useLoginValidation } from '../composables/user'
import UserLoginAuthoritySelect from './UserLoginAuthoritySelect.vue'

const props = defineProps<{
  inside: boolean
  options?: {
    username?: string
    password?: string
    microsoftUrl?: string
    authority?: string
    error?: string
  }
}>()

const emit = defineEmits(['seed', 'login', 'add-service'])
const streamerMode = inject('streamerMode', useLocalStorage('streamerMode', false, { writeDefaults: false }))

const { t } = useI18n()
const { select } = injection(kUserContext)
const { login, abortLogin, on } = useService(UserServiceKey)

// Shared data
const data = reactive({
  username: '',
  password: '',
  uuid: '',
  useDeviceCode: false,
  useFast: false,
  verificationUri: '',
})
const isOffline = computed(() => authority.value === AUTHORITY_DEV)
const isLogining = ref(false)

// Label
const getUserServiceAccount = (serv: string) => {
  if (serv === AUTHORITY_MICROSOFT) return t('userServices.microsoft.account')
  if (serv === AUTHORITY_MOJANG) return t('userServices.mojang.account')
  if (serv === AUTHORITY_DEV) return t('userServices.offline.account')
  return t('userServices.mojang.account')
}

// Authority items
const { data: services } = injection(kSupportedAuthorityMetadata)
const items = useAuthorityItems(services)

// Account history
const { authority, history } = useAccountSystemHistory()

const currentAccountSystem = computed(() => {
  return services.value?.find((a) => a.authority === authority.value)
})

// Sign up link
const signUpLink = computed(() => {
  const sys = currentAccountSystem.value
  if (sys?.authority === AUTHORITY_MICROSOFT) return 'https://signup.live.com/signup'
  const url = sys?.authlibInjector?.meta.links.register
  return url || ''
})

const manageAuthorityLabel = computed(() => t('userService.manageServices'))

// Password data
const allowDeviceCode = computed(() => {
  return currentAccountSystem.value?.flow.includes('device-code')
})
const emailOnly = computed(() => {
  if (!currentAccountSystem.value?.authlibInjector) {
    if (authority.value === AUTHORITY_MICROSOFT) {
      return true // Microsoft account always has email-only flow
    }
  }
  return false
})
const isPasswordReadonly = computed(
  () => !currentAccountSystem.value?.flow.includes('password') || data.useDeviceCode,
)
const isPasswordDisabled = computed(() => isPasswordReadonly.value && !data.useDeviceCode)
const passwordType = computed(() => (data.useDeviceCode ? 'text' : 'password'))
const passwordLabel = computed(() => getUserServicePassword(authority.value))
const passwordPlaceholder = computed(() =>
  data.useDeviceCode ? t('userServices.microsoft.deviceCodeHint') : passwordLabel.value,
)
const getUserServicePassword = (serv: string) => {
  if (data.useDeviceCode) return t('userServices.microsoft.deviceCode')
  if (serv === AUTHORITY_MICROSOFT) return t('userServices.microsoft.password')
  if (serv === AUTHORITY_DEV) return t('userServices.offline.password')
  return t('userServices.mojang.password')
}

// UUID label
const uuidLabel = computed(() => t('userServices.offline.uuid'))

// Event handler
on('microsoft-authorize-url', (url) => {
  data.verificationUri = url
})
on('device-code', (code) => {
  data.password = code.userCode
  data.verificationUri = code.verificationUri
})

// Rules
const { usernameRules, passwordRules } = useLoginValidation(emailOnly, isOffline)

// Login Error
const getUserException = (value: unknown): UserException['exception'] | undefined => {
  if (isException(UserException, value)) return value.exception
  if (value && typeof value === 'object' && 'exception' in value) {
    const exception = (value as { exception?: unknown }).exception
    if (exception && typeof exception === 'object' && 'type' in exception && typeof exception.type === 'string') {
      return exception as UserException['exception']
    }
  }
  return undefined
}

const microsoftProfileFetchErrorMessage = 'Failed to get Microsoft account game profile'
const isMinecraftProfileNotFoundError = (value: unknown) => {
  const exception = getUserException(value)
  if (exception) {
    return exception.type === 'fetchMinecraftProfileFailed' && exception.errorType === 'ProfileNotFoundError'
  }
  return value !== null
    && typeof value === 'object'
    && 'message' in value
    && value.message === microsoftProfileFetchErrorMessage
}

const errorMessage = computed(() => {
  if (loginAuthority.value !== authority.value) return ''
  const e = error.value as any
  // Prefer the structured `exception` payload for classification. `isException`
  // matches by class name, which can be lost or renamed when the UserException
  // is serialized across the IPC boundary or through minified bundles. When
  // that happens a classified error (e.g. a child-account Xbox failure) would
  // otherwise fall through and leak its raw, untranslated internal message to
  // the user. Detect the payload structurally so the friendly, localized
  // message is always shown when a known exception type is present.
  if (isMinecraftProfileNotFoundError(e)) {
    return t('loginError.noProfileForNewUser')
  }
  const exception = getUserException(e)
  if (exception) {
    if (exception.type === 'loginInvalidCredentials') {
      return t('loginError.invalidCredentials')
    }
    if (exception.type === 'loginInternetNotConnected') {
      return t('loginError.badNetworkOrServer')
    }
    if (exception.type === 'loginGeneral') {
      if (e.message) {
        return e.message
      }
      return t('loginError.requestFailed')
    }
    if (exception.type === 'fetchMinecraftProfileFailed') {
      return t('loginError.fetchMinecraftProfileFailed', {
        reason: `${exception.errorType}, ${exception.developerMessage}`,
      })
    }
    if (exception.type === 'userCheckGameOwnershipFailed') {
      return t('loginError.checkOwnershipFailed')
    }
    if (exception.type === 'userExchangeXboxTokenFailed') {
      const redirect = exception.xErrRedirect
      // Microsoft's XErr `Redirect` for these codes is an Xbox-console-only
      // deep link (e.g. https://start.ui.xboxlive.com/AddChildToFamily) that
      // does NOT resolve in a browser, so we must NOT hand it to the user.
      // Point each case at the real browser page that fixes it instead.
      switch (exception.reason) {
        case 'CHILD_ACCOUNT':
          // A parent must add this child to the Microsoft Family group.
          return t('loginError.loginXboxChildAccount', { url: 'https://account.microsoft.com/family/' })
        case 'NO_XBOX_PROFILE':
        case 'NO_ACCOUNT':
          // Sign in once to create the missing Xbox profile / gamertag.
          return t('loginError.loginXboxNoXboxProfile', { url: 'https://account.xbox.com/' })
        case 'ADULT_VERIFICATION_REQUIRED':
          return t('loginError.loginXboxAdultVerification', { url: redirect ?? '' })
        case 'REGION_LOCKED':
          return t('loginError.loginXboxRegionLocked')
        case 'BANNED':
          return t('loginError.loginXboxBanned')
        case 'BAD_AGE':
          return t('loginError.loginXboxAgeRestricted')
        case 'BAD_XSTS':
          return t('loginError.loginXboxBadXsts')
      }
      // Surface the raw XErr code if we have one but no classification --
      // helps users searching the web / opening support tickets.
      if (typeof exception.xErr === 'number') {
        return t('loginError.loginXboxFailedWithCode', { code: exception.xErr })
      }
      return t('loginError.loginXboxFailed')
    }
    if (exception.type === 'userLoginMinecraftByXboxFailed') {
      const { status, retryAfter, reason } = exception
      if (reason === 'ACCOUNT_SUSPENDED') {
        return t('loginError.loginXboxBanned')
      }
      if (status === 429) {
        const retrySeconds = typeof retryAfter === 'number' ? Math.ceil(retryAfter / 1000) : undefined
        return retrySeconds
          ? t('loginError.loginMinecraftByXboxRateLimitedWithRetry', { seconds: retrySeconds })
          : t('loginError.loginMinecraftByXboxRateLimited')
      }
      if (typeof status === 'number' && status >= 500) {
        return t('loginError.loginMinecraftByXboxServerError', { status })
      }
      if (typeof status === 'number') {
        return t('loginError.loginMinecraftByXboxStatus', { status })
      }
      return t('loginError.loginMinecraftByXboxFailed')
    }
    if (exception.type === 'loginReset') {
      return t('loginError.connectionReset')
    }
    if (exception.type === 'loginTimeout') {
      return t('loginError.timeout')
    }
    if (exception.type === 'userAcquireMicrosoftTokenFailed') {
      if (exception.reason === 'USER_CANCELED') {
        return t('loginError.loginCanceled')
      }
      if (exception.reason === 'NETWORK_ERROR') {
        return t('loginError.badNetworkOrServer')
      }
      return t('loginError.acquireMicrosoftTokenFailed')
    }

    if (e.message) {
      return e.message
    }
  }

  if (e && typeof (e as Error).message === 'string') {
    return (e as Error).message
  }

  return e ? t('loginError.requestFailed') : ''
})

// Login
const accountInput: Ref<any> = ref(null)
const loginAuthority = ref(authority.value)
const { refresh: onLogin, error } = useRefreshable(async () => {
  loginAuthority.value = authority.value
  error.value = undefined
  accountInput.value.blur()
  await nextTick() // wait a tick to make sure username updated.
  if (isLogining.value) {
    await abortLogin()
    return
  }

  for (const rule of usernameRules.value) {
    const err = rule(data.username)
    if (err !== true) {
      throw new Error(typeof err === 'string' ? err : 'Validation failed')
    }
  }

  if (!isPasswordReadonly.value && !isPasswordDisabled.value) {
    for (const rule of passwordRules) {
      const err = rule(data.password)
      if (err !== true) {
        throw new Error(typeof err === 'string' ? err : 'Validation failed')
      }
    }
  }

  const index = history.value.indexOf(data.username)
  if (index === -1) {
    history.value = [data.username, ...history.value]
  }
  isLogining.value = true
  uiJourney.recordAction('account.login_submit')
  const profile = await login({
    username: data.username,
    password: data.password,
    authority: authority.value,
    properties: {
      mode: data.useDeviceCode ? 'device' : '',
      uuid: data.uuid,
    },
  }).finally(() => {
    isLogining.value = false
  })
  select(profile.id)
  if (isDemoUserProfile(profile)) {
    notify({
      level: 'warning',
      title: `${t('user.demoLoginTitle')} — ${t('loginError.readGuideFirstBanner')}`,
      body: t('user.demoLoginBody'),
      operations: [
        {
          text: t('loginError.openLoginGuide'),
          icon: 'menu_book',
          handler() {
            window.open(microsoftLoginGuideUrl.value, 'browser')
          },
        },
      ],
    })
  }
  emit('login', profile)
})

const { locale } = useI18n()
const microsoftLoginGuideUrl = computed(() => {
  const lang = locale.value.toLowerCase().startsWith('uk') ? 'uk' : 'en'
  return `https://xmcl.app/${lang}/guide/microsoft-login-issues`
})

const isMicrosoftAuthError = computed(
  () => authority.value === AUTHORITY_MICROSOFT && !!errorMessage.value,
)

const { notify } = useNotifier()

watch(error, (err) => {
  if (err && isMicrosoftAuthError.value) {
    notify({
      level: 'error',
      title: errorMessage.value || t('loginError.requestFailed'),
      body: `${t('loginError.readGuideFirstBanner')} ${t('loginError.xboxErrorGuideHint')}`,
      key: 'microsoft-login-error-help',
      operations: [
        {
          text: t('loginError.openLoginGuide'),
          icon: 'menu_book',
          handler() {
            window.open(microsoftLoginGuideUrl.value, 'browser')
          },
        },
        {
          text: t('loginError.openDiscordSupport'),
          icon: 'xmcl:discord',
          handler() {
            window.open('https://discord.gg/r7Sz9cAUSu', 'browser')
          },
        },
      ],
    })
  }
})

watch(authority, () => {
  error.value = undefined
  data.password = ''
  data.verificationUri = ''
  emit('seed')
})

// Hint state
const showDropHint = computed(() => allowDeviceCode.value && props.inside && isLogining.value)

// Hover state
const hovered = ref(false)
const onMouseEnterLogin = () => {
  hovered.value = true
}
const onMouseLeaveLogin = () => {
  hovered.value = false
}

// Reset
watch(
  () => props.options,
  (options) => {
    if (!options) {
      data.username = history.value[0] ?? ''
      data.password = ''
      data.verificationUri = ''
      error.value = undefined
    } else {
      data.username = options?.username ?? data.username
      data.verificationUri = ''
      authority.value = options?.authority ?? authority.value
      error.value = undefined
    }
  },
  { immediate: true },
)
</script>

<style>
.login-form-container {
  container-type: size;
  container-name: login-form;
  gap: 0.9rem;
}

@container login-form (max-height: 480px) {
  .login-form-branding {
    display: none;
  }

  .login-form-container {
    gap: 0.5rem;
    padding-top: 1rem;
    padding-bottom: 1rem;
  }
}

@container login-form (max-height: 450px) {
  .login-form-branding {
    display: none;
  }

  .login-form-container {
    gap: 0.1rem;
    padding-top: 1rem;
    padding-bottom: 1rem;
  }
}

.input-group {
  padding-top: 5px;
}

.password {
  padding-top: 5px;
}

.input-group--text-field label {
  top: 5px;
}

.login-card {
  padding-bottom: 25px;
}

.login-card .v-card__text {
  padding-left: 50px;
  padding-right: 50px;
  padding-bottom: 0px;
}
</style>
