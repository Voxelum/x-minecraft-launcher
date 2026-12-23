export interface SecretStorage {
  get(service: string, account: string): Promise<string | undefined>
  checkAvailability?(): Promise<void>
  put(service: string, account: string, value: string, options?: { requireEncryption?: boolean }): Promise<void>
}
