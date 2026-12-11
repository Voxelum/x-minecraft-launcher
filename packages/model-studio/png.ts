import { deflateSync, inflateSync } from 'node:zlib'

const PNG_SIGNATURE = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function writeUint32BE(buf: Uint8Array, offset: number, value: number): void {
  buf[offset] = (value >>> 24) & 0xff
  buf[offset + 1] = (value >>> 16) & 0xff
  buf[offset + 2] = (value >>> 8) & 0xff
  buf[offset + 3] = value & 0xff
}

function readUint32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset]! << 24) |
      (buf[offset + 1]! << 16) |
      (buf[offset + 2]! << 8) |
      buf[offset + 3]!) >>> 0
  )
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length)
  writeUint32BE(chunk, 0, data.length)
  chunk[4] = type.charCodeAt(0)
  chunk[5] = type.charCodeAt(1)
  chunk[6] = type.charCodeAt(2)
  chunk[7] = type.charCodeAt(3)
  chunk.set(data, 8)
  const crc = crc32(chunk.subarray(4, 8 + data.length))
  writeUint32BE(chunk, 8 + data.length, crc)
  return chunk
}

/**
 * Encode an RGBA byte buffer into a standard 8-bit RGBA PNG (`Uint8Array`).
 */
export function encodePng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`Invalid PNG dimensions: ${width}x${height}`)
  }
  if (rgba.length !== width * height * 4) {
    throw new Error(`RGBA buffer length mismatch: expected ${width * height * 4}, got ${rgba.length}`)
  }

  const ihdr = new Uint8Array(13)
  writeUint32BE(ihdr, 0, width)
  writeUint32BE(ihdr, 4, height)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type: RGBA
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filter
  ihdr[12] = 0 // interlace

  const stride = width * 4
  const raw = new Uint8Array((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    const rowOut = y * (stride + 1)
    raw[rowOut] = 0 // filter type 0 (None)
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowOut + 1)
  }

  const compressed = new Uint8Array(deflateSync(raw))
  const ihdrChunk = makeChunk('IHDR', ihdr)
  const idatChunk = makeChunk('IDAT', compressed)
  const iendChunk = makeChunk('IEND', new Uint8Array(0))

  const out = new Uint8Array(
    PNG_SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  )
  let offset = 0
  out.set(PNG_SIGNATURE, offset); offset += PNG_SIGNATURE.length
  out.set(ihdrChunk, offset); offset += ihdrChunk.length
  out.set(idatChunk, offset); offset += idatChunk.length
  out.set(iendChunk, offset)
  return out
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

function unfilterScanlines(raw: Uint8Array, width: number, height: number, bytesPerPixel: number, scanlineBytes: number): Uint8Array {
  const expected = (scanlineBytes + 1) * height
  if (raw.length < expected) {
    throw new Error(`Truncated PNG image data: expected at least ${expected} bytes, got ${raw.length}`)
  }
  const out = new Uint8Array(scanlineBytes * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (scanlineBytes + 1)]!
    const srcRow = y * (scanlineBytes + 1) + 1
    const dstRow = y * scanlineBytes
    const prevRow = (y - 1) * scanlineBytes

    for (let x = 0; x < scanlineBytes; x++) {
      const val = raw[srcRow + x]!
      const left = x >= bytesPerPixel ? out[dstRow + x - bytesPerPixel]! : 0
      const up = y > 0 ? out[prevRow + x]! : 0
      const upLeft = (y > 0 && x >= bytesPerPixel) ? out[prevRow + x - bytesPerPixel]! : 0

      let recon: number
      switch (filter) {
        case 0: recon = val; break
        case 1: recon = (val + left) & 0xff; break
        case 2: recon = (val + up) & 0xff; break
        case 3: recon = (val + ((left + up) >>> 1)) & 0xff; break
        case 4: recon = (val + paethPredictor(left, up, upLeft)) & 0xff; break
        default:
          throw new Error(`Unsupported PNG filter type: ${filter}`)
      }
      out[dstRow + x] = recon
    }
  }
  return out
}

export interface DecodedPng {
  width: number
  height: number
  rgba: Uint8Array
}

/**
 * Decode a non-interlaced PNG (color types 0 Gray, 2 RGB, 3 Indexed/Palette, 4 Gray+Alpha, 6 RGBA;
 * bit depths 1/2/4/8/16) into an 8-bit RGBA `Uint8Array`. Covers Minecraft vanilla & mod textures.
 */
export function decodePng(bytes: Uint8Array): DecodedPng {
  if (bytes.length < 8) throw new Error('Invalid PNG: too short')
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) throw new Error('Invalid PNG signature')
  }

  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  let interlace = 0
  let palette: Uint8Array | undefined
  let trns: Uint8Array | undefined
  const idatParts: Uint8Array[] = []

  let offset = 8
  while (offset + 8 <= bytes.length) {
    const length = readUint32BE(bytes, offset)
    const type = String.fromCharCode(
      bytes[offset + 4]!,
      bytes[offset + 5]!,
      bytes[offset + 6]!,
      bytes[offset + 7]!,
    )
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd + 4 > bytes.length) throw new Error(`Truncated PNG chunk: ${type}`)
    const data = bytes.subarray(dataStart, dataEnd)

    if (type === 'IHDR') {
      width = readUint32BE(data, 0)
      height = readUint32BE(data, 4)
      bitDepth = data[8]!
      colorType = data[9]!
      interlace = data[12]!
    } else if (type === 'PLTE') {
      palette = data
    } else if (type === 'tRNS') {
      trns = data
    } else if (type === 'IDAT') {
      idatParts.push(data)
    } else if (type === 'IEND') {
      break
    }
    offset = dataEnd + 4
  }

  if (width <= 0 || height <= 0) throw new Error('PNG missing valid IHDR')
  if (interlace !== 0) throw new Error('Interlaced PNG is not supported')

  const totalIdat = idatParts.reduce((sum, part) => sum + part.length, 0)
  const compressed = new Uint8Array(totalIdat)
  let pos = 0
  for (const part of idatParts) {
    compressed.set(part, pos)
    pos += part.length
  }
  const raw = new Uint8Array(inflateSync(compressed))

  const channelsMap: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
  const channels = channelsMap[colorType]
  if (!channels) throw new Error(`Unsupported PNG color type: ${colorType}`)

  const bitsPerPixel = channels * bitDepth
  const bytesPerPixel = Math.max(1, Math.ceil(bitsPerPixel / 8))
  const scanlineBytes = Math.ceil((width * bitsPerPixel) / 8)
  const pixels = unfilterScanlines(raw, width, height, bytesPerPixel, scanlineBytes)

  const rgba = new Uint8Array(width * height * 4)

  const readSample = (rowOffset: number, x: number): number => {
    if (bitDepth === 8) return pixels[rowOffset + x]!
    if (bitDepth === 16) return pixels[rowOffset + x * 2]!
    const samplesPerByte = 8 / bitDepth
    const byteVal = pixels[rowOffset + Math.floor(x / samplesPerByte)]!
    const shift = 8 - bitDepth - (x % samplesPerByte) * bitDepth
    const mask = (1 << bitDepth) - 1
    return (byteVal >>> shift) & mask
  }

  const scaleTo8 = (val: number): number => {
    if (bitDepth === 8 || bitDepth === 16) return val
    const max = (1 << bitDepth) - 1
    return Math.round((val * 255) / max)
  }

  for (let y = 0; y < height; y++) {
    const rowOffset = y * scanlineBytes
    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4
      if (colorType === 6) {
        const step = bitDepth === 16 ? 2 : 1
        const base = rowOffset + x * 4 * step
        rgba[dst] = pixels[base]!
        rgba[dst + 1] = pixels[base + step]!
        rgba[dst + 2] = pixels[base + step * 2]!
        rgba[dst + 3] = pixels[base + step * 3]!
      } else if (colorType === 2) {
        const step = bitDepth === 16 ? 2 : 1
        const base = rowOffset + x * 3 * step
        const r = pixels[base]!
        const g = pixels[base + step]!
        const b = pixels[base + step * 2]!
        let a = 255
        if (trns && trns.length >= 6) {
          const tr = bitDepth === 16 ? trns[0]! : trns[1]!
          const tg = bitDepth === 16 ? trns[2]! : trns[3]!
          const tb = bitDepth === 16 ? trns[4]! : trns[5]!
          if (r === tr && g === tg && b === tb) a = 0
        }
        rgba[dst] = r
        rgba[dst + 1] = g
        rgba[dst + 2] = b
        rgba[dst + 3] = a
      } else if (colorType === 3) {
        if (!palette) throw new Error('Indexed PNG missing PLTE chunk')
        const idx = readSample(rowOffset, x)
        rgba[dst] = palette[idx * 3] ?? 0
        rgba[dst + 1] = palette[idx * 3 + 1] ?? 0
        rgba[dst + 2] = palette[idx * 3 + 2] ?? 0
        rgba[dst + 3] = trns && idx < trns.length ? trns[idx]! : 255
      } else if (colorType === 0) {
        const rawGray = readSample(rowOffset, x)
        const g = scaleTo8(rawGray)
        let a = 255
        if (trns && trns.length >= 2) {
          const tg = bitDepth === 16 ? trns[0]! : trns[1]!
          if (rawGray === tg) a = 0
        }
        rgba[dst] = g
        rgba[dst + 1] = g
        rgba[dst + 2] = g
        rgba[dst + 3] = a
      } else if (colorType === 4) {
        const step = bitDepth === 16 ? 2 : 1
        const base = rowOffset + x * 2 * step
        const g = pixels[base]!
        const a = pixels[base + step]!
        rgba[dst] = g
        rgba[dst + 1] = g
        rgba[dst + 2] = g
        rgba[dst + 3] = a
      }
    }
  }

  return { width, height, rgba }
}

export function pngToDataUrl(png: Uint8Array): string {
  return `data:image/png;base64,${Buffer.from(png).toString('base64')}`
}

export function dataUrlToPng(dataUrl: string): Uint8Array {
  const match = /^data:image\/png;base64,(.+)$/i.exec(dataUrl.trim())
  const b64 = match ? match[1]! : dataUrl.trim()
  return new Uint8Array(Buffer.from(b64, 'base64'))
}
