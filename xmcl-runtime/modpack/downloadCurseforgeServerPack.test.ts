import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CurseforgeV1Client, File, Mod } from '@xmcl/curseforge'
import { downloadCurseforgeServerFile, downloadCurseforgeServerPack } from './downloadCurseforgeServerPack'

describe('downloadCurseforgeServerPack', () => {
  let directory: string
  let server: Server
  let url: string
  let requests: string[]
  const content = 'server archive'

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'xmcl-cf-server-'))
    requests = []
    server = createServer((request, response) => {
      requests.push(request.url || '')
      response.writeHead(200, { 'Content-Length': Buffer.byteLength(content) }).end(content)
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Missing test server address')
    url = `http://127.0.0.1:${address.port}/serverfiles.zip`
  })

  afterEach(async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await rm(directory, { recursive: true, force: true })
  })

  function client(modId: number, name: string, serverId: number, checksum?: string, displayName = `${name} 1.2.3`) {
    const project = { id: modId, name } as Mod
    const pack = { id: 10, modId, displayName, serverPackFileId: serverId } as File
    const serverPack = {
      id: serverId, modId, fileName: 'serverfiles.zip', downloadUrl: url,
      fileLength: Buffer.byteLength(content),
      hashes: [{ algo: 1, value: checksum ?? createHash('sha1').update(content).digest('hex') }],
    } as File
    return {
      getMod: vi.fn().mockResolvedValue(project),
      getModFile: vi.fn().mockImplementation(async (_modId, id) => id === 10 ? pack : serverPack),
    } satisfies Pick<CurseforgeV1Client, 'getMod' | 'getModFile'>
  }

  it('downloads the associated server archive directly into modpacks with its modpack version in the filename', async () => {
    const first = client(1, 'First pack', 20)
    const second = client(2, 'Second pack', 21)
    const paths = await Promise.all([
      downloadCurseforgeServerPack(first, 1, 10, directory, {}),
      downloadCurseforgeServerPack(second, 2, 10, directory, {}),
    ])
    expect(paths.map(path => basename(path))).toEqual(['First pack 1.2.3_server_files.zip', 'Second pack 1.2.3_server_files.zip'])
    expect(paths[0]).not.toBe(paths[1])
    expect((await readdir(directory)).sort()).toEqual(['First pack 1.2.3_server_files.zip', 'Second pack 1.2.3_server_files.zip'])
    expect(await Promise.all(paths.map(path => readFile(path, 'utf8')))).toEqual([content, content])
    expect(requests).toEqual(['/serverfiles.zip', '/serverfiles.zip'])
    expect(first.getModFile.mock.calls.map(call => call[1])).toEqual([10, 20])
  })

  it('registers the server archive download as a visible task with download progress', async () => {
    const api = client(1, 'Pack', 20)
    const task = { complete: vi.fn(), fail: vi.fn() }
    const tasks = { create: vi.fn(() => task) } as any
    const resourceManager = {
      getHashByUri: vi.fn().mockResolvedValue(undefined),
      getSnapshotsByHash: vi.fn().mockResolvedValue([]),
      getSnapshot: vi.fn().mockResolvedValue({ sha1: createHash('sha1').update(content).digest('hex') }),
      updateMetadata: vi.fn().mockResolvedValue([]),
    } as any
    const resourceWorker = {
      hash: vi.fn(),
      checksum: vi.fn(),
    } as any

    const path = await downloadCurseforgeServerPack(api, 1, 10, directory, {}, tasks, resourceManager, resourceWorker)

    expect(tasks.create).toHaveBeenCalledWith(expect.objectContaining({
      type: 'installCurseforgeFile',
      projectId: 1,
      fileId: 10,
      filename: 'Pack 1.2.3_server_files.zip',
      title: 'Pack 1.2.3 (Server files)',
    }))
    expect(task.complete).toHaveBeenCalledOnce()
    expect(task.fail).not.toHaveBeenCalled()
    expect(resourceManager.updateMetadata).toHaveBeenCalledWith([expect.objectContaining({
      hash: createHash('sha1').update(content).digest('hex'),
      metadata: { curseforge: { projectId: 1, fileId: 20 } },
      uris: ['curseforge:1:20'],
    })])
    expect(path).toBe(join(directory, 'Pack 1.2.3_server_files.zip'))
  })

  it('reuses a validated shared resource-cache file without creating a download task', async () => {
    const api = client(1, 'Pack', 20)
    const cacheDirectory = join(directory, 'resource-cache')
    await mkdir(cacheDirectory)
    const cachedPath = join(cacheDirectory, 'serverfiles.zip')
    await writeFile(cachedPath, content)
    const sha1 = createHash('sha1').update(content).digest('hex')
    const snapshot = { sha1 } as any
    const resourceManager = {
      getHashByUri: vi.fn().mockResolvedValue(sha1),
      getSnapshotsByHash: vi.fn().mockResolvedValue([snapshot]),
      validateSnapshotFile: vi.fn().mockResolvedValue({ path: cachedPath, size: Buffer.byteLength(content) }),
      getSnapshot: vi.fn().mockResolvedValue({ sha1 }),
      updateMetadata: vi.fn().mockResolvedValue([]),
    } as any
    const resourceWorker = { hash: vi.fn().mockResolvedValue(sha1), checksum: vi.fn() } as any
    const tasks = { create: vi.fn() } as any

    const path = await downloadCurseforgeServerPack(api, 1, 10, directory, {}, tasks, resourceManager, resourceWorker)

    expect(path).toBe(join(directory, 'Pack 1.2.3_server_files.zip'))
    expect(await readFile(path, 'utf8')).toBe(content)
    expect(requests).toEqual([])
    expect(tasks.create).not.toHaveBeenCalled()
    expect(resourceManager.getSnapshotsByHash).toHaveBeenCalledWith([sha1])
    expect(resourceWorker.hash).toHaveBeenCalledWith(cachedPath, Buffer.byteLength(content))
  })

  it('reuses a valid archive already present in modpacks without downloading', async () => {
    const api = client(1, 'Pack', 20)
    const destination = join(directory, 'Pack 1.2.3_server_files.zip')
    await writeFile(destination, content)
    const sha1 = createHash('sha1').update(content).digest('hex')
    const resourceManager = {
      getHashByUri: vi.fn().mockResolvedValue(undefined),
      getSnapshotsByHash: vi.fn().mockResolvedValue([]),
      getSnapshot: vi.fn().mockResolvedValue({ sha1 }),
      updateMetadata: vi.fn().mockResolvedValue([]),
    } as any
    const resourceWorker = {
      hash: vi.fn(),
      checksum: vi.fn().mockResolvedValue(sha1),
    } as any
    const tasks = { create: vi.fn() } as any

    await expect(downloadCurseforgeServerPack(api, 1, 10, directory, {}, tasks, resourceManager, resourceWorker))
      .resolves.toBe(destination)

    expect(requests).toEqual([])
    expect(tasks.create).not.toHaveBeenCalled()
  })

  it('strips a trailing zip extension from the CurseForge display name', async () => {
    const api = client(1, 'Project Infinity', 20, undefined, 'Project Infinity 0.1-0.0.52.1.zip')
    const path = await downloadCurseforgeServerPack(api, 1, 10, directory, {})
    expect(basename(path)).toBe('Project Infinity 0.1-0.0.52.1_server_files.zip')
  })

  it('rejects missing server packs without downloading anything', async () => {
    const api = client(1, 'Pack', 20)
    api.getModFile.mockResolvedValueOnce({ id: 10, modId: 1 } as File)
    await expect(downloadCurseforgeServerPack(api, 1, 10, directory, {})).rejects.toThrow('no server pack')
    expect(requests).toEqual([])
    expect(await readdir(directory)).toEqual([])
  })

  it('rejects a server file belonging to a different project', async () => {
    const api = client(1, 'Pack', 20)
    api.getModFile.mockResolvedValueOnce({ id: 10, modId: 1, serverPackFileId: 20 } as File)
    api.getModFile.mockResolvedValueOnce({ id: 20, modId: 2, fileName: 'serverfiles.zip' } as File)
    await expect(downloadCurseforgeServerPack(api, 1, 10, directory, {})).rejects.toThrow('mismatched server pack')
    expect(requests).toEqual([])
  })

  it('removes a corrupted download and reports the integrity error', async () => {
    await expect(downloadCurseforgeServerPack(client(1, 'Pack', 20, 'bad'), 1, 10, directory, {}))
      .rejects.toThrow('checksum does not match')
    expect(await readdir(directory)).toEqual([])
  })

  it('safely stages concurrent downloads of the same pack without leaving temporary files', async () => {
    const api = client(1, '../Pack', 20)
    const paths = await Promise.all([
      downloadCurseforgeServerPack(api, 1, 10, directory, {}),
      downloadCurseforgeServerPack(api, 1, 10, directory, {}),
    ])
    expect(paths[0]).toBe(paths[1])
    expect(paths.map(path => basename(path))).toEqual(['Pack 1.2.3_server_files.zip', 'Pack 1.2.3_server_files.zip'])
    expect(await readdir(directory)).toEqual(['Pack 1.2.3_server_files.zip'])
    expect(await Promise.all(paths.map(path => readFile(path, 'utf8')))).toEqual([content, content])
  })

  it('downloads a specific CurseForge file directly when it is itself the server archive', async () => {
    const serverFile = {
      id: 10, modId: 1, displayName: 'Test Pack 1.2.3 Server', fileName: 'serverfiles.zip', downloadUrl: url,
      fileLength: Buffer.byteLength(content),
      hashes: [{ algo: 1, value: createHash('sha1').update(content).digest('hex') }],
    } as File
    const direct = {
      getMod: vi.fn().mockResolvedValue({ id: 1, name: 'Test Pack' } as Mod),
      getModFile: vi.fn().mockResolvedValue(serverFile),
    } satisfies Pick<CurseforgeV1Client, 'getMod' | 'getModFile'>
    const path = await downloadCurseforgeServerFile(direct, 1, 10, directory, {})
    expect(basename(path)).toBe('Test Pack 1.2.3 Server_server_files.zip')
    expect(await readFile(path, 'utf8')).toBe(content)
  })

  it('rejects a specific CurseForge file that is not a ZIP archive', async () => {
    const notZip = {
      id: 10, modId: 1, displayName: 'Test Pack', fileName: 'pack.jar', downloadUrl: url,
      fileLength: Buffer.byteLength(content),
      hashes: [{ algo: 1, value: createHash('sha1').update(content).digest('hex') }],
    } as File
    const direct = {
      getMod: vi.fn().mockResolvedValue({ id: 1, name: 'Test Pack' } as Mod),
      getModFile: vi.fn().mockResolvedValue(notZip),
    } satisfies Pick<CurseforgeV1Client, 'getMod' | 'getModFile'>
    await expect(downloadCurseforgeServerFile(direct, 1, 10, directory, {})).rejects.toThrow('not a ZIP archive')
  })

  it('rejects a specific CurseForge file belonging to another project', async () => {
    const foreign = {
      id: 10, modId: 2, displayName: 'Other Pack', fileName: 'serverfiles.zip', downloadUrl: url,
      fileLength: Buffer.byteLength(content),
      hashes: [{ algo: 1, value: createHash('sha1').update(content).digest('hex') }],
    } as File
    const direct = {
      getMod: vi.fn().mockResolvedValue({ id: 1, name: 'Test Pack' } as Mod),
      getModFile: vi.fn().mockResolvedValue(foreign),
    } satisfies Pick<CurseforgeV1Client, 'getMod' | 'getModFile'>
    await expect(downloadCurseforgeServerFile(direct, 1, 10, directory, {})).rejects.toThrow('mismatched modpack')
  })
})
