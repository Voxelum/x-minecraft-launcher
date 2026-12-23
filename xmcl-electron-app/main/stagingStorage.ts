import { ElectronSecretStorage } from './ElectronSecretStorage'

// Only used by the opt-in macOS QA entry. Plugins may ask for storage before
// start(); do not let a failed probe touch any previously stored credentials.
export class StagingStorage extends ElectronSecretStorage {
  readonly ready: Promise<void>

  constructor(dir: string, whenReady: Promise<void>) {
    super(dir)
    this.ready = whenReady.then(() => this.checkAvailability())
  }

  override async get(...args: Parameters<ElectronSecretStorage['get']>) {
    await this.ready
    return super.get(...args)
  }

  override async put(...args: Parameters<ElectronSecretStorage['put']>) {
    await this.ready
    return super.put(...args)
  }
}
