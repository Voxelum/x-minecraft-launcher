import { AUTHORITY_MICROSOFT, AuthorityMetadata, GameProfileAndTexture, LoginOptions, RefreshUserOptions, Skin, SkinPayload, UserException, UserProfile, isDemoUserProfile, normalizeUserId } from '@xmcl/runtime-api'
import { MicrosoftAuthenticator, MicrosoftMinecraftProfile, MicrosoftMinecraftXboxLoginError, MojangClient, MojangError, ProfileNotFoundError } from '@xmcl/user'
import { randomUUID } from 'crypto'
import { LauncherApp } from '~/app'
import { Logger } from '~/infra'
import { toRecord } from '~/util/object'
import { XBoxResponse, normalizeSkinData } from '../user'
import { UserTokenStorage } from '../userTokenStore'
import { UserAccountSystem } from './AccountSystem'
import { getNormalizeException } from '~/infra/errors/error_normalize'
import { isAccountSuspendedError, toMicrosoftTokenException } from './MicrosoftAuthErrors'
import {
  MICROSOFT_GRAPH_USER_READ_SCOPE,
  MicrosoftOAuthClient,
  MICROSOFT_XBOX_LAUNCHER_SCOPES,
} from './MicrosoftOAuthClient'
import { toSkinUploadException } from './SkinUploadErrors'

export class MicrosoftAccountSystem implements UserAccountSystem {
  constructor(
    private logger: Logger,
    private authenticator: MicrosoftAuthenticator,
    private mojangClient: MojangClient,
    private getUserTokenStorage: () => Promise<UserTokenStorage>,
    private oauthClient: MicrosoftOAuthClient,
    private app: LauncherApp,
  ) { }

  getSupporetedAuthorityMetadata(): AuthorityMetadata[] {
    return [
      {
        authority: AUTHORITY_MICROSOFT,
        flow: ['device-code', 'grant-code'],
        emailOnly: true,
        kind: 'builtin',
      },
    ]
  }

  async login(options: LoginOptions, signal: AbortSignal): Promise<UserProfile> {
    const properties = options.properties || {}
    const useDeviceCode = properties.mode === 'device'
    const directToLauncher = properties.mode === 'fast'
    const code = properties.code || ''
    const authentication = await this.loginMicrosoft(options.username, code, useDeviceCode, directToLauncher, signal, false)

    const profile: UserProfile = {
      id: normalizeUserId(authentication.userId, options.authority),
      username: authentication.username || options.username,
      invalidated: false,
      authority: options.authority,
      expiredAt: authentication.expiredAt,
      profiles: toRecord(authentication.gameProfiles, p => p.id),
      selectedProfile: authentication.selectedProfile?.id ?? '',
      avatar: authentication.avatar,
    }
    const userTokenStorage = await this.getUserTokenStorage()
    await userTokenStorage.put(profile, authentication.accessToken)
    return profile
  }

  async refresh(user: UserProfile, signal: AbortSignal, { silent, force, validate }: RefreshUserOptions): Promise<UserProfile> {
    const diff = Date.now() - user.expiredAt
    this.logger.log(`Try to refresh Microsoft account ${user.username}(${user.id}) token. Expired at ${user.expiredAt}, validate: ${validate}, force: ${force}, diff: ${diff}, silent: ${silent}`)
    const isExpired = async () => {
      if (!validate) return false
      if (isDemoUserProfile(user)) return false
      const userTokenStorage = await this.getUserTokenStorage()
      const accessToken = await userTokenStorage.get(user)
      const response = await this.app.fetch('https://sessionserver.mojang.com/session/minecraft/join', {
        signal,
        method: 'POST',
        body: JSON.stringify({
          accessToken,
          selectedProfile: user.selectedProfile,
          serverId: randomUUID(),
        }),
        headers: {
          'Content-Type': 'application/json',
        },
      })
      this.logger.log(`Validate Microsoft account ${user.username}(${user.id}) token. Response: ${response.status}`)
      return !response.ok
    }
    if (force || !user.expiredAt || diff > 0 || (diff / 1000 / 3600 / 24) > 14 || user.invalidated || await isExpired()) {
      // expired
      this.logger.log('Microsoft accessToken expired. Refresh a new one.')
      try {
        const { accessToken, expiredAt, gameProfiles, selectedProfile, username } = await this.loginMicrosoft(user.username, undefined, false, true, signal, silent)

        user.username = username || user.username
        user.expiredAt = expiredAt
        user.selectedProfile = selectedProfile?.id ?? ''
        user.profiles = toRecord(gameProfiles, v => v.id)
        user.invalidated = false
        const userTokenStorage = await this.getUserTokenStorage()
        await userTokenStorage.put(user, accessToken)
      } catch (e) {
        const cause = e instanceof UserException ? e.cause : e
        if (getNormalizeException(cause)) {
          this.logger.warn(e)
        } else {
          this.logger.error(e as Error)
        }
        // Mark the profile as needing attention but keep the cached token
        // in secret storage. The launcher refreshes on startup (silently)
        // and a transient network error or sessionserver 5xx would
        // otherwise wipe a still-valid token and force the user to
        // re-login. Aligns with YggdrasilAccountSystem.refresh, which
        // never wipes either. If the next interactive refresh
        // confirms the credential is gone, the storage will be
        // overwritten with a fresh one (or the user re-logs in via the
        // login flow, which calls userTokenStorage.put as well).
        user.invalidated = true
      }
    }

    return user
  }

  async setSkin(userProfile: UserProfile, gameProfile: GameProfileAndTexture, options: SkinPayload, signal: AbortSignal): Promise<UserProfile> {
    if (isDemoUserProfile(userProfile)) {
      return userProfile
    }
    const userTokenStorage = await this.getUserTokenStorage()
    const token = await userTokenStorage.get(userProfile)
    if (!token) {
      userProfile.invalidated = true
      return userProfile
    }

    let newProfile: MicrosoftMinecraftProfile | undefined
    if (typeof options.cape !== 'undefined') {
      if (options.cape === '') {
        await this.mojangClient.hideCape(token, signal)
        if (userProfile.profiles[gameProfile.id]?.textures) {
          userProfile.profiles[gameProfile.id].textures.CAPE = undefined
        }
      } else {
        const target = gameProfile.capes?.find(c => c.url === options.cape)
        if (target) {
          newProfile = await this.mojangClient.showCape(target.id, token, signal)
        } else {
          throw new Error(`Cannot upload new cape for Microsoft account: ${gameProfile.name}(${userProfile.username})`)
        }
      }
    }
    if (typeof options.skin === 'object') {
      if (options.skin === null || !options.skin.url) {
        await this.mojangClient.resetSkin(token, signal)
        if (userProfile.profiles[gameProfile.id]?.textures) {
          userProfile.profiles[gameProfile.id].textures.SKIN = { url: '' }
        }
      } else {
        try {
          newProfile = await this.mojangClient.setSkin(
            `${gameProfile.name}.png`,
            await normalizeSkinData(options.skin.url),
            options.skin?.slim ? 'slim' : 'classic',
            token,
            signal,
          ) as any
        } catch (e) {
          const skinException = toSkinUploadException(e)
          if (skinException) throw skinException
          throw e
        }
      }
    }

    if (newProfile) {
      const skin = newProfile.skins?.find((s: any) => s.state === 'ACTIVE') || newProfile.skins?.[0]
      const cape = newProfile.capes?.find((c: any) => c.state === 'ACTIVE')
      // @ts-ignore
      userProfile.profiles[gameProfile.id] = {
        ...gameProfile,
        ...newProfile,
        uploadable: ['skin', 'cape'],
        textures: {
          SKIN: skin
            ? {
              url: skin.url,
              metadata: { model: skin.variant === 'CLASSIC' ? 'steve' : 'slim' },
            }
            : gameProfile.textures?.SKIN ?? { url: '' },
          CAPE: cape
            ? {
              url: cape.url,
            }
            : (typeof options.cape !== 'undefined' && options.cape === '' ? undefined : gameProfile.textures?.CAPE),
        },
      }
    }

    return userProfile
  }

  protected async loginMicrosoft(microsoftEmailAddress: string, oauthCode: string | undefined, useDeviceCode: boolean, directRedirectToLauncher: boolean, signal: AbortSignal, slientOnly = false) {
    // XErr codes from XSTS /authorize that are "user state, not a bug" --
    // child account, missing Xbox profile, age/region issues, banned, etc.
    // See issue #1445. We still throw a UserException so the UI can deep-link
    // the user to the fix (xErrRedirect), but we don't surface these as
    // telemetry exceptions (they are not actionable for us as developers).
    //
    // XErr code -> classified reason for the UI. Mapped from
    // https://learn.microsoft.com/en-us/gaming/gdk/_content/gc/reference/system/xstsruntimes/enums/xsts_token_error_code
    // and observed App Insights samples.
    const xErrReasonMap: Record<number, NonNullable<Extract<UserException['exception'], { type: 'userExchangeXboxTokenFailed' }>['reason']>> = {
      2148916227: 'BANNED',                       // Account is banned
      2148916233: 'NO_XBOX_PROFILE',              // No Xbox profile -- must create one (redirect: CreateAccount)
      2148916235: 'REGION_LOCKED',                // Xbox Live not available in the user's region
      2148916236: 'ADULT_VERIFICATION_REQUIRED',  // Adult verification required (KR)
      2148916237: 'ADULT_VERIFICATION_REQUIRED',  // Adult verification required (KR)
      2148916238: 'CHILD_ACCOUNT',                // Child account -- must be added to Microsoft Family (redirect: AddChildToFamily)
    }
    const knownXErrCodes = new Set(Object.keys(xErrReasonMap).map(Number))
    const isKnownXErr = (e: any) => typeof e?.XErr !== 'undefined' && knownXErrCodes.has(Number(e.XErr))
    const isExpectedAuthFailure = (e: any) => {
      if (!e) return false
      if (e.name === 'AbortError') return true
      // ProfileNotFoundError just means "this MS account doesn't own
      // Minecraft" -- expected, see issue #1442.
      if (e.name === 'ProfileNotFoundError') return true
      if (e.name === 'MicrosoftOAuthSlientFailed') return true
      if (isKnownXErr(e)) return true
      // 429/408 from login_with_xbox is transient. When the authenticator
      // uses its built-in undici fetch + RetryAgent, undici retries it
      // before we ever see it. When the caller injected its own fetch (e.g.
      // the launcher passes Electron's net.fetch in pluginOfficialUserApi),
      // there is no retry and we'll see the raw status here -- still treat
      // it as expected/transient so it doesn't pollute telemetry.
      if (e instanceof MicrosoftMinecraftXboxLoginError && e.retryable) return true
      if (typeof e?.message === 'string' && /status code: (?:408|429)/.test(e.message)) return true
      if (getNormalizeException(e)) return true
      if (isAccountSuspendedError(e)) return true
      return false
    }
    const logError = (e: any) => {
      if (isExpectedAuthFailure(e)) {
        // Still want a local log line for the user / dev tools, but route it
        // through warn so it never reaches trackException.
        this.logger.warn('Expected Microsoft login failure', e)
        return
      }
      const error = e instanceof Error ? e : new Error(String(e))
      if (error.name === 'Error') {
        error.name = 'MicrosoftOLoginMicrosoftError'
      }
      this.logger.error(Object.assign(error, { scenario: 'loginMicrosoft' }))
    }
    const { result, extra, attemptId } = await this.oauthClient.authenticate(microsoftEmailAddress, MICROSOFT_XBOX_LAUNCHER_SCOPES, {
      code: oauthCode,
      // XMCL identity binding verifies the stable subject through Microsoft
      // Graph. Keep its consent/token in the same MSAL cache as the launcher
      // Xbox token; the commercial bridge acquires it silently later.
      extraScopes: [MICROSOFT_GRAPH_USER_READ_SCOPE],
      useDeviceCode,
      directRedirectToLauncher,
      // WAM selects the account signed in to Windows/Xbox. If it is
      // unavailable, MicrosoftOAuthClient falls back to the isolated WebView.
      useNativeBroker: this.app.platform.os === 'windows',
      signal,
      slientOnly,
    }).catch((e) => {
      logError(e)
      throw toMicrosoftTokenException(e)
    })

    const isBadXstsResponse = (xstsResponse: XBoxResponse) => !xstsResponse.DisplayClaims || !xstsResponse.DisplayClaims.xui

    this.logger.log('Successfully get Microsoft access token')
    const oauthAccessToken = result.accessToken
    const { liveXstsResponse, minecraftXstsResponse } = await this.authenticator.acquireXBoxToken(oauthAccessToken, signal).catch((e) => {
      logError(e)
      const xErr = Number(e.XErr)
      const reason = xErrReasonMap[xErr]
      // Preserve the legacy `NO_ACCOUNT` / `BAD_AGE` reasons so older UI
      // builds still pick the right friendly message while the new
      // granular reasons drive the new code paths.
      const legacyReason: 'NO_ACCOUNT' | 'BAD_AGE' | undefined =
        reason === 'NO_XBOX_PROFILE'
          ? 'NO_ACCOUNT'
          : (reason === 'CHILD_ACCOUNT' || reason === 'ADULT_VERIFICATION_REQUIRED' || reason === 'BANNED')
              ? 'BAD_AGE'
              : undefined
      this.app.emit('microsoft-auth-telemetry', {
        name: 'microsoft-auth-xbox-failed',
        properties: {
          ...(attemptId ? { authAttemptId: attemptId } : {}),
          reason: reason ?? legacyReason ?? 'unknown',
          xErrKnown: Boolean(reason),
        },
      })
      throw new UserException({
        type: 'userExchangeXboxTokenFailed',
        reason: reason ?? legacyReason,
        xErr: Number.isFinite(xErr) ? xErr : undefined,
        xErrMessage: typeof e?.Message === 'string' ? e.Message : undefined,
        xErrRedirect: typeof e?.Redirect === 'string' ? e.Redirect : undefined,
      }, 'Failed to exchange Xbox token', { cause: e })
    })

    const aquireAccessToken = async (xstsResponse: XBoxResponse) => {
      if (isBadXstsResponse(xstsResponse)) {
        this.app.emit('microsoft-auth-telemetry', {
          name: 'microsoft-auth-xbox-failed',
          properties: {
            ...(attemptId ? { authAttemptId: attemptId } : {}),
            reason: 'BAD_XSTS',
          },
        })
        throw new UserException({ type: 'userExchangeXboxTokenFailed', reason: 'BAD_XSTS' }, 'Invalid XSTS response ' + JSON.stringify(xstsResponse))
      }

      this.logger.log('Successfully login Xbox')

      const mcResponse = await this.authenticator.loginMinecraftWithXBox(xstsResponse.DisplayClaims.xui[0].uhs, xstsResponse.Token, signal).catch((e) => {
        logError(e)
        if (e instanceof MicrosoftMinecraftXboxLoginError) {
          const suspended = isAccountSuspendedError(e)
          this.app.emit('microsoft-auth-telemetry', {
            name: 'microsoft-auth-mc-token-failed',
            properties: {
              ...(attemptId ? { authAttemptId: attemptId } : {}),
              status: e.status,
              retryable: Boolean(e.retryable),
              reason: suspended ? 'ACCOUNT_SUSPENDED' : 'http_error',
            },
          })
          // Truncate the raw body so it stays useful in UI tooltips but
          // doesn't blow up the exception payload.
          const truncatedBody = typeof e.body === 'string' ? e.body.slice(0, 512) : undefined
          throw new UserException({
            type: 'userLoginMinecraftByXboxFailed',
            status: e.status,
            statusBody: truncatedBody,
            retryable: e.retryable,
            retryAfter: e.retryAfter,
            reason: suspended ? 'ACCOUNT_SUSPENDED' : undefined,
          }, `Failed to login Minecraft with Xbox (HTTP ${e.status})`, { cause: e })
        }
        this.app.emit('microsoft-auth-telemetry', {
          name: 'microsoft-auth-mc-token-failed',
          properties: {
            ...(attemptId ? { authAttemptId: attemptId } : {}),
            reason: 'unknown',
          },
        })
        throw new UserException({ type: 'userLoginMinecraftByXboxFailed' }, 'Failed to login Minecraft with Xbox', { cause: e })
      })
      this.logger.log('Successfully login Minecraft with Xbox')

      const ownershipResponse = await this.mojangClient.checkGameOwnership(mcResponse.access_token, signal).catch((e) => {
        logError(e)
        this.logger.warn(new UserException({ type: 'userCheckGameOwnershipFailed' }, 'Failed to check game ownership', { cause: e }))
        return { items: [] }
      })
      const ownGame = ownershipResponse.items.length > 0
      this.logger.log(`Successfully check ownership: ${ownGame}`)

      const gameProfileResponse = await this.mojangClient.getProfile(mcResponse.access_token, signal).catch((e) => {
        if (e instanceof ProfileNotFoundError || (e instanceof MojangError && (e as any).error === 'NOT_FOUND')) {
          this.logger.warn('Microsoft account has no Minecraft game profile; logging in as demo mode', e)
          return undefined
        }
        logError(e)
        this.app.emit('microsoft-auth-telemetry', {
          name: 'microsoft-auth-profile-failed',
          properties: {
            ...(attemptId ? { authAttemptId: attemptId } : {}),
            ownGame,
            errorType: e instanceof MojangError ? (e.name || 'MojangError') : 'Unknown',
            errorCode: e instanceof MojangError ? String((e as any).error || 'unknown') : 'unknown',
            likelyNoLicense: !ownGame || (e instanceof MojangError && String((e as any).error || '').toUpperCase() === 'NOT_FOUND'),
          },
        })
        if (e instanceof MojangError) {
          throw new UserException({
            type: 'fetchMinecraftProfileFailed',
            errorType: e.name,
            error: (e as any).error,
            errorMessage: e.errorMessage,
            developerMessage: e.developerMessage,
          }, 'Failed to get Microsoft account game profile', { cause: e })
        }
        throw new UserException({
          type: 'fetchMinecraftProfileFailed',
          errorType: 'Unknown',
          error: 'Unknown',
          errorMessage: '',
          developerMessage: '',
        }, 'Failed to get Microsoft account game profile', { cause: e })
      })
      if (!gameProfileResponse) {
        return {
          username: result.account?.username,
          userId: mcResponse.username,
          accessToken: mcResponse.access_token,
          gameProfiles: [] as GameProfileAndTexture[],
          msAccessToken: extra?.accessToken,
          selectedProfile: undefined,
          expiredAt: mcResponse.expires_in * 1000 + Date.now(),
        }
      }
      this.logger.log('Successfully get game profile')
      const skin: Skin | undefined = gameProfileResponse.skins?.find(s => s.state === 'ACTIVE') || gameProfileResponse.skins?.[0]
      const activeCape = gameProfileResponse.capes?.find(c => c.state === 'ACTIVE')
      const gameProfiles: GameProfileAndTexture[] = [{
        ...gameProfileResponse,
        id: gameProfileResponse.id,
        name: gameProfileResponse.name,
        textures: {
          SKIN: {
            url: skin?.url,
            metadata: { model: skin?.variant === 'CLASSIC' ? 'steve' : 'slim' },
          },
          CAPE: activeCape
            ? {
              url: activeCape.url,
            }
            : undefined,
        },
      }]
      return {
        username: result.account?.username,
        userId: mcResponse.username,
        accessToken: mcResponse.access_token,
        gameProfiles,
        msAccessToken: extra?.accessToken,
        selectedProfile: gameProfiles[0],
        expiredAt: mcResponse.expires_in * 1000 + Date.now(),
      }
    }

    const acquireXboxAvatar = async (xstsResponse: XBoxResponse) => {
      if (isBadXstsResponse(xstsResponse)) {
        throw new Error('Invalid XSTS response ' + JSON.stringify(xstsResponse))
      }
      const xboxGameProfile = await this.authenticator.getXboxGameProfile(xstsResponse.DisplayClaims.xui[0].xid, xstsResponse.DisplayClaims.xui[0].uhs, xstsResponse.Token, signal)
      return xboxGameProfile.profileUsers[0].settings.find(v => v.id === 'PublicGamerpic')?.value
    }

    const [profile, avatar] = await Promise.all([
      aquireAccessToken(minecraftXstsResponse),
      liveXstsResponse
        ? acquireXboxAvatar(liveXstsResponse).catch(e => {
          this.logger.error(e)
          return undefined
        })
        : Promise.resolve(undefined),
    ])

    return {
      ...profile,
      avatar,
    }
  }
}
