import type { GenericEventEmitter } from '../events'
import type { ServiceKey } from './Service'

/** Built-in XMCL agent origin intercepted by the launcher runtime before it reaches the network. */
export const BUILTIN_AGENT_ORIGIN = 'https://ai.xmcl.app'
/** Internal endpoint intercepted by the launcher runtime before it reaches the network. */
export const BUILTIN_AGENT_ENDPOINT = `${BUILTIN_AGENT_ORIGIN}/v1/chat/completions`
/** Model selected by the built-in XMCL provider. */
export const BUILTIN_AGENT_MODEL = 'xmcl-agent'
/** Provider id used for the built-in XMCL provider. */
export const BUILTIN_AGENT_PROVIDER_ID = 'xmcl'
/** Upstream AI provider selectable on the built-in XMCL agent gateway. */
export type BuiltinAgentUpstreamProvider = 'agnes' | 'deepseek' | 'cloudflare'
/** Default-off flight enabling the built-in XMCL provider. */
export const BUILTIN_AGENT_FLIGHT = 'builtinAgent'
/** Flight controlling whether agent run telemetry is reported. */
export const AGENT_TELEMETRY_FLIGHT = 'agentTelemetry'
/** Empty defaults select the built-in provider. */
export const DEFAULT_AGENT_ENDPOINT = ''
export const DEFAULT_AGENT_MODEL = ''
export type AgentProviderApi =
  | 'openai-completions'
  | 'openai-responses'
  | 'anthropic-messages'
  | 'google-generative-ai'
export const DEFAULT_AGENT_API: AgentProviderApi = 'openai-completions'
/** Working context target used to trigger compaction for agent models. */
export const AGENT_MODEL_CONTEXT_WINDOW = 256_000
/** Conservative max output tokens assumed for OpenAI-compatible agent models. */
export const AGENT_MODEL_MAX_TOKENS = 8_192

/** Provider id used for external OpenAI-compatible endpoints. */
export const CUSTOM_AGENT_PROVIDER_ID = 'custom-openai'

/** Strip the trailing `/chat/completions` and any trailing slashes to derive a base URL. */
export function normalizeAgentBaseUrl(endpoint: string) {
  return endpoint.trim().replace(/\/chat\/completions\/?$/i, '').replace(/\/+$/, '')
}

/**
 * Returns true when `endpoint` points to a local/loopback or `.local` host where
 * an API key is commonly optional (e.g. Ollama, LM Studio, llama.cpp, vLLM).
 */
export function isLocalAgentEndpoint(endpoint: string): boolean {
  try {
    const hostname = new URL(endpoint.trim()).hostname.toLowerCase().replace(/^\[|\]$/g, '')
    return hostname === 'localhost'
      || hostname === '127.0.0.1'
      || hostname === '::1'
      || hostname === '0.0.0.0'
      || hostname.endsWith('.local')
  } catch {
    return false
  }
}

const FULL_ENDPOINT_SUFFIXES = [
  '/chat/completions',
  '/responses',
  '/messages',
]

function isFullAgentEndpointPath(pathname: string, api?: AgentProviderApi): boolean {
  const normalized = pathname.replace(/\/+$/, '').toLowerCase()
  if (FULL_ENDPOINT_SUFFIXES.some(suffix => normalized.endsWith(suffix))) return true
  if (api === 'google-generative-ai' && /\/models\/[^/]+:(?:generatecontent|streamgeneratecontent)$/i.test(normalized)) {
    return true
  }
  return false
}

/**
 * Resolve a configured custom agent `endpoint` (which may be a base URL like
 * `https://api.openai.com/v1` or a full endpoint URL like
 * `https://api.openai.com/v1/chat/completions`) against the intercepted
 * `requestPathname` (e.g. `/v1/chat/completions`, `/v1/responses`, `/v1/messages`,
 * `/v1beta/models/gemini-2.5-flash:streamGenerateContent`).
 */
export function resolveAgentProviderRequestUrl(
  endpoint: string,
  requestPathname: string,
  api?: AgentProviderApi,
): URL {
  const url = new URL(endpoint.trim())
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Invalid custom agent endpoint protocol')
  }

  const basePath = url.pathname.replace(/\/+$/, '')
  if (isFullAgentEndpointPath(basePath, api)) {
    return url
  }

  const normalizedRequestPath = requestPathname.startsWith('/') ? requestPathname : `/${requestPathname}`
  const suffix = normalizedRequestPath.replace(/^\/(?:v1beta|v1)(?=\/|$)/i, '')
  if (basePath) {
    url.pathname = `${basePath}${suffix || normalizedRequestPath}`
  } else {
    url.pathname = normalizedRequestPath
  }
  return url
}

/**
 * The `host` (hostname plus any explicit port) of an endpoint, lowercased.
 * Returns an empty string when the endpoint is not a parseable URL.
 */
function agentEndpointHost(endpoint: string) {
  try {
    return new URL(endpoint.trim()).host.toLowerCase()
  } catch {
    return ''
  }
}

/**
 * Derive a stable provider id from the configured endpoint.
 */
export function resolveAgentProviderId(endpoint: string) {
  if (!endpoint.trim()) return BUILTIN_AGENT_PROVIDER_ID
  const host = agentEndpointHost(endpoint)
  if (host === agentEndpointHost(BUILTIN_AGENT_ENDPOINT)) return BUILTIN_AGENT_PROVIDER_ID
  return CUSTOM_AGENT_PROVIDER_ID
}

/**
 * Secret-storage account under which the API key for `endpoint` is kept, so each
 * provider keeps its own key and switching providers does not require re-entering
 * one. Custom endpoints are additionally keyed by host, since two unrelated
 * self-hosted endpoints must not share a key.
 */
export function resolveAgentSecretAccount(endpoint: string) {
  const id = resolveAgentProviderId(endpoint)
  if (id !== CUSTOM_AGENT_PROVIDER_ID) return id
  const host = agentEndpointHost(endpoint) || normalizeAgentBaseUrl(endpoint).toLowerCase()
  return host ? `${id}@${host}` : id
}

export type AgentId = 'launcher' | 'css'
export type AgentOneShotTaskId = 'modpack-changelog' | 'shader-lang'
export type BuiltInAgentPromptType = AgentId | AgentOneShotTaskId | 'compaction'

export interface AgentConversationKey {
  agentId: AgentId
  scope: string
}

export interface AgentContentPart {
  type: 'text' | 'image_url'
  text?: string
  image_url?: { url: string; detail?: 'auto' | 'low' | 'high' }
}

export interface AgentToolCall {
  id: string
  name: string
  arguments: Record<string, unknown>
}

export interface AgentMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | AgentContentPart[] | null
  reasoningContent?: string
  toolCalls?: AgentToolCall[]
  toolCallId?: string
  name?: string
  isError?: boolean
  compaction?: { tokensBefore: number }
  contextTokens?: number
}

export interface AgentConversation {
  key: AgentConversationKey
  messages: AgentMessage[]
  context?: Record<string, unknown>
  updatedAt?: number
}

export interface AgentArtifactInfo {
  path: string
  length: number
  createdAt: number
}

export interface AgentArtifactRead extends AgentArtifactInfo {
  offset: number
  limit: number
  content: string
  hasMore: boolean
}

export interface AgentArtifactGrepResult {
  path: string
  offset: number
  limit: number
  totalMatches: number
  hasMore: boolean
  matches: Array<{ line: number; text: string }>
}

export interface AgentDocumentMetadata {
  id: string
  description: string
}

export interface AgentDocument extends AgentDocumentMetadata {
  body: string
}

export interface AgentDocumentSearchResult extends AgentDocumentMetadata {
  score: number
}

export interface AgentProviderSettings {
  endpoint: string
  model: string
  api?: AgentProviderApi
  configured: boolean
  mode: 'builtin' | 'custom' | 'unconfigured'
}

export interface UpdateAgentProviderSettings {
  endpoint: string
  model: string
  api?: AgentProviderApi
  apiKey?: string
}

export type AgentRunState = 'running' | 'completed' | 'failed' | 'aborted'

export interface LegacyConversationImport {
  key: AgentConversationKey
  messages: AgentMessage[]
  context?: Record<string, unknown>
  updatedAt?: number
}

export interface AgentRunEvent {
  runId: string
  seq: number
  type: 'state' | 'message_delta' | 'message_end' | 'tool_start' | 'tool_end' | 'complete' | 'error'
  state?: AgentRunState
  message?: AgentMessage
  delta?: string
  toolCall?: AgentToolCall
  toolResult?: { id: string; name: string; result: string; isError?: boolean }
  error?: string
}

export type AgentMarketProvider = 'modrinth' | 'curseforge'
export type AgentMarketProjectType = 'mod' | 'resourcepack' | 'shader' | 'modpack' | 'datapack'

export interface AgentMarketProject {
  provider: AgentMarketProvider
  projectType: AgentMarketProjectType
  id: string
  title: string
  description: string
  icon?: string
  author?: string
  downloads?: number
  installRef?: string
}

export interface AgentMarketProjectListPresentation {
  type: 'market-project-list'
  source: AgentMarketProvider
  query: string
  total: number
  page?: number
  pageSize?: number
  totalPages?: number
  items: AgentMarketProject[]
}

export type AgentToolPresentation = AgentMarketProjectListPresentation

export type AgentUiAction =
  | { action: 'navigate'; path: string }
  | { action: 'select_instance'; path: string }
  | { action: 'select_account'; id: string }
  | {
      action: 'confirm'
      message: string
      title?: string
      details?: string[]
      presentations?: AgentMarketProjectListPresentation[]
      confirmLabel?: string
      destructive?: boolean
      allowAll?: boolean
    }
  | { action: 'query_dom'; selector: string; limit?: number }
  | { action: 'get_computed_style'; selector: string; properties?: string[] }
  | { action: 'get_dom_outline'; selector?: string; maxDepth?: number }

export interface AgentRunTrace {
  runId: string
  agentId: BuiltInAgentPromptType
  provider: string
  model: string
  outcome: AgentRunState
  stopReason: string
  tools: Record<string, number>
  toolSuccesses: Record<string, number>
  toolFailures: Record<string, number>
  turnCount: number
  toolCallCount: number
  toolFailureCount: number
  providerRequestCount: number
  providerResponseCount: number
  providerStatusClass: AgentProviderStatusClass
  firstResponseDurationMs: number
  firstToolDurationMs: number
  documentCount: number
  failureStage: AgentRunFailureStage
  failureCode: AgentRunFailureCode
  inputTokens: number
  outputTokens: number
  cacheReadTokens?: number
  upstreamProvider?: string
  upstreamModel?: string
  durationMs: number
}

export type AgentRunFailureStage =
  | 'none'
  | 'setup'
  | 'documents'
  | 'compaction'
  | 'provider_request'
  | 'provider_response'
  | 'tool_execution'
  | 'persistence'

export type AgentRunFailureCode =
  | 'none'
  | 'authentication'
  | 'billing'
  | 'rate_limit'
  | 'model_not_found'
  | 'network'
  | 'timeout'
  | 'context_limit'
  | 'response_format'
  | 'documents_unavailable'
  | 'tool_execution'
  | 'provider'
  | 'unknown'

export type AgentProviderStatusClass = 'none' | '1xx' | '2xx' | '3xx' | '4xx' | '5xx' | 'other'

export interface AgentOneShotToolDefinition {
  name: string
  description: string
  parameters: Record<string, unknown>
}

export interface AgentOneShotToolCallOptions {
  taskId?: AgentOneShotTaskId
  /** @deprecated Use `taskId` instead. Kept temporarily for Wave 3B/3C transition. */
  agentId?: AgentId | AgentOneShotTaskId
  systemPrompt: string
  userPrompt: string
  tool: AgentOneShotToolDefinition
  builtInContext?: Record<string, unknown>
  runId?: string
}

export interface AgentStartRunRequest {
  key: AgentConversationKey
  input: string
  images?: string[]
  locale: string
  page?: string
  userId?: string
  upstreamProvider?: BuiltinAgentUpstreamProvider
  readonly?: boolean
}

export interface AgentRunStatus {
  running: boolean
  runId?: string
}

export interface AgentRunStreamEvent extends AgentRunEvent {
  key: AgentConversationKey
  contextUsage?: { used: number; limit: number; ratio: number }
}

export type AgentUiRequestKind = 'confirm' | 'navigate' | 'inspect-dom' | 'select-instance' | 'select-account'

export interface AgentUiConfirmPayload {
  title: string
  description?: string
  details?: string[]
  confirmLabel?: string
  risk?: 'low' | 'medium' | 'high'
  actionId?: string
}

export type AgentUiConfirmDecision = 'accept' | 'allow_all' | 'decline'

export interface AgentUiRequestEvent {
  requestId: string
  kind: AgentUiRequestKind
  payload: Record<string, unknown>
}

export interface AgentDynamicToolSummary {
  name: string
  description: string
  mutating: boolean
  inputSchema?: Record<string, unknown>
}

export interface AgentDynamicToolResult {
  ok: boolean
  data?: unknown
  error?: { code: string; message: string; retryable?: boolean }
  schema?: Record<string, unknown>
}

export interface AgentServiceEvents {
  'agent-ui-request': AgentUiRequestEvent
  'agent-ui-cancel': { requestId: string }
  'agent-run-event': AgentRunStreamEvent
}

export interface AgentService extends GenericEventEmitter<AgentServiceEvents> {
  getProviderSettings(): Promise<AgentProviderSettings>
  setProviderSettings(input: UpdateAgentProviderSettings): Promise<void>
  getConversation(key: AgentConversationKey): Promise<AgentConversation>
  updateConversationContext(key: AgentConversationKey, context: Record<string, unknown>): Promise<void>
  appendConversationMessages(key: AgentConversationKey, messages: AgentMessage[]): Promise<void>
  replaceConversationMessages(key: AgentConversationKey, messages: AgentMessage[]): Promise<void>
  startNewConversation(key: AgentConversationKey): Promise<string | undefined>
  resetConversation(key: AgentConversationKey): Promise<void>
  writeArtifact(key: AgentConversationKey, input: { content: string; toolName: string }): Promise<AgentArtifactInfo>
  listArtifacts(key: AgentConversationKey): Promise<AgentArtifactInfo[]>
  readArtifact(key: AgentConversationKey, input: { path: string; offset?: number; limit?: number }): Promise<AgentArtifactRead>
  grepArtifact(key: AgentConversationKey, input: { path: string; pattern: string; ignoreCase: boolean; offset?: number; limit?: number }): Promise<AgentArtifactGrepResult>
  listDocuments(): Promise<AgentDocumentMetadata[]>
  searchDocuments(input: { query: string; limit?: number }): Promise<AgentDocumentSearchResult[]>
  readDocument(id: string): Promise<AgentDocument>
  importLegacyConversation(input: LegacyConversationImport): Promise<'imported' | 'exists'>
  reportRunTrace(trace: AgentRunTrace): Promise<void>
  runOneShotToolCall<TArgs extends Record<string, unknown> = Record<string, unknown>>(options: AgentOneShotToolCallOptions): Promise<TArgs>
  abortOneShotToolCall(runId: string): Promise<void>
  resolveUiRequest(requestId: string, result?: unknown, error?: string): Promise<void>
  listDynamicTools(options?: { includeSchema?: boolean }): Promise<AgentDynamicToolSummary[]>
  invokeDynamicTool(name: string, args: Record<string, unknown>, options?: { skipConfirm?: boolean }): Promise<AgentDynamicToolResult>
  startRun(request: AgentStartRunRequest): Promise<{ runId: string }>
  abortRun(runId: string): Promise<void>
  getRunState(key: AgentConversationKey): Promise<AgentRunStatus>
}

export const AgentServiceKey: ServiceKey<AgentService> = 'AgentService'
