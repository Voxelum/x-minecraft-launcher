import { ProjectEntry, ProjectFile } from '@/util/search'

export function useSortByItems() {
  const { t } = useI18n()

  const sortByItems = computed(() => {
    return [{
      text: t('modrinth.sort.relevance'),
      icon: 'sort_by_alpha',
      value: 'relevance',
    }, {
      text: t('modrinth.sort.downloads'),
      icon: 'file_download',
      value: 'downloads',
    }, {
      text: t('modrinth.sort.follows'),
      icon: 'star',
      value: 'follows',
    }, {
      text: t('modrinth.sort.updated'),
      icon: 'update',
      value: 'updated',
    }, {
      text: t('modrinth.sort.newest'),
      icon: 'celebration',
      value: 'newest',
    }]
  })

  return sortByItems
}

export type LocalSort = 'alpha_asc' | 'alpha_desc' | 'time_asc' | 'time_desc' | ''

type SortableItem = ProjectEntry | { mtime: number; name: string }

function getItemName(item: SortableItem): string {
  return 'title' in item ? item.title : item.name
}

function getValidMtime(item: SortableItem): number | undefined {
  const mtime = 'mtime' in item ? item.mtime : item.installed[0]?.mtime
  return typeof mtime === 'number' && Number.isFinite(mtime) && mtime > 0 ? mtime : undefined
}

function compareAlpha(a: string, b: string): number {
  // Use numeric sorting to handle cases like "1-name", "2-fileName", "10-name", "20-folderName"
  // This will sort 10 after 2, not between 1 and 2
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

export function sort(sort: LocalSort, result: SortableItem[]) {
  if (sort.startsWith('time')) {
    const asc = sort.endsWith('asc')
    result.sort((a, b) => {
      const aMtime = getValidMtime(a)
      const bMtime = getValidMtime(b)
      if (aMtime === undefined && bMtime === undefined) {
        return compareAlpha(getItemName(a), getItemName(b))
      }
      if (aMtime === undefined) return 1
      if (bMtime === undefined) return -1
      const diff = asc ? aMtime - bMtime : bMtime - aMtime
      if (diff !== 0) return diff
      return compareAlpha(getItemName(a), getItemName(b))
    })
  } else if (sort.startsWith('alpha')) {
    const asc = sort.endsWith('asc')
    result.sort((a, b) => {
      const aText = getItemName(a)
      const bText = getItemName(b)
      return asc ? compareAlpha(aText, bText) : compareAlpha(bText, aText)
    })
  }
  return result
}