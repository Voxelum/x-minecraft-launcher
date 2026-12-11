import { injection } from '@/util/inject'
import useSWRV from 'swrv'
import { computed } from 'vue'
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
}

const XMCL_BLOG_BASE_URL = 'https://xmcl.app'

const HTML_ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
  '&middot;': '·',
  '&mdash;': '—',
  '&ndash;': '–',
  '&hellip;': '…',
  '&laquo;': '«',
  '&raquo;': '»',
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&[a-zA-Z0-9#]+;/g, (entity) => HTML_ENTITY_MAP[entity] ?? entity)
}

function stripHtml(input: string): string {
  return decodeHtmlEntities(input.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:)])/g, '$1')
    .replace(/\(\s+/g, '(')
    .trim()
}

function extractAttr(tag: string, attrName: string): string {
  const match = tag.match(new RegExp(`\\b${attrName}="([^"]*)"`, 'i'))
  return match ? decodeHtmlEntities(match[1]) : ''
}

function extractFirstMatch(input: string, pattern: RegExp): string {
  const match = input.match(pattern)
  return match?.[1] ? stripHtml(match[1]) : ''
}

function extractExcerpt(cardHtml: string): string {
  const excerptStart = cardHtml.search(/<p\b[^>]*class="[^"]*\bblog-card-excerpt\b[^"]*"[^>]*>/i)
  if (excerptStart === -1) return ''
  const afterOpen = cardHtml.slice(excerptStart).replace(/^<p\b[^>]*>/i, '')
  const footerIdx = afterOpen.search(/<div\b[^>]*class="[^"]*\bblog-card-footer\b[^"]*"/i)
  const excerptBody = footerIdx === -1 ? afterOpen : afterOpen.slice(0, footerIdx)
  const firstParagraph = excerptBody.match(/<p\b[^>]*>([\s\S]*?)<\/p>/i)
  const raw = firstParagraph ? stripHtml(firstParagraph[1]) : stripHtml(excerptBody)
  if (raw.length <= 260) return raw
  return `${raw.slice(0, 257).trimEnd()}…`
}

export function resolveXmclBlogLocale(locale?: string): 'uk' | 'en' {
  if (!locale) return 'en'
  const normalized = locale.trim().toLowerCase()
  if (normalized === 'uk' || normalized.startsWith('uk-') || normalized.startsWith('uk_')) {
    return 'uk'
  }
  return 'en'
}

const IGNORED_IMAGE_PATTERNS = [
  /\/logo(?:\.[a-z0-9]+)?$/i,
  /favicon/i,
  /avatars\.githubusercontent\.com/i,
  /^https?:\/\/github\.com\/[^/]+\.png(?:\?.*)?$/i,
  /img\.shields\.io/i,
  /^data:image\/svg\+xml/i,
]

export function parseXmclBlogPostImages(
  html: string,
  baseUrl = XMCL_BLOG_BASE_URL,
  limit = 4,
): string[] {
  const docStart = html.search(/<div\b[^>]*class="[^"]*\bvp-doc\b[^"]*"[^>]*>/i)
  const mainStart = docStart !== -1 ? docStart : html.search(/<main\b[^>]*>/i)
  const contentHtml = mainStart !== -1 ? html.slice(mainStart) : html
  const mainEnd = contentHtml.search(/<\/main>/i)
  const scopedHtml = mainEnd !== -1 ? contentHtml.slice(0, mainEnd) : contentHtml

  const imgRegex = /<img\b[^>]*>/gi
  const seen = new Set<string>()
  const images: string[] = []
  let match: RegExpExecArray | null

  while ((match = imgRegex.exec(scopedHtml)) !== null && images.length < limit) {
    const tag = match[0]
    const cls = extractAttr(tag, 'class')
    if (/\b(author-pic|avatar|logo)\b/i.test(cls)) continue

    const rawSrc = extractAttr(tag, 'src')
    if (!rawSrc) continue

    let resolved: string
    try {
      resolved = new URL(rawSrc, baseUrl).toString()
    } catch {
      continue
    }

    if (IGNORED_IMAGE_PATTERNS.some((pattern) => pattern.test(resolved))) continue
    if (seen.has(resolved)) continue

    seen.add(resolved)
    images.push(resolved)
  }

  return images
}

export function parseXmclBlogHtml(html: string, baseUrl = XMCL_BLOG_BASE_URL): LauncherNews[] {
  const cardOpenRegex = /<a\b[^>]*class="[^"]*\bblog-card\b[^"]*"[^>]*>/gi
  const matches: Array<{ index: number; openTag: string }> = []
  let match: RegExpExecArray | null
  while ((match = cardOpenRegex.exec(html)) !== null) {
    matches.push({ index: match.index, openTag: match[0] })
  }

  const items: LauncherNews[] = []
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].index
    const end = i + 1 < matches.length ? matches[i + 1].index : html.length
    const cardHtml = html.slice(start, end)
    const href = extractAttr(matches[i].openTag, 'href')
    const title = extractFirstMatch(
      cardHtml,
      /<h2\b[^>]*class="[^"]*\bblog-card-title\b[^"]*"[^>]*>([\s\S]*?)<\/h2>/i,
    )
    if (!href || !title) continue

    const link = new URL(href, baseUrl).toString()
    const category =
      extractFirstMatch(
        cardHtml,
        /<span\b[^>]*class="[^"]*\bcategory-text\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i,
      ) || 'Blog'
    const categoryIcon =
      extractFirstMatch(
        cardHtml,
        /<span\b[^>]*class="[^"]*\bcategory-icon\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i,
      ) || undefined
    const dateLabel =
      extractFirstMatch(
        cardHtml,
        /<span\b[^>]*class="[^"]*\bmeta-date\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i,
      ) || ''
    const description = extractExcerpt(cardHtml)

    items.push({
      title,
      category,
      categoryIcon,
      description,
      date: dateLabel,
      dateLabel,
      source: 'xmcl',
      image: {
        url: '',
        width: 0,
        height: 0,
      },
      images: [],
      link,
    })
  }

  return items
}

async function hydratePostImages(items: LauncherNews[], maxPosts = 8): Promise<LauncherNews[]> {
  const targets = items.slice(0, maxPosts)
  const rest = items.slice(maxPosts)
  const hydrated = await Promise.all(
    targets.map(async (item) => {
      try {
        const resp = await fetch(item.link)
        if (!resp.ok) return item
        const postHtml = await resp.text()
        const images = parseXmclBlogPostImages(postHtml, XMCL_BLOG_BASE_URL, 4)
        return {
          ...item,
          images,
          image: images[0]
            ? { url: images[0], width: 0, height: 0 }
            : item.image,
        }
      } catch {
        return item
      }
    }),
  )
  return [...hydrated, ...rest]
}

async function fetchXmclBlog(locale: 'uk' | 'en'): Promise<LauncherNews[]> {
  const targetUrl = `${XMCL_BLOG_BASE_URL}/${locale}/blog/`
  const resp = await fetch(targetUrl)
  if (resp.ok) {
    const html = await resp.text()
    const parsed = parseXmclBlogHtml(html, XMCL_BLOG_BASE_URL)
    if (parsed.length > 0 || locale === 'en') {
      return hydratePostImages(parsed)
    }
  }
  if (locale !== 'en') {
    const fallbackResp = await fetch(`${XMCL_BLOG_BASE_URL}/en/blog/`)
    if (fallbackResp.ok) {
      const html = await fallbackResp.text()
      return hydratePostImages(parseXmclBlogHtml(html, XMCL_BLOG_BASE_URL))
    }
  }
  return []
}

export function useLauncherNews() {
  const { state } = injection(kSettingsState)
  const blogLocale = computed(() => resolveXmclBlogLocale(state.value?.locale))
  const { data, error, isValidating, mutate } = useSWRV(
    computed(() => `/launcher-news/${blogLocale.value}`),
    async () => {
      try {
        return await fetchXmclBlog(blogLocale.value)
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
