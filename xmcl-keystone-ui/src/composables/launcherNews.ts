import { injection } from '@/util/inject'
import useSWRV from 'swrv'
import { computed } from 'vue'
import { kEnvironment } from './environment'
import { kSettingsState } from './setting'
import { useSWRVConfig } from './swrvConfig'

export type NewsSource = 'xmcl' | 'mojang'

export interface LauncherNews {
  category: string
  categoryIcon?: string
  image: {
    url: string
    width: number
    height: number
  }
  images?: string[]
  date: string
  dateLabel?: string
  source?: NewsSource
  title: string
  description: string
  link: string
  author?: string
}

const XMCL_NEWS_API_URL = 'https://api.xmcl.app/news'

export function buildLauncherNewsUrl(
  locale?: string,
  env?: {
    version: string
    osRelease: string
    os: string
    arch: string
    env: string
    build: number
  },
): string {
  const url = new URL(XMCL_NEWS_API_URL)
  if (env) {
    url.searchParams.set('version', env.version)
    url.searchParams.set('osRelease', env.osRelease)
    url.searchParams.set('os', env.os)
    url.searchParams.set('arch', env.arch)
    url.searchParams.set('env', env.env)
    url.searchParams.set('build', env.build.toString())
  }
  if (locale) {
    url.searchParams.set('locale', locale)
  }
  return url.toString()
}

export function normalizeLauncherNewsItem(raw: Partial<LauncherNews>): LauncherNews | null {
  if (!raw || typeof raw.title !== 'string' || typeof raw.link !== 'string') {
    return null
  }
  const images = Array.isArray(raw.images)
    ? raw.images.filter((img): img is string => typeof img === 'string' && img.length > 0)
    : []
  const primaryImageUrl = raw.image?.url || images[0] || ''

  return {
    title: raw.title,
    category: raw.category || 'Blog',
    categoryIcon: raw.categoryIcon,
    description: raw.description || '',
    date: raw.date || '',
    dateLabel: raw.dateLabel,
    source: raw.source || 'xmcl',
    image: {
      url: primaryImageUrl,
      width: raw.image?.width ?? 0,
      height: raw.image?.height ?? 0,
    },
    images: images.length > 0 ? images : primaryImageUrl ? [primaryImageUrl] : [],
    link: raw.link,
    author: raw.author,
  }
}

export function useLauncherNews() {
  const env = injection(kEnvironment)
  const { state } = injection(kSettingsState)
  const locale = computed(() => state.value?.locale || '')
  const { data, error, isValidating, mutate } = useSWRV(
    computed(() => `/launcher-news/${locale.value || 'default'}`),
    async () => {
      try {
        const resp = await fetch(buildLauncherNewsUrl(locale.value || undefined, env.value))
        if (!resp.ok) return []
        const items: unknown = await resp.json()
        if (!Array.isArray(items)) return []
        return items
          .map((item) => normalizeLauncherNewsItem(item as Partial<LauncherNews>))
          .filter((item): item is LauncherNews => item !== null)
      } catch {
        return []
      }
    },
    useSWRVConfig(),
  )
  const news = computed(() => data.value || ([] as LauncherNews[]))
  return {
    news,
    isValidating,
    mutate,
    error,
  }
}
