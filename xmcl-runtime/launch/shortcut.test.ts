import { describe, expect, test } from 'vitest'
import {
  buildLinuxDesktopEntry,
  buildMacOsInfoPlist,
  buildMacOsLaunchScript,
  buildWindowsLaunchArgs,
} from './shortcut'

describe('launch shortcut builders', () => {
  test('builds Windows shortcut arguments with --no-window and --user', () => {
    expect(buildWindowsLaunchArgs({
      execPath: 'C:\\Program Files\\XMCL\\xmcl.exe',
      instancePath: 'D:\\XMCL\\instances\\My Pack',
      userId: 'user-123',
      isDev: false,
    })).toBe('--no-window launch "D:\\XMCL\\instances\\My Pack" --user "user-123"')

    expect(buildWindowsLaunchArgs({
      execPath: 'C:\\Program Files\\XMCL\\xmcl.exe',
      instancePath: 'D:\\XMCL\\instances\\My Pack',
      isDev: false,
    })).toBe('--no-window launch "D:\\XMCL\\instances\\My Pack"')
  })

  test('builds Linux .desktop entry for native, AppImage, and Flatpak', () => {
    const native = buildLinuxDesktopEntry({
      execPath: '/usr/bin/xmcl',
      instancePath: '/home/user/.xmcl/instances/My Pack',
      userId: 'user-123',
      isDev: false,
      name: 'My Pack.desktop',
      iconPath: '/home/user/.xmcl/instances/My Pack/icon.png',
    })
    expect(native).toContain('Name=My Pack\n')
    expect(native).toContain('Exec="/usr/bin/xmcl" --no-window launch "/home/user/.xmcl/instances/My Pack" --user "user-123"\n')
    expect(native).toContain('Icon=/home/user/.xmcl/instances/My Pack/icon.png\n')
    expect(native).toContain('Terminal=false\n')

    const appImage = buildLinuxDesktopEntry({
      execPath: '/tmp/.mount_xmcl1234/xmcl',
      appImagePath: '/home/user/Apps/XMCL.AppImage',
      instancePath: '/home/user/.xmcl/instances/Pack',
      userId: 'user-123',
      isDev: false,
      name: 'Pack.desktop',
    })
    expect(appImage).toContain('Exec="/home/user/Apps/XMCL.AppImage" --no-window launch "/home/user/.xmcl/instances/Pack" --user "user-123"\n')

    const flatpak = buildLinuxDesktopEntry({
      execPath: '/app/opt/xmcl/xmcl',
      flatpakId: 'app.xmcl.voxelum',
      instancePath: '/home/user/.var/app/app.xmcl.voxelum/data/xmcl/instances/Pack',
      userId: 'user-123',
      isDev: false,
      name: 'Pack.desktop',
    })
    expect(flatpak).toContain('Exec=flatpak run app.xmcl.voxelum --no-window launch "/home/user/.var/app/app.xmcl.voxelum/data/xmcl/instances/Pack" --user "user-123"\n')
  })

  test('builds macOS .app launch script and Info.plist', () => {
    const script = buildMacOsLaunchScript({
      execPath: '/Applications/X Minecraft Launcher.app/Contents/MacOS/X Minecraft Launcher',
      instancePath: "/Users/me/Library/Application Support/xmcl/instances/Bob's Pack",
      userId: 'user-123',
      isDev: false,
    })
    expect(script).toBe(
      `#!/bin/sh\nexec '/Applications/X Minecraft Launcher.app/Contents/MacOS/X Minecraft Launcher' --no-window launch '/Users/me/Library/Application Support/xmcl/instances/Bob'\\''s Pack' --user 'user-123'\n`,
    )

    const plist = buildMacOsInfoPlist('My & Pack.app', 'icon.png')
    expect(plist).toContain('<string>My &amp; Pack</string>')
    expect(plist).toContain('<key>CFBundleExecutable</key>\n  <string>launch</string>')
    expect(plist).toContain('<key>LSUIElement</key>\n  <true/>')
    expect(plist).toContain('<key>CFBundleIconFile</key>\n  <string>icon.png</string>')
  })
})
