import { ServerStatus } from '@xmcl/runtime-api'
import { BuiltinImages } from '@/constant'
import { InstanceData } from '@xmcl/instance'

/** Convert a base64-encoded icon string to a data URL. If the input is already a data URL, it is returned as-is. */
export function toDataUrl(icon?: string) {
  if (!icon) return ''
  return icon.startsWith('data:') ? icon : `data:image/png;base64,${icon}`
}

export function getServerFavicon(favicon?: string, savedIcon?: string) {
  return toDataUrl(favicon || savedIcon)
}

export function getInstanceIcon(instance: InstanceData, status: ServerStatus | undefined) {
  if (status?.favicon && status?.favicon !== BuiltinImages.unknownServer) {
    return status?.favicon
  } else if (instance.server) {
    return BuiltinImages.unknownServer
  }
  if (!instance.icon) {
    if (instance.edition === 'bedrock') {
      return BuiltinImages.bedrock
    }
    if (instance.runtime.forge) {
      return BuiltinImages.forge
    } else if (instance.runtime.neoForged) {
      return BuiltinImages.neoForged
    } else if (instance.runtime.labyMod) {
      return BuiltinImages.labyMod
    } else if (instance.runtime.fabricLoader) {
      return BuiltinImages.fabric
    } else if (instance.runtime.quiltLoader) {
      return BuiltinImages.quilt
    } else if (instance.runtime.optifine) {
      return BuiltinImages.optifine
    } else if (instance.runtime.minecraft) {
      return BuiltinImages.minecraft
    } else {
      return BuiltinImages.craftingTable
    }
  }
  return instance.icon
}
