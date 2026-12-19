import type { ThemeData } from '@xmcl/runtime-api'
import { open, openEntryReadStream, readAllEntries, readEntry } from '@xmcl/unzip'
import { createWriteStream } from 'fs'
import { copyFile, ensureDir, existsSync, mkdtemp, rename, rm, writeFile, writeJson } from 'fs-extra'
import { basename, join } from 'path'
import { pipeline } from 'stream/promises'

export const MAX_CSS_SIZE = 1024 * 1024

async function extract(source: string | Buffer, stage: string) {
  const community = Buffer.isBuffer(source)
  const zip = await open(source)
  try {
    if (community && zip.entryCount > 64) throw new Error('Too many theme entries')
    const entries = await readAllEntries(zip)
    if (community && entries.reduce((sum, e) => sum + e.uncompressedSize, 0) > 100 * 1024 * 1024) {
      throw new Error('Community theme is too large')
    }
    const manifest = entries.find(e => e.fileName === 'theme.json')
    if (!manifest || manifest.uncompressedSize > 1024 * 1024) throw new Error('Invalid theme manifest')
    const data: ThemeData = JSON.parse((await readEntry(zip, manifest)).toString())
    if (data?.ui !== 'keystone' || (data.version !== 1 && (community || data.version !== 0))
      || !data.assets || typeof data.assets !== 'object' || Array.isArray(data.assets)) throw new Error('Incompatible theme')
    const style = entries.find(e => e.fileName === 'theme.css')
    if (style && style.uncompressedSize > MAX_CSS_SIZE) throw new Error('CSS content exceeds maximum size of 1 MB')
    const css = style ? (await readEntry(zip, style)).toString() : ''
    const media = join(stage, 'theme-media')
    await ensureDir(media)
    for (const entry of entries) {
      if (!entry.fileName.startsWith('assets/') || entry.fileName.endsWith('/')) continue
      const name = entry.fileName.slice('assets/'.length)
      if (name === '.' || name === '..' || /[/:\\]/.test(name)) throw new Error('Invalid theme asset name')
      await pipeline(await openEntryReadStream(zip, entry), createWriteStream(join(media, name)))
    }
    const prefix = 'http://launcher/theme-media/'
    for (const asset of Object.values(data.assets).flat()) {
      if (!asset?.url?.startsWith(prefix)) continue
      const filename = asset.url.slice(prefix.length)
      if (!filename || basename(filename) !== filename || !entries.some(e => e.fileName === `assets/${filename}`)) {
        throw new Error('Missing theme asset')
      }
    }
    await writeJson(join(stage, 'theme.json'), data, { spaces: 2 })
    await writeFile(join(stage, 'theme.css'), css)
    return { data, css }
  } finally {
    zip.close()
  }
}

/** Complete extraction before replacing any live file, including the stored archive. */
export async function importThemeArchive(root: string, source: string | Buffer, storeName: string, reapply = false) {
  const stage = await mkdtemp(join(root, '.theme-import-'))
  const undo: Array<() => Promise<void>> = []
  let cleanup = true
  try {
    const result = await extract(source, stage)
    let store = join(root, 'themes', `${storeName}.xtheme`)
    const paths = ['theme-media', 'theme.css', 'theme.json'].map(name => [join(stage, name), join(root, name)])
    if (!reapply && source !== store) {
      await ensureDir(join(root, 'themes'))
      const archive = join(stage, 'archive')
      if (Buffer.isBuffer(source)) {
        if (existsSync(store)) throw new Error('Theme name already in use')
        await writeFile(archive, source)
      } else {
        let index = 1
        while (existsSync(store)) store = join(root, 'themes', `${storeName} (${index++}).xtheme`)
        await copyFile(source, archive)
      }
      paths.push([archive, store])
    }
    for (const [next, target] of paths) {
      const previous = join(stage, `previous-${basename(next)}`)
      if (existsSync(target)) {
        await rename(target, previous)
        undo.push(() => rename(previous, target))
      }
      await rename(next, target)
      undo.push(() => rename(target, next))
    }
    return result
  } catch (error) {
    // Preserve the backup directory if the filesystem also refuses rollback.
    cleanup = false
    for (const restore of undo.reverse()) await restore()
    cleanup = true
    throw error
  } finally {
    if (cleanup) await rm(stage, { recursive: true, force: true }).catch(() => {})
  }
}
