import { Resource } from '@xmcl/resource'
import {
  type ModDependencies,
  getModDependencies as getRawModDependencies,
} from '@xmcl/instance'

export {
  type ModDependencies,
  type ModDependency,
  type NeoforgeModMetadataLike,
  getFabricModDependencies,
  getForgeModDependencies,
  getLegacyForgeDependencies,
  getModProvides,
  getNeoforgeModDependencies,
  mergeModProvides,
} from '@xmcl/instance'

export function getModDependencies(resource: Resource): Record<string, ModDependencies> {
  const raw = getRawModDependencies(resource)
  const result = markRaw({}) as Record<string, ModDependencies>
  for (const [loader, deps] of Object.entries(raw)) {
    result[loader] = markRaw(deps)
  }
  return result
}
