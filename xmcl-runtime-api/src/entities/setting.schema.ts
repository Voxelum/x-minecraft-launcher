import { z } from 'zod'
import { DEFAULT_AGENT_API, DEFAULT_AGENT_ENDPOINT, DEFAULT_AGENT_MODEL } from '../services/AgentService'

export const DEFAULT_MAX_HTTP_SOCKETS = 8

/**
 * API set configuration.
 */
export const ApiSetSchema = z.object({
  name: z.string(),
  url: z.string(),
})

/**
 * Global resolution settings.
 */
export const GlobalResolutionSchema = z.object({
  width: z.number().optional(),
  height: z.number().optional(),
  fullscreen: z.boolean().optional(),
  monitor: z.string().optional(),
})

/**
 * Launcher settings schema.
 * Zod schema for runtime validation with defaults.
 * Uses .catch() to fallback to default values when individual fields are invalid.
 */
export const SettingSchema = z.object({
  /** The display language of the launcher */
  locale: z.string().catch(''),
  /** AppImages are externally managed unless the user explicitly takes ownership. */
  appImageUpdateMode: z.enum(['external', 'self-managed']).catch('external'),
  /** Should launcher auto download new update */
  autoDownload: z.boolean().catch(false),
  /** Should launcher auto install new update after app quit */
  autoInstallOnAppQuit: z.boolean().catch(false),
  /** Should launcher show the pre-release */
  allowPrerelease: z.boolean().catch(false),
  /** The download API set preferences */
  apiSetsPreference: z.enum(['mojang', 'bmcl', '']).catch(''),
  /** The supported unofficial api sets */
  apiSets: z.array(ApiSetSchema).catch([]),
  /** The http proxy address */
  httpProxy: z.string().catch(''),
  /** Is proxy setting enabled */
  httpProxyEnabled: z.boolean().catch(false),
  /** The launcher theme */
  theme: z.enum(['dark', 'light', 'system']).catch('dark'),
  /** Maximum number of sockets to allow per host */
  maxSockets: z.number().catch(DEFAULT_MAX_HTTP_SOCKETS),
  /** Maximum number of sockets allowed for requesting API */
  maxAPISockets: z.number().catch(16),
  /** Replace natives setting */
  replaceNatives: z
    .union([z.literal('all'), z.literal('legacy-only'), z.literal(false)])
    .catch('legacy-only'),
  /** Global minimum memory */
  globalMinMemory: z.number().catch(0),
  /** Global maximum memory */
  globalMaxMemory: z.number().catch(0),
  /** Global assign memory setting */
  globalAssignMemory: z.union([z.boolean(), z.literal('auto')]).catch(false),
  /**
   * Globally preferred Java executable path. In auto mode the launcher tries
   * this Java first and only falls back to auto-detection when it is not
   * compatible with the instance. Empty string means no preference.
   */
  globalJava: z.string().catch(''),
  /** Globally preferred Java vendor used for automatic Java installation. */
  globalPreferredJavaVendor: z.string().catch('default'),
  /** Global Minecraft options */
  globalMcOptions: z.array(z.string()).catch([]),
  /** Global JVM options */
  globalVmOptions: z.array(z.string()).catch([]),
  /** Global fast launch setting */
  globalFastLaunch: z.boolean().catch(false),
  /** Global hide launcher setting */
  globalHideLauncher: z.boolean().catch(true),
  /** Global show log setting */
  globalShowLog: z.boolean().catch(false),
  /** Global disable authlib injector */
  globalDisableAuthlibInjector: z.boolean().catch(false),
  /** Global disable Ely.by authlib */
  globalDisableElyByAuthlib: z.boolean().catch(false),
  /** Global sync game language setting */
  globalSyncGameLanguage: z.boolean().catch(false),
  /** Global prepend command */
  globalPrependCommand: z.string().catch(''),
  /** Global pre-execute command */
  globalPreExecuteCommand: z.string().catch(''),
  /** The launch environment variables */
  globalEnv: z.record(z.string(), z.string()).catch({}),
  /** Discord presence setting */
  discordPresence: z.boolean().catch(true),
  /** Developer mode setting */
  developerMode: z.boolean().catch(false),
  /** XMCL backend API environment (only active in developer mode unless overridden by XMCL_API_ENV). */
  apiEnvironment: z.enum(['production', 'staging']).catch('production'),
  /** Disable telemetry setting */
  disableTelemetry: z.boolean().catch(false),
  /** WebRTC implementation used by Together. */
  multiplayerTransport: z.enum(['webrtc', 'node-datachannel']).catch('webrtc'),
  /** OpenAI-compatible agent endpoint (the API key is stored separately). */
  agentEndpoint: z.string().catch(DEFAULT_AGENT_ENDPOINT),
  /** Agent model identifier. */
  agentModel: z.string().catch(DEFAULT_AGENT_MODEL),
  /** Agent provider API protocol. */
  agentApi: z.enum(['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative-ai']).catch(DEFAULT_AGENT_API),
  /** Linux titlebar setting */
  linuxTitlebar: z.boolean().catch(false),
  /** Show the recorded modpack version after the instance name in the sidebar. */
  sidebarModpackVersion: z.boolean().catch(false),
  /** Enable dedicated GPU optimization */
  enableDedicatedGPUOptimization: z.boolean().catch(true),
  /** Enable OS-level process sandboxing for Minecraft via modrinth-sandbox */
  enableSandbox: z.boolean().catch(false),
  /** Move deleted instances/saves and other launcher-managed files to the system trash can instead of deleting them permanently. */
  moveToTrash: z.boolean().catch(true),
  /** Window translucency effect */
  windowTranslucent: z.boolean().catch(false),
  /** Custom shortcut combination for Quick Action (command palette) */
  quickActionShortcut: z.string().catch(''),
  /** Global resolution settings for Minecraft */
  globalResolution: GlobalResolutionSchema.catch({}),
  /** Loopback agent-control MCP server. On matches the previous always-listening behavior. */
  agentControlEnabled: z.boolean().catch(true),
  /** TCP port for the agent-control server. 0 lets the operating system choose. */
  agentControlPort: z.number().int().min(0).max(65535).catch(0),
})

export type SettingSchema = z.infer<typeof SettingSchema>
