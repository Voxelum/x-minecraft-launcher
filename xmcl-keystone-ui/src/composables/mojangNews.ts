import useSWRV from 'swrv'
import { computed } from 'vue'
import { useSWRVConfig } from './swrvConfig'

export interface PlayPageImage {
  title: string
  url: string
}

export interface NewsPageImage {
  title: string
  url: string
  dimensions: {
    width: number
    height: number
  }
}

export interface NewsItem {
  title: string
  tag: string
  category: string
  date: string
  text: string
  playPageImage: PlayPageImage
  newsPageImage: NewsPageImage
  readMoreLink: string
  cardBorder: boolean
  newsType: string[]
  id: string
}

interface JavaPatchNoteEntry {
  title: string
  version: string
  type: 'release' | 'snapshot' | string
  image?: {
    title?: string
    url: string
  }
  contentPath?: string
  id: string
  date: string
  shortText?: string
}

const MOJANG_CONTENT_BASE = 'https://launchercontent.mojang.com'

function buildPatchNoteArticleUrl(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `https://www.minecraft.net/article/${slug}`
}

function mapPatchNoteToNewsItem(entry: JavaPatchNoteEntry): NewsItem {
  const imageUrl = entry.image?.url
    ? new URL(entry.image.url, MOJANG_CONTENT_BASE).toString()
    : ''
  const tag = entry.type === 'release' ? 'Release' : 'Snapshot'
  return {
    id: `java-patch-${entry.id}`,
    title: entry.title,
    tag,
    category: 'Minecraft: Java Edition',
    date: entry.date,
    text: (entry.shortText || '').replace(/\r?\n+/g, ' ').trim(),
    playPageImage: {
      title: entry.image?.title || entry.title,
      url: imageUrl,
    },
    newsPageImage: {
      title: entry.image?.title || entry.title,
      url: imageUrl,
      dimensions: {
        width: 540,
        height: 540,
      },
    },
    readMoreLink: buildPatchNoteArticleUrl(entry.title),
    cardBorder: false,
    newsType: ['News page'],
  }
}

export function useMojangNews() {
  const { data, error, isValidating, mutate } = useSWRV('/news', async () => {
    const [newsResp, patchNotesResp] = await Promise.allSettled([
      fetch(`${MOJANG_CONTENT_BASE}/v2/news.json`),
      fetch(`${MOJANG_CONTENT_BASE}/v2/javaPatchNotes.json`),
    ])

    const combined: NewsItem[] = []

    if (newsResp.status === 'fulfilled' && newsResp.value.ok) {
      const result: { version: number; entries: NewsItem[] } = await newsResp.value.json()
      if (result.version === 1 && Array.isArray(result.entries)) {
        const entries = result.entries.filter((e) => e.category === 'Minecraft: Java Edition')
        for (const e of entries) {
          e.newsPageImage.url = new URL(e.newsPageImage.url, MOJANG_CONTENT_BASE).toString()
          e.playPageImage.url = new URL(e.playPageImage.url, MOJANG_CONTENT_BASE).toString()
        }
        combined.push(...entries)
      }
    }

    if (patchNotesResp.status === 'fulfilled' && patchNotesResp.value.ok) {
      const result: { version: number; entries: JavaPatchNoteEntry[] } =
        await patchNotesResp.value.json()
      if (result.version === 1 && Array.isArray(result.entries)) {
        const latestPatchNotes = result.entries.slice(0, 12).map(mapPatchNoteToNewsItem)
        combined.push(...latestPatchNotes)
      }
    }

    return combined.sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
  }, useSWRVConfig())
  const news = computed(() => data.value || ([] as NewsItem[]))
  return {
    news,
    isValidating,
    mutate,
    error,
  }
}
