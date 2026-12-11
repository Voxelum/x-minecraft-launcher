import { describe, expect, it } from 'vitest'
import {
  parseXmclBlogHtml,
  parseXmclBlogPostImages,
  resolveXmclBlogLocale,
} from './launcherNews'

describe('resolveXmclBlogLocale', () => {
  it('returns uk for Ukrainian locales', () => {
    expect(resolveXmclBlogLocale('uk')).toBe('uk')
    expect(resolveXmclBlogLocale('uk-UA')).toBe('uk')
    expect(resolveXmclBlogLocale('UK_UA')).toBe('uk')
  })

  it('falls back to en for all other locales', () => {
    expect(resolveXmclBlogLocale('en')).toBe('en')
    expect(resolveXmclBlogLocale('en-US')).toBe('en')
    expect(resolveXmclBlogLocale('de')).toBe('en')
    expect(resolveXmclBlogLocale('zh-CN')).toBe('en')
    expect(resolveXmclBlogLocale(undefined)).toBe('en')
    expect(resolveXmclBlogLocale('')).toBe('en')
  })
})

describe('parseXmclBlogHtml', () => {
  it('parses VitePress blog cards including nested anchor tags inside excerpts', () => {
    const sampleHtml = `
      <a href="/uk/blog/posts/v0-76-0-release" class="blog-card is-featured" data-v-1>
        <div class="blog-card-topline">
          <span class="category-pill">
            <span class="category-icon" aria-hidden="true">🚀</span>
            <span class="category-text">Release</span>
          </span>
          <div class="blog-card-meta">
            <span class="meta-time">7 min read</span>
            <span class="meta-dot">·</span>
            <span class="meta-date">about 8 hours ago</span>
          </div>
        </div>
        <h2 class="blog-card-title">XMCL v0.76.0: Глобальна кастомізація тем</h2>
        <p class="blog-card-excerpt"><PostDetail>
          <p>Раді оголосити про вихід <strong><a href="https://github.com/Voxelum/x-minecraft-launcher/releases/tag/v0.76.0">XMCL v0.76.0</a></strong>!</p>
          <div class="tip custom-block"><p>Extra block</p></div>
        </p>
        <div class="blog-card-footer">
          <div class="blog-card-author">
            <img src="https://github.com/ci010.png" alt="CI010 &amp; BANSAFAn" class="author-pic">
            <span>CI010 &amp; BANSAFAn</span>
          </div>
          <span class="blog-card-link">Read Story →</span>
        </div>
      </a>
      <a href="/en/blog/posts/english-only-post" class="blog-card" data-v-1>
        <div class="blog-card-topline">
          <span class="category-pill">
            <span class="category-text">Announcement</span>
          </span>
          <div class="blog-card-meta">
            <span class="meta-date">Dec 1, 2026</span>
          </div>
        </div>
        <h2 class="blog-card-title">English Fallback Post &amp; Guide</h2>
        <p class="blog-card-excerpt">Simple excerpt without nested paragraphs.</p>
        <div class="blog-card-footer"></div>
      </a>
    `

    const items = parseXmclBlogHtml(sampleHtml)
    expect(items).toHaveLength(2)

    expect(items[0]).toMatchObject({
      title: 'XMCL v0.76.0: Глобальна кастомізація тем',
      category: 'Release',
      categoryIcon: '🚀',
      dateLabel: 'about 8 hours ago',
      description: 'Раді оголосити про вихід XMCL v0.76.0!',
      source: 'xmcl',
      link: 'https://xmcl.app/uk/blog/posts/v0-76-0-release',
    })

    expect(items[1]).toMatchObject({
      title: 'English Fallback Post & Guide',
      category: 'Announcement',
      dateLabel: 'Dec 1, 2026',
      description: 'Simple excerpt without nested paragraphs.',
      source: 'xmcl',
      link: 'https://xmcl.app/en/blog/posts/english-only-post',
    })
  })
})

describe('parseXmclBlogPostImages', () => {
  it('extracts up to 4 unique content screenshots and skips logos and avatars', () => {
    const postHtml = `
      <header><img src="/logo.svg" class="logo"></header>
      <main>
        <div class="vp-doc">
          <img src="https://github.com/ci010.png" class="author-pic">
          <img src="https://github.com/BANSAFAn.png">
          <img src="/blog/v0-76-0/settings-theme.png" alt="Theme">
          <img src="/blog/v0-76-0/settings-sidebar.png" alt="Sidebar">
          <img src="/blog/v0-76-0/settings-theme.png" alt="Duplicate">
          <img src="https://github.com/user-attachments/assets/2e0ea036-9cbb-49ee-a8b2-9ccd8b51ea1f">
          <img src="/blog/v0-76-0/settings-multi-dir.png">
          <img src="/blog/v0-76-0/together-profiles.png">
        </div>
      </main>
    `

    const images = parseXmclBlogPostImages(postHtml)
    expect(images).toEqual([
      'https://xmcl.app/blog/v0-76-0/settings-theme.png',
      'https://xmcl.app/blog/v0-76-0/settings-sidebar.png',
      'https://github.com/user-attachments/assets/2e0ea036-9cbb-49ee-a8b2-9ccd8b51ea1f',
      'https://xmcl.app/blog/v0-76-0/settings-multi-dir.png',
    ])
  })
})
