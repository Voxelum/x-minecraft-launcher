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
export const AGENT_MODEL_MAX_TOKENS = 16_384

/** Provider id used for external OpenAI-compatible endpoints. */
export const CUSTOM_AGENT_PROVIDER_ID = 'custom-openai'

/** Remove either OpenAI endpoint suffix so switching protocols never nests the two paths. */
export function normalizeAgentBaseUrl(endpoint: string) {
  return endpoint.trim().replace(/\/(?:chat\/completions|responses)\/*$/i, '').replace(/\/+$/, '')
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
    // A saved full URL may still refer to the other OpenAI protocol after a selector change.
    if ((api === 'openai-responses' || api === 'openai-completions') && /\/(?:chat\/completions|responses)$/i.test(basePath)) {
      const suffix = api === 'openai-responses' ? '/responses' : '/chat/completions'
      url.pathname = normalizeAgentBaseUrl(basePath) + suffix
    }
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
export const PERSONAL_AGENT_SCOPE = 'personal'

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
  /** Optional rich UI presentation (e.g. image/3D preview card or market list) preserved even when raw tool text is compacted or spilled. */
  presentation?: AgentToolPresentation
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

export interface AgentSkillMetadata {
  id: string
  description: string
}

export interface AgentSkill extends AgentSkillMetadata {
  body: string
}

export interface AgentSkillSearchResult extends AgentSkillMetadata {
  score: number
}

/** @deprecated Use AgentSkillMetadata */
export type AgentDocumentMetadata = AgentSkillMetadata
/** @deprecated Use AgentSkill */
export type AgentDocument = AgentSkill
/** @deprecated Use AgentSkillSearchResult */
export type AgentDocumentSearchResult = AgentSkillSearchResult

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

export type AgentBubbleTone = 'chat' | 'info' | 'success' | 'warning' | 'user'

export interface AgentBubblePayload {
  id: string
  text: string
  tone?: AgentBubbleTone
  /** Optional click action: navigate to a route or open the full Agent chat */
  actionLabel?: string
  route?: string
  /** Optional thumbnail preview (e.g. freshly rendered skin/model/blueprint) */
  imageSrc?: string
  /** Auto-dismiss duration in ms (default 7000) */
  durationMs?: number
  timestamp: number
}

export interface AgentRunEvent {
  runId: string
  seq: number
  type: 'state' | 'message_delta' | 'message_end' | 'tool_start' | 'tool_end' | 'bubble' | 'complete' | 'error'
  state?: AgentRunState
  message?: AgentMessage
  delta?: string
  toolCall?: AgentToolCall
  toolResult?: { id: string; name: string; result: string; isError?: boolean }
  bubble?: AgentBubblePayload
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

export interface AgentImagePreviewItem {
  label: string
  /** Data URL (`data:image/png;base64,...`) or launcher URL for rendering in UI. */
  src: string
  width?: number
  height?: number
  artifactPath?: string
}

export interface BlueprintCustomModelDefinition {
  /** Resolved Minecraft Java model JSON (elements, textures, display, etc.) */
  model: Record<string, unknown>
  /** Map of texture resource keys / variable targets to data URLs (`data:image/png;base64,...`) */
  textures: Record<string, string>
}

export interface BlueprintCustomModelPlacement {
  /** Key into `customModels` (Model Studio project id or item_model id) */
  modelId: string
  /** Voxel position in blueprint space (integers sit on the unit block cell `[x..x+1]`, centered at `x+0.5`) */
  x: number
  y: number
  z: number
  /** Clockwise Y rotation in degrees (e.g. 0, 90, 180, 270) */
  rotationY?: number
  /** Optional uniform or `[x, y, z]` scale multiplier (default 1 = 16 MC units = 1 voxel block) */
  scale?: number | [number, number, number]
}

export interface AgentImagePreviewPresentation {
  type: 'image-preview'
  title: string
  subtitle?: string
  images: AgentImagePreviewItem[]
  /** Optional model JSON + textures payload so the user can open an interactive 3D preview modal. */
  modelPreview?: {
    model: Record<string, unknown>
    textures: Record<string, string>
    display?: string
  }
  /** Optional blueprint voxel payload so the user can open an interactive 3D preview modal. */
  blueprintPreview?: {
    size: { x: number; y: number; z: number }
    palette: Array<{ name: string; properties?: Record<string, string> }>
    voxels: number[]
    instancePath?: string
    /** Custom 3D models referenced by `customPlacements` or custom block ids in `palette`. */
    customModels?: Record<string, BlueprintCustomModelDefinition>
    /** Explicit custom 3D model placements (e.g. `minecraft:item_display` props/furniture inside the building). */
    customPlacements?: BlueprintCustomModelPlacement[]
  }
  /** Optional player skin payload so the user can open an interactive 3D skin viewer modal. */
  skinPreview?: {
    /** Flattened 64x64 PNG data URL (`data:image/png;base64,...`) */
    skinUrl: string
    slim: boolean
    name?: string
  }
}

export type AgentToolPresentation = AgentMarketProjectListPresentation | AgentImagePreviewPresentation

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
  /** Currently selected Minecraft instance path (decoupled from unified Personal Agent conversation scope). */
  instancePath?: string
  page?: string
  userId?: string
  /** Currently selected Minecraft player profile name (e.g. "Steve", distinct from Microsoft email username). */
  profileName?: string
  /** Currently selected Minecraft player profile UUID. */
  profileId?: string
  /** Bound XMCL Together dedicated server serviceId for the currently selected instance, if any. */
  dedicatedServiceId?: string
  /** Active server management target tab (`local`, `together`, or `remote`) when known. */
  serverTarget?: 'local' | 'together' | 'remote'
  upstreamProvider?: BuiltinAgentUpstreamProvider
  /** Optional troubleshooting escalation ID shared across all turns, tool calls, subagents, and compactions in one issue. */
  escalationId?: string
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

export type AgentUiRequestKind = 'confirm' | 'navigate' | 'inspect-dom' | 'select-instance' | 'select-account' | 'render-preview'

export interface AgentUiRenderPreviewModelPayload {
  kind: 'model'
  /** Resolved Minecraft Java model JSON (elements, textures, display, etc.) */
  model: Record<string, unknown>
  /** Map of texture resource keys / variable targets to data URLs (`data:image/png;base64,...`) */
  textures: Record<string, string>
  /**
   * Preset views to render into a single composite PNG or individual images.
   * - `sheet`: 2x2 grid (iso_ne, iso_sw, front, side/top) with reference grid
   * - `display`: 2x2 grid (gui, thirdperson_righthand, firstperson_righthand, ground)
   * - `single`: single camera preset (`iso_ne` | `iso_sw` | `iso_nw` | `iso_se` | `front` | `back` | `left` | `right` | `top` | `bottom` | `gui`)
   */
  mode?: 'sheet' | 'display' | 'single'
  view?: string
  size?: number
  showGrid?: boolean
}

export interface AgentUiRenderPreviewBlueprintPayload {
  kind: 'blueprint'
  size: { x: number; y: number; z: number }
  palette: Array<{ name: string; properties?: Record<string, string> }>
  /** Flattened `[x, y, z, paletteIndex]` voxel list */
  voxels: number[]
  /** Instance path for resolving vanilla & mod block textures over `http://launcher/block-texture` */
  instancePath?: string
  /** Custom 3D models keyed by model project id / item_model id / palette block name. */
  customModels?: Record<string, BlueprintCustomModelDefinition>
  /** Explicit custom 3D model placements (e.g. `minecraft:item_display` entities placed inside the building). */
  customPlacements?: BlueprintCustomModelPlacement[]
  /**
   * - `sheet`: 2x2 grid (iso_se, iso_nw, front, top)
   * - `single`: single camera preset (`iso_se` | `iso_nw` | `iso_ne` | `iso_sw` | `front` | `back` | `left` | `right` | `top`)
   */
  mode?: 'sheet' | 'single'
  view?: string
  sizePx?: number
}

export interface AgentUiRenderPreviewSkinPayload {
  kind: 'skin'
  /** Flattened 64x64 PNG data URL (`data:image/png;base64,...`) */
  skinUrl: string
  /** `true` for Slim (Alex 3px arms), `false` for Classic (Steve 4px arms) */
  slim: boolean
  /**
   * - `sheet`: 2x2 grid (Front-Right ISO, Back-Left ISO, Front, Back)
   * - `single`: single camera preset (`front` | `back` | `left` | `right` | `iso_front` | `iso_back`)
   */
  mode?: 'sheet' | 'single'
  view?: string
  sizePx?: number
  /** Show outer 2nd-layer skin overlays (hat/jacket/sleeves/pants). Default `true`. */
  showOverlay?: boolean
}

export type AgentUiRenderPreviewPayload =
  | AgentUiRenderPreviewModelPayload
  | AgentUiRenderPreviewBlueprintPayload
  | AgentUiRenderPreviewSkinPayload

export interface AgentUiRenderPreviewResult {
  mimeType: 'image/png'
  /** Base64-encoded PNG bytes (without `data:` prefix) */
  data: string
  width: number
  height: number
  views: string[]
}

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
  listSkills(): Promise<AgentSkillMetadata[]>
  searchSkills(input: { query: string; limit?: number }): Promise<AgentSkillSearchResult[]>
  readSkill(id: string): Promise<AgentSkill>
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
