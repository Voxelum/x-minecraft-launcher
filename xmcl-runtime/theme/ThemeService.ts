import { getRestoreGate } from '~/infra/restoreGate'
import { recoverRestore } from '~/infra/recoverRestore'
import { CommunityTheme, ThemeService as IThemeService, MediaData, StoredTheme, ThemeData, ThemeServiceKey } from '@xmcl/runtime-api'
import { downloadPackage, fetchCatalog, fetchCounts, recordDownload } from './communityThemes'
import { importThemeArchive, MAX_CSS_SIZE } from './importTheme'
import { fileTypeFromFile as fromFile } from 'file-type'
import { copyFile, ensureDir, existsSync, move, readdir, readFile, readJSON, stat, unlink, writeFile, writeJson } from 'fs-extra'
import { Mutex } from 'async-mutex'
import { basename, join } from 'path'
import { Inject, LauncherAppKey } from '~/app'
import { AbstractService, ExposeServiceKey } from '~/service'
import { writeZipFile } from '~/util/zip'
import { LauncherApp } from '../app/LauncherApp'
import { ZipFile } from 'yazl'
import { getDesktopWallpaper } from './getDesktopWallpaper'

/**
 * The single custom CSS file for the current theme. It lives next to theme.json
 * and is bundled into / replaced by the theme zip. The enable/disable state is
 * stored in theme.json (settings.customCssEnabled).
 */
const CUSTOM_CSS_FILE = 'theme.css'

@ExposeServiceKey(ThemeServiceKey)
export class ThemeService extends AbstractService implements IThemeService {
  constructor(@Inject(LauncherAppKey) app: LauncherApp) {
    super(app, async () => {
      await recoverRestore(app)
      await this.migrateThemeFolder()
    })
    getRestoreGate(app).guardMethods(this, ['addMedia', 'removeMedia', 'setCurrentTheme', 'saveThemeToStore', 'loadThemeFromStore', 'deleteStoredTheme', 'importTheme', 'setCustomCss', 'installCommunityTheme'])
  }

  /**
   * Migrate from old folder structure (themes/) to new structure (theme-media/ + theme.json)
   */
  private async migrateThemeFolder() {
    const oldThemesFolder = this.getAppDataPath('themes')
    const newMediaFolder = this.getAppDataPath('theme-media')
    const themeJsonPath = this.getAppDataPath('theme.json')

    // Check if migration is needed
    if (!existsSync(oldThemesFolder)) {
      return
    }

    // Check if there's a default.json in the old themes folder (old format)
    const defaultThemeFile = join(oldThemesFolder, 'default.json')
    if (!existsSync(defaultThemeFile)) {
      // No default theme to migrate, but might have media files
      // Check for any json files that might be theme configs
      const files = await readdir(oldThemesFolder).catch(() => [])
      const jsonFiles = files.filter(f => f.endsWith('.json'))

      if (jsonFiles.length === 0) {
        // No theme configs, just media files - move them to new location
        const mediaFiles = files.filter(f => !f.endsWith('.json') && !f.endsWith('.xtheme'))
        if (mediaFiles.length > 0 && !existsSync(newMediaFolder)) {
          this.log(`Migrating ${mediaFiles.length} media files from themes/ to theme-media/`)
          await ensureDir(newMediaFolder)
          for (const file of mediaFiles) {
            const srcPath = join(oldThemesFolder, file)
            const dstPath = join(newMediaFolder, file)
            await move(srcPath, dstPath, { overwrite: true }).catch(() => { })
          }
        }
        return
      }

      // Use the first json file found as the theme to migrate
      const themeFile = join(oldThemesFolder, jsonFiles[0])
      const themeData = await readJSON(themeFile).catch(() => undefined) as ThemeData | undefined
      if (themeData) {
        await this.migrateThemeData(themeData, oldThemesFolder, newMediaFolder, themeJsonPath)
      }
      return
    }

    // Read the default theme
    const themeData = await readJSON(defaultThemeFile).catch(() => undefined) as ThemeData | undefined
    if (!themeData) {
      return
    }

    await this.migrateThemeData(themeData, oldThemesFolder, newMediaFolder, themeJsonPath)
  }

  private async migrateThemeData(themeData: ThemeData, oldThemesFolder: string, newMediaFolder: string, themeJsonPath: string) {
    this.log('Migrating theme from old format to new format')

    // Collect all media URLs from the theme
    const mediaUrls = new Set<string>()
    for (const asset of Object.values(themeData.assets ?? {})) {
      if (Array.isArray(asset)) {
        for (const media of asset) {
          if (media.url?.startsWith('http://launcher/theme-media/')) {
            mediaUrls.add(media.url)
          }
        }
      } else if (asset?.url?.startsWith('http://launcher/theme-media/')) {
        mediaUrls.add(asset.url)
      }
    }

    // Create new media folder
    await ensureDir(newMediaFolder)

    // Move only the media files referenced by the theme
    for (const url of mediaUrls) {
      const fileName = url.substring('http://launcher/theme-media/'.length)
      const srcPath = join(oldThemesFolder, fileName)
      const dstPath = join(newMediaFolder, fileName)
      if (existsSync(srcPath)) {
        await move(srcPath, dstPath, { overwrite: true }).catch((e) => {
          this.warn(`Failed to move media file ${fileName}: ${e}`)
        })
      }
    }

    // Write the theme.json
    if (!existsSync(themeJsonPath)) {
      await writeJson(themeJsonPath, themeData, { spaces: 2 })
    }

    // Convert remaining .json files to .xtheme in themes folder
    const files = await readdir(oldThemesFolder).catch(() => [])
    for (const file of files) {
      if (file.endsWith('.json')) {
        const srcPath = join(oldThemesFolder, file)
        const themeName = file.replace('.json', '')
        // Skip if already migrated as current theme
        if (themeName === 'default' && existsSync(themeJsonPath)) {
          await unlink(srcPath).catch(() => { })
          continue
        }
        // Convert to xtheme
        const storedThemeData = await readJSON(srcPath).catch(() => undefined) as ThemeData | undefined
        if (storedThemeData) {
          await this.createXTheme(storedThemeData, oldThemesFolder, join(oldThemesFolder, `${themeName}.xtheme`))
          await unlink(srcPath).catch(() => { })
        }
      }
    }

    this.log('Theme migration completed')
  }

  private async createXTheme(data: ThemeData, mediaSourceFolder: string, destinationFile: string) {
    const zipFile = new ZipFile()
    const files = new Set<string>()
    for (const media of Object.values(data.assets ?? {}).flat()) {
      if (!media?.url?.startsWith('http://launcher/theme-media/')) continue
      const fileName = basename(media.url)
      if (files.has(fileName)) continue
      let realPath = join(mediaSourceFolder, fileName)
      if (!existsSync(realPath)) {
        // Legacy migration may already have moved a shared asset to theme-media.
        if (mediaSourceFolder === this.getAppDataPath('theme-media')) throw new Error('Missing theme asset')
        realPath = this.getAppDataPath('theme-media', fileName)
        if (!existsSync(realPath)) continue
      }
      files.add(fileName)
      zipFile.addFile(realPath, `assets/${fileName}`)
    }
    zipFile.addBuffer(Buffer.from(JSON.stringify(data, null, 2)), 'theme.json')
    // Bundle the single custom CSS file so it travels with the theme. The
    // enable/disable state lives in theme.json (settings.customCssEnabled).
    const css = await this.getCustomCss()
    if (css) {
      zipFile.addBuffer(Buffer.from(css, 'utf-8'), CUSTOM_CSS_FILE)
    }
    await writeZipFile(zipFile, destinationFile)
  }

  async showMediaItemInFolder(url: string): Promise<void> {
    const path = this.getAppDataPath('theme-media', url.substring('http://launcher/theme-media/'.length))
    if (!existsSync(path)) {
      return
    }
    this.app.shell.showItemInFolder(path)
  }

  async getDesktopWallpaper(): Promise<string | undefined> {
    return getDesktopWallpaper(this.app.platform.os)
  }

  async addMedia(filePath: string): Promise<MediaData> {
    await recoverRestore(this.app)
    const fileType = await fromFile(filePath)
    if (fileType?.mime.startsWith('audio') || fileType?.mime.startsWith('video') || fileType?.mime.startsWith('image') || fileType?.mime.startsWith('font')) {
      const targetPath = this.getAppDataPath('theme-media', basename(filePath))
      await ensureDir(this.getAppDataPath('theme-media'))
      await copyFile(filePath, targetPath)
      return {
        url: 'http://launcher/theme-media/' + basename(filePath),
        type: fileType.mime.slice(0, fileType.mime.indexOf('/')) as 'audio' | 'video' | 'image' | 'font',
        mimeType: fileType.mime,
      }
    } else {
      throw new Error('Unsupported media type')
    }
  }

  async removeMedia(url: string): Promise<void> {
    await recoverRestore(this.app)
    const path = this.getAppDataPath('theme-media', url.substring('http://launcher/theme-media/'.length))
    // path should be under appdata/theme-media
    if (!path.startsWith(this.getAppDataPath('theme-media'))) {
      return
    }
    const fileType = await fromFile(path).catch(() => undefined)
    if (fileType?.mime.startsWith('audio') || fileType?.mime.startsWith('video') || fileType?.mime.startsWith('image') || fileType?.mime.startsWith('font')) {
      await unlink(path).catch(() => { })
    }
  }

  async getCurrentTheme(): Promise<ThemeData | undefined> {
    await recoverRestore(this.app)
    const themeFile = this.getAppDataPath('theme.json')
    return readJSON(themeFile).catch(() => undefined) as Promise<ThemeData | undefined>
  }

  async setCurrentTheme(data: ThemeData): Promise<void> {
    await recoverRestore(this.app)
    const themeFile = this.getAppDataPath('theme.json')
    await this.writeCurrent(() => writeJson(themeFile, data, { spaces: 2 }))
  }

  async getStoredThemes(): Promise<StoredTheme[]> {
    await recoverRestore(this.app)
    const themesPath = this.getAppDataPath('themes')
    if (!existsSync(themesPath)) {
      return []
    }
    const files = await readdir(themesPath)
    const themes: StoredTheme[] = []
    for (const file of files) {
      if (file.endsWith('.xtheme')) {
        themes.push({
          name: file.replace('.xtheme', ''),
        })
      }
    }
    return themes
  }

  async saveThemeToStore(name: string): Promise<void> {
    await recoverRestore(this.app)
    const currentTheme = await this.getCurrentTheme()
    if (!currentTheme) {
      throw new Error('No current theme to save')
    }

    const themesPath = this.getAppDataPath('themes')
    await ensureDir(themesPath)

    const destinationFile = join(themesPath, `${name}.xtheme`)
    const mediaFolder = this.getAppDataPath('theme-media')

    await this.createXTheme(currentTheme, mediaFolder, destinationFile)
  }

  async loadThemeFromStore(name: string): Promise<ThemeData> {
    await recoverRestore(this.app)
    const themesPath = this.getAppDataPath('themes')
    const themeFile = join(themesPath, `${name}.xtheme`)

    if (!existsSync(themeFile)) {
      throw new Error('Theme not found')
    }

    // Import the theme, which will replace current theme
    return this.importTheme(themeFile)
  }

  async deleteStoredTheme(name: string): Promise<void> {
    await recoverRestore(this.app)
    const themesPath = this.getAppDataPath('themes')
    const themeFile = join(themesPath, `${name}.xtheme`)

    if (!existsSync(themeFile)) {
      throw new Error('Theme not found')
    }

    await unlink(themeFile)
  }

  async exportTheme(destinationFile: string): Promise<string> {
    await recoverRestore(this.app)
    const currentTheme = await this.getCurrentTheme()
    if (!currentTheme) {
      throw new Error('No current theme to export')
    }

    if (!/\.(xtheme|zip)$/i.test(destinationFile)) {
      destinationFile += '.xtheme'
    }

    const mediaFolder = this.getAppDataPath('theme-media')
    await this.createXTheme(currentTheme, mediaFolder, destinationFile)

    return destinationFile
  }

  async importTheme(zipFilePath: string): Promise<ThemeData> {
    await recoverRestore(this.app)
    const name = basename(zipFilePath).replace(/\.(xtheme|zip)$/i, '')
    return this.applyArchive(zipFilePath, name)
  }

  private readonly themeWrites = new Mutex()
  private themeRevision = 0

  private writeCurrent(write: () => Promise<void>) {
    // A draft queued during extraction is still valid if the import fails.
    const revision = this.themeRevision
    return this.themeWrites.runExclusive(async () => {
      if (revision === this.themeRevision) await write()
    })
  }

  private applyArchive(source: string | Buffer, name: string, reapply = false) {
    return this.themeWrites.runExclusive(async () => {
      const { css, data } = await importThemeArchive(this.getAppDataPath(), source, name, reapply)
      this.themeRevision++
      this.emit('custom-css-changed', css)
      return data
    })
  }

  private getCustomCssPath() {
    return this.getAppDataPath(CUSTOM_CSS_FILE)
  }

  async getCustomCss(): Promise<string> {
    await recoverRestore(this.app)
    return readFile(this.getCustomCssPath(), 'utf-8').catch(() => '')
  }

  async setCustomCss(css: string): Promise<void> {
    await recoverRestore(this.app)
    if (Buffer.byteLength(css) > MAX_CSS_SIZE) {
      throw new Error('CSS content exceeds maximum size of 1 MB')
    }
    await this.writeCurrent(async () => {
      await writeFile(this.getCustomCssPath(), css, 'utf-8')
      this.emit('custom-css-changed', css)
    })
  }

  private catalog = new Map<string, CommunityTheme>()

  async getCommunityThemes(): Promise<CommunityTheme[]> {
    this.catalog = await fetchCatalog(this.app.fetch)
    return Array.from(this.catalog.values())
  }

  async getCommunityThemeDownloads() {
    return fetchCounts(this.app.fetch, Array.from(this.catalog.keys()))
  }

  async installCommunityTheme(key: string) {
    await recoverRestore(this.app)
    // Only the main process resolves the URL, size and checksum. IPC passes a plain key.
    const theme = this.catalog.get(key)
    if (!theme) throw new Error('Unknown community theme')
    const name = `${theme.id}-${theme.version}`
    const path = this.getAppDataPath('themes', `${name}.xtheme`)
    const stored = existsSync(path)
    if (stored && (await stat(path)).size !== theme.bytes) throw new Error('Theme name already in use')
    const buffer = await downloadPackage(this.app.fetch, theme, stored ? await readFile(path) : undefined)
    const data = await this.applyArchive(buffer, name, stored)
    if (!stored) void recordDownload(this.app.fetch, key).catch(() => {})
    return { data, downloaded: !stored }
  }
}
