/** 单行可见版本号上限，避免宽屏时占满整行 */
const MAX_VISIBLE_VERSIONS = 6

/** 单个版本号（如 1.21.11）在 0.75rem 字号下的估算宽度 */
const VERSION_ITEM_WIDTH = 52

/** 游戏图标 + 间距占用的固定宽度 */
const VERSION_ICON_WIDTH = 28

/**
 * 把上游适配层拼好的逗号串拆成版本数组。
 *
 * Modrinth / CurseForge 的 `minecraftVersion` 是 `game_versions.join(', ')` 的结果，
 * 这里统一做 trim、去空、去重（保持原顺序），不修改数据源本身。
 */
export function parseMinecraftVersions(value?: string): string[] {
  if (!value) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of value.split(',')) {
    const version = part.trim()
    if (!version || seen.has(version)) continue
    seen.add(version)
    result.push(version)
  }
  return result
}

/**
 * 根据可用宽度估算版本区域能放下几个版本号。
 *
 * 结果夹在 1..6 之间，并且不会超过实际版本总数；宽度未知（首帧为 0）时先只显示 1 个，
 * 等 ResizeObserver 给出真实宽度后再展开，避免先渲染成长列表又突然收缩。
 */
export function getVisibleMinecraftVersionCount(total: number, availableWidth: number): number {
  if (total <= 0) return 0
  if (!Number.isFinite(availableWidth) || availableWidth <= 0) return 1
  const fit = Math.floor((availableWidth - VERSION_ICON_WIDTH) / VERSION_ITEM_WIDTH)
  return Math.max(1, Math.min(MAX_VISIBLE_VERSIONS, total, fit))
}
