import type { SharedState } from '../util/SharedState'
import type { XmclAccountState, XmclOAuthProvider } from '../entities/xmclAccount'
import type { ServiceKey } from './Service'

export interface XmclTogetherMoney {
  currency: string
  amountMinor: number
}

export interface XmclTogetherBalance {
  accountId: string
  available: XmclTogetherMoney
  reserved: XmclTogetherMoney
}

export interface XmclTogetherPassOption {
  months: 1 | 3 | 12
  amountMinor: number
}

export interface XmclTogetherCheckoutMode {
  enabled: boolean
  paymentMethods: string[]
}

export interface XmclTogetherOffer {
  offerId: 'xmcl-plus'
  displayName: string
  monthlyPrice: XmclTogetherMoney
  aiUnitsPerPeriod: number
  turnEgressBytesPerPeriod: number
  aiEscalationsPerPeriod?: number
  passOptions?: XmclTogetherPassOption[]
  checkoutModes?: {
    subscription: XmclTogetherCheckoutMode
    directPass: XmclTogetherCheckoutMode
  }
}

export interface XmclTogetherTrial {
  status: 'available' | 'active' | 'expired' | 'unavailable'
  durationSeconds: number
  turnEgressBytes: number
  claimedAt?: string
  expiresAt?: string
}

export interface XmclTogetherSubscription {
  subscriptionId: string
  accountId: string
  status: 'active' | 'payment_due' | 'cancelled'
  currentPeriodStartedAt: string
  currentPeriodEndsAt: string
  createdAt: string
  updatedAt: string
  cancelAtPeriodEnd?: true
  billingSource?: 'wallet' | 'waffo_subscription'
  providerOrderId?: string
  paymentMethod?: string
  paymentLast4?: string
}

export interface XmclTogetherAllowanceSource {
  source: 'plus' | 'shared_hosting' | 'dedicated_rental' | (string & {})
  referenceId: string
  aiUnits: number
  turnEgressBytes: number
  aiEscalations?: number
  periodStartedAt: string
  periodEndsAt: string
}

export interface XmclTogetherAllowance {
  included: number
  consumed: number
  remaining: number
  meteringStatus: 'not_configured' | 'active'
}

export interface XmclTogetherAllowances {
  sources: XmclTogetherAllowanceSource[]
  aiUnits: XmclTogetherAllowance
  turnEgressBytes: XmclTogetherAllowance
  aiEscalations?: XmclTogetherAllowance & {
    perServicePerPeriod?: number
    perPlusPerPeriod?: number
  }
}

export interface XmclTogetherOrderFulfillment {
  status: 'fulfilled' | 'failed'
  fulfilledAt: string
  serviceId?: string
  errorCode?: string
}

export interface XmclTogetherOrder {
  orderId: string
  cashAmount: XmclTogetherMoney
  approvalUrl?: string
  status: 'pending' | 'completed' | 'failed'
  intent?: Record<string, unknown>
  fulfillment?: XmclTogetherOrderFulfillment
  createdAt: string
  updatedAt: string
}

export interface XmclTogetherHomeCheckoutOptions {
  mode: 'subscription' | 'pass'
  months?: 1 | 3 | 12
  language?: string
  successUrl?: string
}

export interface XmclDedicatedStarterPackOrderOptions {
  offerId: string
  offerVersion: string | number
  name?: string
  subdomain?: string
  runtimeTopUpMinor?: number
  language?: string
  successUrl?: string
}

export interface XmclTogetherOverview {
  offer: XmclTogetherOffer
  trial: XmclTogetherTrial
  subscription: XmclTogetherSubscription | null
  allowances: XmclTogetherAllowances
  balance: XmclTogetherBalance
}

export interface XmclAccountService {
  getXmclAccountState(): Promise<SharedState<XmclAccountState>>
  refreshAccount(): Promise<void>
  checkXmclAccountStorage(): Promise<string | undefined>
  authorizeMicrosoft(): Promise<void>
  authorizeModrinth(): Promise<void>
  authorizeProvider(provider: Extract<XmclOAuthProvider, 'google' | 'discord'>): Promise<void>
  prepareMerge(): Promise<void>
  confirmMerge(): Promise<void>
  refreshSession(): Promise<void>
  revokeSession(allDevices?: boolean): Promise<void>
  getTogetherOverview(): Promise<XmclTogetherOverview>
  claimTogetherTrial(): Promise<XmclTogetherTrial>
  createTogetherOrder(amountMinor: number): Promise<XmclTogetherOrder>
  createTogetherHomeCheckout(options: XmclTogetherHomeCheckoutOptions): Promise<XmclTogetherOrder>
  createDedicatedStarterPackOrder(options: XmclDedicatedStarterPackOrderOptions): Promise<XmclTogetherOrder>
  getTogetherOrder(orderId: string): Promise<XmclTogetherOrder>
  subscribeTogether(): Promise<XmclTogetherSubscription>
  cancelTogether(): Promise<XmclTogetherSubscription>
  reactivateTogether(): Promise<XmclTogetherSubscription>
}

export const XmclAccountServiceKey: ServiceKey<XmclAccountService> = 'XmclAccountService'
