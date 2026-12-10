import { createHash } from 'crypto'
import { createReadStream } from 'fs'
import { readFile, readdir, stat } from 'fs-extra'
import { join } from 'path'
import { pipeline } from 'stream/promises'

const THREASHOLD = 65536 * 20 // 20 chunk ~ 1.310 MB
export async function hashResource(path: string, size: number) {
  if (size > THREASHOLD) {
    const hash = createHash('sha1').setEncoding('hex')
    await pipeline(createReadStream(path), hash)
    return hash.read()
  }
  const hash = createHash('sha1')
    .update(new Uint8Array(await readFile(path)))
    .digest('hex')
  return hash
}

export async function hashAndFiletypeResource(path: string, size: number, dir?: boolean) {
  if (dir) {
    const hash = createHash('sha1')

    const mtimes = [] as number[]
    async function visit(cur: string) {
      const files = await readdir(cur)
      for (const file of files) {
        if (file === '.DS_Store') continue
        const fstat = await stat(join(cur, file)).catch(() => undefined)
        if (fstat) {
          mtimes.push(fstat.mtimeMs)
          hash.update(file)
          if (fstat.isDirectory()) {
            await visit(join(cur, file))
          }
        }
      }
    }

    const fStat = await stat(path).catch(() => undefined)
    if (fStat) {
      mtimes.push(fStat.mtimeMs)
      await visit(path)
      hash.update(new Uint32Array(mtimes))
    }

    return [hash.digest('hex'), 'directory'] as [string, string]
  }
  const { fileTypeFromBuffer } = await import('file-type')
  if (size > THREASHOLD) {
    // Only read the first 4100 bytes for magic-byte file type detection instead
    // of piping the whole archive through fileTypeStream (which scans ZIP data
    // descriptors and allocates non-pooled buffers on every chunk).
    const hash = createHash('sha1').setEncoding('hex')
    let headerChunks: Buffer[] | undefined = []
    let headerLen = 0
    const HEADER_LIMIT = 4100
    const stream = createReadStream(path)
    stream.on('data', (chunk: Buffer | string) => {
      if (!headerChunks) return
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      headerChunks.push(buf)
      headerLen += buf.length
      if (headerLen >= HEADER_LIMIT) {
        const merged = Buffer.concat(headerChunks, Math.min(headerLen, HEADER_LIMIT))
        headerChunks = undefined
        // keep only the capped slice in closure via headerBuf
        headerBuf = merged
      }
    })
    let headerBuf: Buffer | undefined
    await pipeline(stream, hash)
    if (!headerBuf && headerChunks && headerChunks.length > 0) {
      headerBuf = Buffer.concat(headerChunks, Math.min(headerLen, HEADER_LIMIT))
    }
    const detected = headerBuf ? await fileTypeFromBuffer(headerBuf) : undefined
    return [hash.read() as string, detected?.ext ?? ''] as [string, string]
  }
  const buf = await readFile(path)
  const hash = createHash('sha1').update(new Uint8Array(buf)).digest('hex')
  const sample = buf.length > 4100 ? buf.subarray(0, 4100) : buf
  return [hash, (await fileTypeFromBuffer(sample))?.ext ?? ''] as [string, string]
}
