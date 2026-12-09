import { BuiltinImages } from '@/constant'
import { PartialRuntimeVersions } from '@xmcl/instance'

export function getExtensionItemsFromRuntime(runtime: PartialRuntimeVersions) {
  const items = [
    {
      avatar: BuiltinImages.minecraft,
      title: 'Minecraft',
      text: runtime.minecraft,
    },
  ]
  if (runtime.forge) {
    items.push({
      avatar: BuiltinImages.forge,
      title: 'Forge',
      text: runtime.forge,
    })
  }
  if (runtime.fabricLoader) {
    items.push({
      avatar: BuiltinImages.fabric,
      title: 'Fabric',
      text: runtime.fabricLoader,
    })
  }
  if (runtime.quiltLoader) {
    items.push({
      avatar: BuiltinImages.quilt,
      title: 'Quilt',
      text: runtime.quiltLoader,
    })
  }
  if (runtime.neoForged) {
    items.push({
      avatar: BuiltinImages.neoForged,
      // 品牌名固定为 NeoForge，避免与运行时字段 neoForged 混淆
      title: 'NeoForge',
      text: runtime.neoForged,
    })
  }
  if (runtime.optifine) {
    items.push({
      avatar: BuiltinImages.optifine,
      title: 'Optifine',
      text: runtime.optifine,
    })
  }
  if (runtime.labyMod) {
    items.push({
      avatar: BuiltinImages.labyMod,
      title: 'LabyMod',
      text: runtime.labyMod,
    })
  }
  return items as { avatar?: string; title: string; text: string; icon?: string; color?: string }[]
}
