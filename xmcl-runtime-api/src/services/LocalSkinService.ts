import { ServiceKey } from './Service'

export interface LocalSkin {
  id: string
  name: string
  url: string
  source?: string
  slim: boolean
  /** Cape id bound to this skin (`'none'` for no cape, omitted to keep current account cape). */
  cape?: string
  dateAdded: number
}

export interface LocalSkinState {
  skins: LocalSkin[]
  equippedSkinIds: Record<string, string>
}

export interface AddLocalSkinOptions {
  name: string
  source: string
  slim: boolean
}

export interface UpdateLocalSkinOptions {
  name?: string
  slim?: boolean
  /** Pass `null` or `''` to clear the bound cape (keep current account cape). */
  cape?: string | null
}

export interface ResolvedPlayerSkin {
  url: string
  slim: boolean
}

export interface LocalSkinService {
  getState(): Promise<LocalSkinState>
  resolveSkin(authority: string, username: string): Promise<ResolvedPlayerSkin>
  addSkin(options: AddLocalSkinOptions): Promise<LocalSkin>
  updateSkin(id: string, options: UpdateLocalSkinOptions): Promise<LocalSkin>
  removeSkin(id: string): Promise<void>
  setEquippedSkin(account: string, id: string): Promise<void>
}

export const LocalSkinServiceKey: ServiceKey<LocalSkinService> = 'LocalSkinService'