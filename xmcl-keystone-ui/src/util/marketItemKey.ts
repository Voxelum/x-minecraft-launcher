export type MarketListItem =
  | { id: string }
  | { name: string }
  | Record<string, any>
  | string

/**
 * Returns a stable key for an item in `<MarketBase>`'s `<v-virtual-scroll>`.
 * Ensures Vuetify 4 virtual scroll tracks items by identity instead of numeric
 * index when items are prepended, expanded, collapsed, or appended via loadMore.
 */
export function getMarketItemKey(item: MarketListItem): string {
  if (typeof item === 'string') {
    return `subheader:${item}`
  }
  if (item && typeof item === 'object') {
    if ('id' in item && item.id !== undefined && item.id !== null) {
      return `item:${item.id}`
    }
    if ('name' in item && item.name !== undefined && item.name !== null) {
      return `folder:${item.name}`
    }
  }
  return String(item)
}
