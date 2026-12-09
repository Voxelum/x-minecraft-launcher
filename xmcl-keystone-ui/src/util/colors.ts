import { isParsableColor, parseColor, RGBtoHex } from 'vuetify/lib/util/colorUtils.js'

export function areColorsEqual(first: string, second: string): boolean {
  const current = first.trim()
  const expected = second.trim()
  if (current.toLowerCase() === expected.toLowerCase()) return true
  if (!isParsableColor(current) || !isParsableColor(expected)) return false
  const normalize = (color: string) => {
    const parsed = parseColor(color)
    return RGBtoHex({ ...parsed, a: parsed.a ?? 1 })
  }
  return normalize(current) === normalize(expected)
}
