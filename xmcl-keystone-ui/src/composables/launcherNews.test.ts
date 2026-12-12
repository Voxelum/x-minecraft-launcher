import { describe, expect, it } from 'vitest'
import {
  buildLauncherNewsUrl,
  normalizeLauncherNewsItem,
} from './launcherNews'

describe('buildLauncherNewsUrl', () => {
  it('appends locale and environment query params to api.xmcl.app/news', () => {
    const url = buildLauncherNewsUrl('uk-UA', {
      version: '0.76.0',
      osRelease: '10.0',
      os: 'windows',
      arch: 'x64',
      env: 'raw',
      build: 123,
    })
    const parsed = new URL(url)
    expect(parsed.origin).toBe('https://api.xmcl.app')
    expect(parsed.pathname).toBe('/news')
    expect(parsed.searchParams.get('locale')).toBe('uk-UA')
    expect(parsed.searchParams.get('version')).toBe('0.76.0')
    expect(parsed.searchParams.get('build')).toBe('123')
  })

  it('omits optional params when not provided', () => {
    expect(buildLauncherNewsUrl()).toBe('https://api.xmcl.app/news')
  })
})

describe('normalizeLauncherNewsItem', () => {
  it('normalizes valid API news items and defaults source and primary image', () => {
    const item = normalizeLauncherNewsItem({
      title: 'XMCL v0.76.0',
      category: 'Release',
      categoryIcon: '🚀',
      description: 'Global theme customization',
      date: '2026-12-10',
      images: [
        'https://xmcl.app/blog/v0-76-0/settings-sidebar.png',
        'https://xmcl.app/blog/v0-76-0/settings-theme.png',
      ],
      link: 'https://xmcl.app/en/blog/posts/v0-76-0-release',
    })

    expect(item).toEqual({
      title: 'XMCL v0.76.0',
      category: 'Release',
      categoryIcon: '🚀',
      description: 'Global theme customization',
      date: '2026-12-10',
      dateLabel: undefined,
      source: 'xmcl',
      image: {
        url: 'https://xmcl.app/blog/v0-76-0/settings-sidebar.png',
        width: 0,
        height: 0,
      },
      images: [
        'https://xmcl.app/blog/v0-76-0/settings-sidebar.png',
        'https://xmcl.app/blog/v0-76-0/settings-theme.png',
      ],
      link: 'https://xmcl.app/en/blog/posts/v0-76-0-release',
      author: undefined,
    })
  })

  it('returns null for malformed items without title or link', () => {
    expect(normalizeLauncherNewsItem({ title: 'No link' })).toBeNull()
    expect(normalizeLauncherNewsItem({ link: 'https://xmcl.app' })).toBeNull()
  })
})
