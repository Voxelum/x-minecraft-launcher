import { z } from 'zod'
import { InstanceUpstreamSchema, RuntimeVersionsSchema } from './instance'
import type { VersionMetadataProvider } from './internal_type'

/**
 * Standalone server metadata, sharing the fields used by the launcher.
 */
export const ServerInstanceSchema = z.object({
  instanceType: z.literal('serverInstance'),
  name: z.coerce.string().transform(v => v.trim()).catch('').default(''),
  author: z.coerce.string().catch('').default(''),
  description: z.coerce.string().catch('').default(''),
  version: z.coerce.string().catch('').default(''),
  runtime: RuntimeVersionsSchema.catch({
    minecraft: '', forge: '', neoForged: '', fabricLoader: '', quiltLoader: '', optifine: '', labyMod: '',
  }).default({
    minecraft: '', forge: '', neoForged: '', fabricLoader: '', quiltLoader: '', optifine: '', labyMod: '',
  }),
  java: z.string().optional(),
  minMemory: z.number().nonnegative().optional().catch(undefined),
  maxMemory: z.number().positive().optional().catch(undefined),
  assignMemory: z.union([z.literal(true), z.literal('auto'), z.literal(false)]).optional().catch(undefined),
  vmOptions: z.array(z.coerce.string()).optional().catch(undefined),
  mcOptions: z.array(z.coerce.string()).optional().catch(undefined),
  env: z.record(z.string(), z.coerce.string()).optional().catch(undefined),
  prependCommand: z.string().optional().catch(undefined),
  preExecuteCommand: z.string().optional().catch(undefined),
  url: z.string().catch('').default(''),
  icon: z.string().catch('').default(''),
  upstream: InstanceUpstreamSchema.optional().catch(undefined),
  path: z.string().optional(),
  lastAccessDate: z.coerce.number().catch(0).default(0),
  lastPlayedDate: z.coerce.number().catch(0).default(0),
  playtime: z.coerce.number().nonnegative().catch(0).default(0),
  creationDate: z.coerce.number().catch(0).default(0),
}).passthrough()

export type ServerInstanceData = z.infer<typeof ServerInstanceSchema>

/** Create or load standalone server metadata. */
export function createServerInstance(
  options: unknown,
  getCandidatePath: (name: string) => string,
  getLatestRelease: VersionMetadataProvider,
  isCreate = true,
): ServerInstanceData & { path: string } {
  const instance = ServerInstanceSchema.parse(options)
  if (!instance.runtime.minecraft) instance.runtime.minecraft = getLatestRelease()
  if (isCreate) {
    instance.creationDate = Date.now()
    instance.lastAccessDate = Date.now()
    instance.playtime = 0
    instance.lastPlayedDate = 0
  }
  return { ...instance, path: instance.path || getCandidatePath(instance.name) }
}
