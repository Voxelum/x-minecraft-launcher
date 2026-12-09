import { createHash } from 'crypto'
import { createReadStream } from 'fs'
import { copyFile, link, lstat, realpath, unlink } from 'fs/promises'
import { ensureDir } from 'fs-extra'
import { basename, dirname, join, resolve } from 'path'
import { pipeline } from 'stream/promises'
import { ResourceDomain } from '@xmcl/resource'
import {
  InstanceShaderPacksService as IInstanceShaderPacksServic,
  InstanceShaderPacksServiceKey,
  ShaderPackLangDocument,
  ShaderPackLangFileInfo,
  ShaderPackLangWriteOptions,
  ShaderPackLangWriteResult,
} from '@xmcl/runtime-api'
import { Inject, LauncherAppKey } from '~/app'
import { kResourceManager } from '~/resource'
import { ExposeServiceKey, ServiceStateManager } from '~/service'
import { decodeShaderLangFile, fillMissingShaderLang, parseShaderLang } from '~/util/shaderPackLang'
import { LauncherApp } from '../app/LauncherApp'
import { AbstractInstanceDomainService } from './AbstractInstanceDomainService'
import {
  TRANSLATION_MARKER_PATH,
  buildTranslatedPackName,
  getShaderLangFileLocale,
  listShaderPackLangEntries,
  readShaderPackLangBuffer,
  resolveShaderLangTargetPath,
  toMcLangCode,
  writeShaderPackLangBuffer,
} from './shaderPackZip'

@ExposeServiceKey(InstanceShaderPacksServiceKey)
export class InstanceShaderPacksService extends AbstractInstanceDomainService implements IInstanceShaderPacksServic {
  constructor(@Inject(LauncherAppKey) app: LauncherApp) {
    super(app, ResourceDomain.ShaderPacks)
  }

  /**
   * 列出光影包内的语言文件，并计算目标语言路径。
   */
  async listShaderPackLangFiles(packPath: string, targetLocale: string): Promise<ShaderPackLangFileInfo[]> {
    const entries = await listShaderPackLangEntries(packPath)
    const paths = entries.map(entry => entry.fileName)
    const target = toMcLangCode(targetLocale)

    // 语言文件通常很小，这里逐个读取以获得精确条目数
    return await Promise.all(entries.map(async (entry) => {
      const targetPath = resolveShaderLangTargetPath(entry.fileName, target, paths)
      const buffer = await readShaderPackLangBuffer(packPath, entry.fileName)
      const parsed = parseShaderLang(decodeShaderLangFile(buffer))
      return {
        path: entry.fileName,
        locale: entry.locale || getShaderLangFileLocale(entry.fileName),
        entries: parsed.entries.length,
        bytes: entry.bytes,
        targetPath,
        targetExists: paths.some(path => path.toLowerCase() === targetPath.toLowerCase()),
      }
    }))
  }

  /**
   * 读取光影包内的某个语言文件。
   */
  async readShaderPackLangFile(packPath: string, langPath: string, targetLocale: string): Promise<ShaderPackLangDocument> {
    const entries = await listShaderPackLangEntries(packPath)
    const paths = entries.map(entry => entry.fileName)
    const resolvedSource = paths.find(path => path.toLowerCase() === langPath.replace(/\\/g, '/').toLowerCase())
    const sourcePath = resolvedSource ?? langPath.replace(/\\/g, '/')
    const buffer = await readShaderPackLangBuffer(packPath, sourcePath)
    const parsed = parseShaderLang(decodeShaderLangFile(buffer))
    const targetPath = resolveShaderLangTargetPath(sourcePath, targetLocale, paths)
    const targetExists = paths.some(path => path.toLowerCase() === targetPath.toLowerCase())
    const targetKeys = targetExists
      ? parseShaderLang(decodeShaderLangFile(await readShaderPackLangBuffer(packPath, targetPath))).entries.map(entry => entry.key)
      : []
    return {
      path: sourcePath,
      targetKeys,
      locale: getShaderLangFileLocale(sourcePath),
      entries: parsed.entries,
      targetPath,
      targetExists,
    }
  }

  /**
   * 把翻译结果合并进目标语言文件，并保存到独立光影包 ZIP。
   */
  async writeShaderPackLangFile(options: ShaderPackLangWriteOptions): Promise<ShaderPackLangWriteResult> {
    const { instancePath, packPath, sourcePath, targetLocale, translations, share, sourceHash } = options
    const instanceDir = join(await realpath(instancePath), this.domain)
    const sharedDir = await realpath(await this.getSharedDirectory()).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
      return undefined
    })
    const linked = await this.isLinked(instancePath)
    const sourceDir = await realpath(dirname(resolve(packPath)))

    // 源包必须来自本实例或全局共享目录，防止通过 IPC 传入任意路径
    const allowedDirs = [instanceDir, sharedDir].filter((dir): dir is string => !!dir)
    if (!allowedDirs.includes(sourceDir)) {
      throw new Error('The shader pack must be a local ZIP in an instance shaderpacks folder.')
    }
    const sourceStat = await lstat(packPath)
    if (!sourceStat.isFile()) {
      throw new Error('The shader pack is not a regular file')
    }

    // 主副本始终写入实例光影目录（已链接时该目录本身就是共享目录），
    // 这样当前实例立刻就能在列表里看到译制包；勾选共享时再额外在全局共享目录挂一份。
    await ensureDir(instanceDir)
    const instanceDirReal = await realpath(instanceDir).catch(() => instanceDir)

    const entries = await listShaderPackLangEntries(packPath)
    const paths = entries.map(entry => entry.fileName)

    // 大小写不敏感匹配源文件，避免前端拿到旧路径时写回失败
    const normalizedSource = sourcePath.replace(/\\/g, '/').toLowerCase()
    const sourceEntry = entries.find(entry => entry.fileName.toLowerCase() === normalizedSource)
    if (!sourceEntry) {
      throw new Error(`Language file not found in shader pack: ${sourcePath}`)
    }

    const target = toMcLangCode(targetLocale)
    if (!/^[a-z]{2,3}(?:_[a-z0-9]{2,8})?$/.test(target)) throw new Error('Invalid target locale')
    if (toMcLangCode(sourceEntry.locale) === target) {
      throw new Error('Source and target language are the same')
    }
    const targetPath = resolveShaderLangTargetPath(sourceEntry.fileName, target, paths)

    const sourceParsed = parseShaderLang(decodeShaderLangFile(await readShaderPackLangBuffer(packPath, sourceEntry.fileName)))
    const targetExists = paths.some(path => path.toLowerCase() === targetPath.toLowerCase())
    const targetBuffer = targetExists ? await readShaderPackLangBuffer(packPath, targetPath) : undefined
    const filled = fillMissingShaderLang(sourceParsed, targetBuffer && parseShaderLang(decodeShaderLangFile(targetBuffer)), translations)
    if (!filled) return { path: targetPath, written: 0, bytes: 0 }
    const { content, written } = filled
    const buffer = Buffer.from(content, 'utf-8')

    const fileName = buildTranslatedPackName(basename(packPath), target)
    const outputPath = join(instanceDir, fileName)
    const resolvedSourceHash = sourceHash || await hashFile(packPath)
    // 来源标记写进 zip 内部，跨实例/跨设备都能追溯原包
    const marker = JSON.stringify({
      schema: 1,
      source: {
        fileName: basename(packPath),
        sha1: resolvedSourceHash,
      },
      targetLocale: target,
      targetFile: targetPath,
      createdAt: new Date().toISOString(),
    }, null, 2)

    await writeShaderPackLangBuffer(
      packPath,
      outputPath,
      targetPath,
      buffer,
      async () => {
        // 翻译耗时长，发布前再次确认源包与目录未发生变化
        const current = await lstat(packPath)
        if (current.dev !== sourceStat.dev || current.ino !== sourceStat.ino || current.size !== sourceStat.size || current.ctimeMs !== sourceStat.ctimeMs) {
          throw new Error('The original shader pack changed during translation. Try again.')
        }
        const currentDir = await realpath(dirname(resolve(packPath)))
        if (!allowedDirs.includes(currentDir)) {
          throw new Error('The shaderpacks folder changed during translation.')
        }
      },
      [{ path: TRANSLATION_MARKER_PATH, content: Buffer.from(marker, 'utf-8') }],
      // 重复翻译同一目标语言时覆盖旧译制包，避免产生多份副本
      true,
    )

    // 把源包的市场信息挂到副本 sha1 上，列表与详情即可把它们当成同一个项目
    await copyTranslatedMetadata(this.app, resolvedSourceHash, outputPath)

    // 勾选共享时在全局共享目录再挂一份（硬链接优先，跨卷退回复制）
    const sharedCopyPath = !!share && sharedDir && sharedDir !== instanceDirReal
      ? await publishSharedCopy(sharedDir, outputPath, fileName)
      : undefined

    // 失效该实例的光影资源缓存；不阻塞写回结果，实际重扫由资源监听器完成
    revalidateShaderPacks(this.app, this.domain, instancePath)
    this.log(`Written shader language file ${targetPath} (${written} entries) to ${outputPath}${sharedCopyPath ? ` and ${sharedCopyPath}` : ''}`)

    return {
      fileName,
      outputPath,
      shared: !!sharedCopyPath || linked || (!!sharedDir && instanceDirReal === sharedDir),
      path: targetPath,
      written,
      bytes: buffer.length,
    }
  }
}

/**
 * 把译制副本同步一份到全局共享目录。
 *
 * 优先 hard link（同卷零拷贝，删掉其中一个不影响另一个），跨卷或权限不足时退回复制。
 */
async function publishSharedCopy(sharedDir: string, sourcePath: string, fileName: string): Promise<string> {
  await ensureDir(sharedDir)
  const dest = join(sharedDir, fileName)
  // 旧版本可能已把同名副本直接写在共享目录，先移除再链接
  await unlink(dest).catch(() => undefined)
  try {
    await link(sourcePath, dest)
  } catch {
    await copyFile(sourcePath, dest)
  }
  return dest
}

/** 流式计算文件 sha1，不把整个 zip 读进内存 */
async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha1').setEncoding('hex')
  await pipeline(createReadStream(path), hash)
  return hash.read() as string
}

/**
 * 复制源包的 Modrinth/CurseForge 元数据到译制副本。
 *
 * 元数据存于全局 sqlite（按 sha1 索引），因此复制后所有实例都能复用同一套介绍与详情。
 * 这一步失败不影响已落盘的译制包，只记 warn。
 */
async function copyTranslatedMetadata(app: LauncherApp, sourceSha1: string, outputPath: string) {
  const logger = app.getLogger('InstanceShaderPacksService')
  try {
    const manager = await app.registry.get(kResourceManager)
    const source = await manager.getMetadataByHash(sourceSha1)
    if (!source?.modrinth && !source?.curseforge) return
    const copySha1 = await hashFile(outputPath)
    await manager.updateMetadata([{
      hash: copySha1,
      metadata: {
        modrinth: source.modrinth,
        curseforge: source.curseforge,
      },
    }])
    logger.log(`Copied shader pack metadata from ${sourceSha1} to translated copy ${copySha1}`)
  } catch (error) {
    logger.warn(`Failed to copy shader pack metadata to ${outputPath}: ${error}`)
  }
}

/**
 * 让下一次读取重新扫描光影包目录。
 */
function revalidateShaderPacks(app: LauncherApp, domain: ResourceDomain, instancePath: string) {
  if (!instancePath) return
  const key = `instance-${domain}://${instancePath}`
  app.registry.get(ServiceStateManager)
    .then(stateManager => stateManager.revalidate(key))
    .catch(error => app.getLogger('InstanceShaderPacksService').warn(`Failed to revalidate shader packs of ${instancePath}: ${error}`))
}
