import { describe, it, expect } from 'vitest'
import { createServer, IncomingMessage, ServerResponse, Server } from 'http'
import { mkdtemp, rm, writeFile, mkdir, readFile, readdir } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { downloadStaged } from './downloadStaged'

interface RouteSpec {
  status?: number
  body?: Buffer | string
  headers?: Record<string, string>
  handle?: (req: IncomingMessage, res: ServerResponse) => void
}

async function startServer(routes: Record<string, RouteSpec>) {
  const server: Server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0]
    const route = routes[path]
    if (!route) {
      res.writeHead(404)
      res.end('not found')
      return
    }
    if (route.handle) {
      route.handle(req, res)
      return
    }
    res.writeHead(route.status ?? 200, route.headers ?? {})
    res.end(route.body ?? '')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as any).port
  return { server, baseUrl: `http://127.0.0.1:${port}` }
}

async function tempDir() {
  return mkdtemp(join(tmpdir(), 'xmcl-staged-'))
}

describe('downloadStaged', () => {
  it('writes to a .pending file and renames into the destination on success', async () => {
    const content = 'hello'
    const { server, baseUrl } = await startServer({
      '/a': {
        status: 200,
        body: content,
        headers: { 'Content-Length': '5' },
      },
    })
    const dir = await tempDir()
    try {
      const dest = join(dir, 'a.bin')
      await downloadStaged({ url: `${baseUrl}/a`, destination: dest })
      expect(await readdir(dir)).toEqual(['a.bin'])
      expect((await readFile(dest)).toString()).toBe(content)
    } finally {
      server.close()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('cleans up .pending and does not create destination when the download fails', async () => {
    const { server, baseUrl } = await startServer({
      '/x': { status: 500, body: 'oops' },
    })
    const dir = await tempDir()
    try {
      const dest = join(dir, 'x.bin')
      await expect(downloadStaged({ url: `${baseUrl}/x`, destination: dest })).rejects.toThrow()
      expect(await readdir(dir)).toEqual([])
    } finally {
      server.close()
      await rm(dir, { recursive: true, force: true })
    }
  }, 30_000)

  it('replaces an existing destination on success', async () => {
    const newContent = 'NEW'
    const { server, baseUrl } = await startServer({
      '/a': { status: 200, body: newContent, headers: { 'Content-Length': '3' } },
    })
    const dir = await tempDir()
    try {
      const dest = join(dir, 'a.bin')
      await mkdir(dir, { recursive: true })
      await writeFile(dest, 'OLD')

      await downloadStaged({ url: `${baseUrl}/a`, destination: dest })

      expect((await readFile(dest)).toString()).toBe(newContent)
      expect(await readdir(dir)).toEqual(['a.bin'])
    } finally {
      server.close()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('keeps the old destination when cancelled during verification', async () => {
    const { server, baseUrl } = await startServer({ '/a': { body: 'new' } })
    const dir = await tempDir()
    const destination = join(dir, 'pack.jar')
    const controller = new AbortController()
    const reason = new Error('cancelled during verification')
    try {
      await writeFile(destination, 'old')
      await expect(downloadStaged({ url: `${baseUrl}/a`, destination, signal: controller.signal }, {
        async verify(pending) {
          expect(await readFile(pending, 'utf8')).toBe('new')
          expect(await readFile(destination, 'utf8')).toBe('old')
          controller.abort(reason)
        },
      })).rejects.toBe(reason)
      expect(await readFile(destination, 'utf8')).toBe('old')
      expect(await readdir(dir)).toEqual(['pack.jar'])
    } finally {
      server.close()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it.each([false, true])('isolates overlapping downloads (abort first: %s)', async (abortFirst) => {
    const firstRequest = Promise.withResolvers<ServerResponse>()
    const { server, baseUrl } = await startServer({
      '/first': {
        handle: (_req, res) => firstRequest.resolve(res),
      },
      '/second': { body: 'SECOND', headers: { 'Content-Length': '6' } },
    })
    const dir = await tempDir()
    const destination = join(dir, 'same.zip')
    const firstController = new AbortController()
    // Keep the original legacy path untouched, even when another attempt fails.
    await writeFile(destination + '.pending', 'unrelated')
    const first = Promise.allSettled([
      downloadStaged({ url: `${baseUrl}/first`, destination, signal: firstController.signal }),
    ])
    try {
      const response = await firstRequest.promise
      response.writeHead(200, { 'Content-Length': '5' })
      response.write('FI')
      await downloadStaged({ url: `${baseUrl}/second`, destination })
      expect(await readFile(destination, 'utf8')).toBe('SECOND')

      if (abortFirst) firstController.abort()
      else response.end('RST')
      const [result] = await first
      if (abortFirst) {
        expect(result.status).toBe('rejected')
        expect(await readFile(destination, 'utf8')).toBe('SECOND')
      } else {
        expect(result.status).toBe('fulfilled')
        expect(await readFile(destination, 'utf8')).toBe('FIRST')
      }
      expect(await readFile(destination + '.pending', 'utf8')).toBe('unrelated')
      expect((await readdir(dir)).sort()).toEqual(['same.zip', 'same.zip.pending'])
    } finally {
      firstController.abort()
      await first
      server.close()
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('cleans up after a failed rename without removing the destination directory', async () => {
    const { server, baseUrl } = await startServer({
      '/a': { body: 'NEW', headers: { 'Content-Length': '3' } },
    })
    const dir = await tempDir()
    const destination = join(dir, 'a.zip')
    try {
      await mkdir(destination)
      await writeFile(join(destination, 'keep.txt'), 'my data')
      await expect(downloadStaged({ url: `${baseUrl}/a`, destination })).rejects.toThrow()
      expect(await readFile(join(destination, 'keep.txt'), 'utf8')).toBe('my data')
      expect(await readdir(dir)).toEqual(['a.zip'])
    } finally {
      server.close()
      await rm(dir, { recursive: true, force: true })
    }
  })
})
