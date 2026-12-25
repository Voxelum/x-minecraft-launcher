import { CurseforgeV1Client, HashAlgo, getCurseforgeFileDownloadUrls, type File } from '@xmcl/curseforge'
import type { DownloadBaseOptions } from '@xmcl/file-transfer'
import { diagnoseFile, onDownloadSingle } from '@xmcl/installer'
import type { ResourceManager } from '@xmcl/resource'
import {
  getCurseforgeFileUri,
  type InstallCurseforgeFileTask,
  type InstallCurseforgeFileTrackerEvents,
} from '@xmcl/runtime-api'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, rename, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import filenamify from 'filenamify'
import type { Tasks } from '~/infra'
import type { ResourceWorker } from '~/resource'
import { hardLinkFiles } from '~/util/fs'
import { getTracker } from '~/util/taskHelper'
import { downloadStaged } from '../market/downloadStaged'

async function registerServerPackResource(
  resourceManager: ResourceManager | undefined,
  path: string,
  uri: string,
  projectId: number,
  fileId: number,
): Promise<void> {
  if (!resourceManager) return
  // Resource indexing is an optimization. A failure to index must not turn a
  // successfully downloaded server archive into a failed download.
  try {
    const snapshot = await resourceManager.getSnapshot(path)
    if (snapshot) {
      await resourceManager.updateMetadata([{
        hash: snapshot.sha1,
        metadata: { curseforge: { projectId, fileId } },
        uris: [uri],
      }])
    }
  } catch {
    // The archive remains usable; it simply won't be available to the shared
    // resource cache until the next successful indexing pass.
  }
}
/**
 * Shared tail of the CurseForge server downloads: resolve the cache and
 * destination shortcuts, then stage-download the already-validated archive
 * with size and checksum verification before publishing it.
 */
async function downloadResolvedServerArchive(
  modId: number,
  serverFile: File,
  version: string,
  task: { key: string; fileId: number; title: string },
  directory: string,
  options: DownloadBaseOptions,
  tasks?: Tasks,
  resourceManager?: ResourceManager,
  resourceWorker?: ResourceWorker,
): Promise<string> {
  const filename = `${version}_server_files.zip`
  await mkdir(directory, { recursive: true })
  const destination = join(directory, filename)
  const uri = getCurseforgeFileUri(serverFile)
  const sha1 = (serverFile.hashes.find(hash => hash.algo === HashAlgo.Sha1)?.value
    ?? (resourceManager ? await resourceManager.getHashByUri(uri) : undefined))?.toLowerCase()
  const md5 = serverFile.hashes.find(hash => hash.algo === HashAlgo.Md5)?.value.toLowerCase()

  // Match the normal instance market downloader: first reuse a validated
  // resource snapshot from the shared cache, then validate a file already at
  // the requested destination. Cache hits never create a download task.
  if (resourceManager && resourceWorker && sha1) {
    const snapshots = await resourceManager.getSnapshotsByHash([sha1])
    for (const snapshot of snapshots) {
      const cachedFile = await resourceManager.validateSnapshotFile(snapshot)
      if (!cachedFile || cachedFile.size !== serverFile.fileLength) continue
      if ((await resourceWorker.hash(cachedFile.path, cachedFile.size)) !== sha1) continue
      await hardLinkFiles(cachedFile.path, destination)
      await registerServerPackResource(resourceManager, destination, uri, modId, serverFile.id)
      return destination
    }
  }

  if (resourceWorker) {
    const expectedHash = sha1 || md5
    const algorithm = sha1 ? 'sha1' : md5 ? 'md5' : undefined
    if (expectedHash && algorithm) {
      const localSize = await stat(destination).then(value => value.size, () => -1)
      if (localSize === serverFile.fileLength) {
        const issue = await diagnoseFile({
          file: destination,
          expectedChecksum: expectedHash,
          algorithm,
          role: 'marketFile',
          hint: `CurseForge server pack ${filename}`,
        }, { checksum: (file, algorithm) => resourceWorker.checksum(file, algorithm) })
        if (!issue) {
          await registerServerPackResource(resourceManager, destination, uri, modId, serverFile.id)
          return destination
        }
      }
    }
  }

  // Each concurrent download gets a unique staging file. Only the verified
  // archive is published to /modpacks.
  const staging = join(directory, `.${filename}.${randomUUID()}`)
  let downloadTask: ReturnType<Tasks['create']> | undefined
  try {
    downloadTask = tasks?.create<InstallCurseforgeFileTask>({
      type: 'installCurseforgeFile',
      key: task.key,
      projectId: modId,
      fileId: task.fileId,
      filename,
      title: task.title,
    })
    const tracker = downloadTask ? getTracker<InstallCurseforgeFileTrackerEvents>(downloadTask) : undefined
    await downloadStaged({
      ...options,
      tracker: tracker ? onDownloadSingle(tracker, 'download', {}) : undefined,
      url: getCurseforgeFileDownloadUrls(serverFile.id, serverFile.fileName, serverFile.downloadUrl),
      destination: staging,
    })
    if ((await stat(staging)).size !== serverFile.fileLength) {
      throw new Error('The CurseForge server pack size does not match')
    }
    const expected = serverFile.hashes.find(hash => hash.algo === HashAlgo.Sha1)
      ?? serverFile.hashes.find(hash => hash.algo === HashAlgo.Md5)
    if (expected) {
      const digest = createHash(expected.algo === HashAlgo.Sha1 ? 'sha1' : 'md5')
      for await (const chunk of createReadStream(staging)) digest.update(chunk)
      if (digest.digest('hex').toLowerCase() !== expected.value.toLowerCase()) {
        throw new Error('The CurseForge server pack checksum does not match')
      }
    }
    try {
      await rename(staging, destination)
    } catch (error: any) {
      // Windows may refuse to replace an existing destination with rename.
      if (error?.code !== 'EEXIST' && error?.code !== 'EPERM') throw error
      await unlink(destination).catch(() => undefined)
      await rename(staging, destination)
    }
    await registerServerPackResource(resourceManager, destination, uri, modId, serverFile.id)
    downloadTask?.complete()
    return destination
  } catch (error) {
    downloadTask?.fail(error)
    await unlink(staging).catch(() => undefined)
    await unlink(`${staging}.pending`).catch(() => undefined)
    throw error
  }
}

export async function downloadCurseforgeServerPack(
  client: Pick<CurseforgeV1Client, 'getMod' | 'getModFile'>,
  modId: number,
  fileId: number,
  directory: string,
  options: DownloadBaseOptions,
  tasks?: Tasks,
  resourceManager?: ResourceManager,
  resourceWorker?: ResourceWorker,
): Promise<string> {
  if (!Number.isSafeInteger(modId) || modId <= 0 || !Number.isSafeInteger(fileId) || fileId <= 0) {
    throw new TypeError('Invalid CurseForge project or file ID')
  }

  const [project, file] = await Promise.all([client.getMod(modId), client.getModFile(modId, fileId)])
  if (project.id !== modId || file.id !== fileId || file.modId !== modId) {
    throw new Error('CurseForge returned a mismatched modpack')
  }
  const serverFileId = file.serverPackFileId
  if (!Number.isSafeInteger(serverFileId) || !serverFileId || serverFileId <= 0) {
    throw new Error('This CurseForge modpack file has no server pack')
  }
  const serverFile = await client.getModFile(modId, serverFileId)
  if (serverFile.id !== serverFileId || serverFile.modId !== modId) {
    throw new Error('CurseForge returned a mismatched server pack')
  }
  if (!serverFile.fileName.toLowerCase().endsWith('.zip')) {
    throw new Error('The CurseForge server pack is not a ZIP archive')
  }

  // CurseForge's displayName already contains both the modpack name and version.
  // Do not prepend project.name again, otherwise the name is duplicated.
  const displayName = (file.displayName || String(fileId)).replace(/\.zip$/i, '')
  const version = filenamify(displayName, { replacement: '_' }).slice(0, 180) || String(fileId)
  return downloadResolvedServerArchive(
    modId, serverFile, version,
    { key: `installCurseforgeServerPack-${modId}-${fileId}`, fileId, title: `${displayName} (Server files)` },
    directory, options, tasks, resourceManager, resourceWorker,
  )
}

/**
 * Download a specific CurseForge file that is itself a server archive. The
 * file-listing endpoint omits server-pack entries, so the additional server
 * uploads linked to a release (e.g. `alternateFileId`) are fetched by their
 * own id and installed directly.
 */
export async function downloadCurseforgeServerFile(
  client: Pick<CurseforgeV1Client, 'getMod' | 'getModFile'>,
  modId: number,
  fileId: number,
  directory: string,
  options: DownloadBaseOptions,
  tasks?: Tasks,
  resourceManager?: ResourceManager,
  resourceWorker?: ResourceWorker,
): Promise<string> {
  if (!Number.isSafeInteger(modId) || modId <= 0 || !Number.isSafeInteger(fileId) || fileId <= 0) {
    throw new TypeError('Invalid CurseForge project or file ID')
  }

  const [project, file] = await Promise.all([client.getMod(modId), client.getModFile(modId, fileId)])
  if (project.id !== modId || file.id !== fileId || file.modId !== modId) {
    throw new Error('CurseForge returned a mismatched modpack')
  }
  if (!file.fileName.toLowerCase().endsWith('.zip')) {
    throw new Error('The CurseForge server file is not a ZIP archive')
  }

  const displayName = (file.displayName || String(fileId)).replace(/\.zip$/i, '')
  const version = filenamify(displayName, { replacement: '_' }).slice(0, 180) || String(fileId)
  return downloadResolvedServerArchive(
    modId, file, version,
    { key: `installCurseforgeServerFile-${modId}-${fileId}`, fileId, title: `${displayName} (Server files)` },
    directory, options, tasks, resourceManager, resourceWorker,
  )
}
