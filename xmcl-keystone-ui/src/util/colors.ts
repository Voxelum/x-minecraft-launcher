export interface ParsedColor {
  r: number
  g: number
  b: number
  a?: number
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)))
}

function clampAlpha(n: number): number {
  return Math.max(0, Math.min(1, n))
}

function parseHexColor(value: string): ParsedColor | undefined {
  const hex = value.slice(1)
  if (hex.length === 3 || hex.length === 4) {
    if (!/^[0-9a-fA-F]+$/.test(hex)) return undefined
    const r = parseInt(hex[0] + hex[0], 16)
    const g = parseInt(hex[1] + hex[1], 16)
    const b = parseInt(hex[2] + hex[2], 16)
    const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : undefined
    return a === undefined ? { r, g, b } : { r, g, b, a }
  }
  if (hex.length === 6 || hex.length === 8) {
    if (!/^[0-9a-fA-F]+$/.test(hex)) return undefined
    const r = parseInt(hex.slice(0, 2), 16)
    const g = parseInt(hex.slice(2, 4), 16)
    const b = parseInt(hex.slice(4, 6), 16)
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : undefined
    return a === undefined ? { r, g, b } : { r, g, b, a }
  }
  return undefined
}

function parseRgbColor(value: string): ParsedColor | undefined {
  const match = value.match(/^rgba?\(([^)]+)\)$/i)
  if (!match) return undefined
  const body = match[1].trim()
  let rgbPart = body
  let alphaPart: string | undefined
  if (body.includes("/")) {
    const [left, right, ...rest] = body.split("/")
    if (rest.length > 0) return undefined
    rgbPart = left.trim()
    alphaPart = right.trim()
  }
  const parts = rgbPart.includes(",")
    ? rgbPart.split(",").map((s) => s.trim())
    : rgbPart.split(/\s+/).filter(Boolean)
  if (parts.length === 4 && alphaPart === undefined) {
    alphaPart = parts.pop()
  }
  if (parts.length !== 3) return undefined
  const channels = parts.map((part) => {
    if (part.endsWith("%")) {
      const pct = Number(part.slice(0, -1))
      return Number.isFinite(pct) ? clampByte((pct / 100) * 255) : NaN
    }
    const num = Number(part)
    return Number.isFinite(num) ? clampByte(num) : NaN
  })
  if (channels.some(Number.isNaN)) return undefined
  let a: number | undefined
  if (alphaPart !== undefined) {
    if (alphaPart.endsWith("%")) {
      const pct = Number(alphaPart.slice(0, -1))
      if (!Number.isFinite(pct)) return undefined
      a = clampAlpha(pct / 100)
    } else {
      const num = Number(alphaPart)
      if (!Number.isFinite(num)) return undefined
      a = clampAlpha(num)
    }
  }
  return a === undefined
    ? { r: channels[0], g: channels[1], b: channels[2] }
    : { r: channels[0], g: channels[1], b: channels[2], a }
}

function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const hue = ((h % 360) + 360) % 360
  const c = (1 - Math.abs(2 * l - 1)) * s
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1))
  const m = l - c / 2
  let r1 = 0
  let g1 = 0
  let b1 = 0
  if (hue < 60) [r1, g1, b1] = [c, x, 0]
  else if (hue < 120) [r1, g1, b1] = [x, c, 0]
  else if (hue < 180) [r1, g1, b1] = [0, c, x]
  else if (hue < 240) [r1, g1, b1] = [0, x, c]
  else if (hue < 300) [r1, g1, b1] = [x, 0, c]
  else [r1, g1, b1] = [c, 0, x]
  return {
    r: clampByte((r1 + m) * 255),
    g: clampByte((g1 + m) * 255),
    b: clampByte((b1 + m) * 255),
  }
}

function parseHslColor(value: string): ParsedColor | undefined {
  const match = value.match(/^hsla?\(([^)]+)\)$/i)
  if (!match) return undefined
  const body = match[1].trim()
  let hslPart = body
  let alphaPart: string | undefined
  if (body.includes("/")) {
    const [left, right, ...rest] = body.split("/")
    if (rest.length > 0) return undefined
    hslPart = left.trim()
    alphaPart = right.trim()
  }
  const parts = hslPart.includes(",")
    ? hslPart.split(",").map((s) => s.trim())
    : hslPart.split(/\s+/).filter(Boolean)
  if (parts.length === 4 && alphaPart === undefined) {
    alphaPart = parts.pop()
  }
  if (parts.length !== 3) return undefined
  const h = Number(parts[0].replace(/deg$/i, ""))
  if (!parts[1].endsWith("%") || !parts[2].endsWith("%")) return undefined
  const s = Number(parts[1].slice(0, -1)) / 100
  const l = Number(parts[2].slice(0, -1)) / 100
  if (!Number.isFinite(h) || !Number.isFinite(s) || !Number.isFinite(l)) return undefined
  const rgb = hslToRgb(h, Math.max(0, Math.min(1, s)), Math.max(0, Math.min(1, l)))
  if (alphaPart === undefined) return rgb
  const a = alphaPart.endsWith("%")
    ? Number(alphaPart.slice(0, -1)) / 100
    : Number(alphaPart)
  if (!Number.isFinite(a)) return undefined
  return { ...rgb, a: clampAlpha(a) }
}

export function parseColorString(color: string): ParsedColor | undefined {
  const value = color.trim()
  if (!value) return undefined
  if (value.startsWith("#")) return parseHexColor(value)
  if (/^rgba?\(/i.test(value)) return parseRgbColor(value)
  if (/^hsla?\(/i.test(value)) return parseHslColor(value)
  return undefined
}

export function isParsableColor(color: string): boolean {
  return parseColorString(color) !== undefined
}

export function rgbToHex(color: ParsedColor): string {
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, "0").toUpperCase()
  const base = `#${toHex(color.r)}${toHex(color.g)}${toHex(color.b)}`
  if (color.a === undefined) return base
  return `${base}${toHex(color.a * 255)}`
}

export function areColorsEqual(first: string, second: string): boolean {
  const current = first.trim()
  const expected = second.trim()
  if (current.toLowerCase() === expected.toLowerCase()) return true
  const parsedFirst = parseColorString(current)
  const parsedSecond = parseColorString(expected)
  if (!parsedFirst || !parsedSecond) return false
  const normalize = (parsed: ParsedColor) =>
    rgbToHex({ ...parsed, a: parsed.a ?? 1 }).toLowerCase()
  return normalize(parsedFirst) === normalize(parsedSecond)
}
