import { describe, expect, it } from 'vitest'
import { getServerFavicon } from './favicon'

describe('server favicon', () => {
  it('prefers the live favicon and accepts both data URLs and raw base64', () => {
    expect(getServerFavicon('data:image/png;base64,live', 'saved')).toBe('data:image/png;base64,live')
    expect(getServerFavicon('live', 'saved')).toBe('data:image/png;base64,live')
    expect(getServerFavicon('', 'saved')).toBe('data:image/png;base64,saved')
    expect(getServerFavicon(undefined, 'data:image/png;base64,saved')).toBe('data:image/png;base64,saved')
  })

  it('returns no image when neither source has an icon', () => {
    expect(getServerFavicon('', '')).toBe('')
  })
})
