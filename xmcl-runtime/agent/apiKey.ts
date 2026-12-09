import { resolveAgentSecretAccount } from '@xmcl/runtime-api'
import type { SecretStorage } from '~/app'

export const SECRET_SERVICE = 'xmcl/agent'
/**
 * Account used before API keys were stored per provider. Its value is migrated to
 * the owning provider's account on first read so existing users keep their key.
 */
export const LEGACY_SECRET_ACCOUNT = 'default'

/**
 * Per-provider API key store. Keys are scoped by provider so switching providers
 * does not discard the previous provider's key, and one provider's key is never
 * sent to another.
 */
export class AgentApiKeyStore {
  /** Set once the legacy single-key secret has been promoted or found absent. */
  private legacyMigrated = false
  /** In-flight legacy migration promise to prevent concurrent duplicate migrations. */
  private legacyMigrationPromise?: Promise<void>

  constructor(
    private storage: SecretStorage,
    /** Resolves the endpoint currently persisted in settings. */
    private getConfiguredEndpoint: () => Promise<string>,
  ) {}

  async get(endpoint: string): Promise<string | undefined> {
    const account = resolveAgentSecretAccount(endpoint)
    let stored = await this.storage.get(SECRET_SERVICE, account)
    if (this.legacyMigrated) return stored

    await this.migrateLegacyIfNeeded(account, stored)
    return await this.storage.get(SECRET_SERVICE, account)
  }

  private async migrateLegacyIfNeeded(account: string, stored: string | undefined): Promise<void> {
    if (this.legacyMigrated) return
    if (this.legacyMigrationPromise) {
      await this.legacyMigrationPromise
      return
    }

    const migration = (async () => {
      const legacy = await this.storage.get(SECRET_SERVICE, LEGACY_SECRET_ACCOUNT)
      if (!legacy) {
        this.legacyMigrated = true
        return
      }
      // A provider-specific key already exists, so the legacy key has been
      // superseded (or a previous migration deleted it only partially). Retire it
      // now: leaving it in place would make it eligible to be copied to whichever
      // provider is configured next, handing one service's key to another.
      if (stored) {
        await this.storage.put(SECRET_SERVICE, LEGACY_SECRET_ACCOUNT, '')
        this.legacyMigrated = true
        return
      }
      // The legacy key belongs to whichever provider was configured at upgrade time,
      // i.e. the persisted endpoint. Handing it to whichever provider is asked for
      // first would leak one provider's key to another.
      const configuredAccount = resolveAgentSecretAccount(await this.getConfiguredEndpoint())
      if (account !== configuredAccount) return

      await this.storage.put(SECRET_SERVICE, account, legacy)
      await this.storage.put(SECRET_SERVICE, LEGACY_SECRET_ACCOUNT, '')
      this.legacyMigrated = true
    })()

    this.legacyMigrationPromise = migration
    try {
      await migration
    } finally {
      if (this.legacyMigrationPromise === migration) {
        this.legacyMigrationPromise = undefined
      }
    }
  }

  async put(endpoint: string, apiKey: string): Promise<void> {
    await this.storage.put(SECRET_SERVICE, resolveAgentSecretAccount(endpoint), apiKey.trim())
  }
}
