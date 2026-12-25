export interface LaunchShortcutCommandInput {
  execPath: string
  instancePath: string
  userId?: string
  isDev: boolean
  devEntry?: string
  appImagePath?: string
  flatpakId?: string
}

export function quoteDoubleArg(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

export function quoteWindowsArg(value: string): string {
  return `"${value.replace(/"/g, '\\"')}"`
}

export function quotePosixShellArg(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

export function buildWindowsLaunchArgs(input: LaunchShortcutCommandInput): string {
  const parts = ['--no-window', 'launch', quoteWindowsArg(input.instancePath)]
  if (input.userId) {
    parts.push('--user', quoteWindowsArg(input.userId))
  }
  if (input.isDev && input.devEntry) {
    return `${quoteWindowsArg(input.devEntry)} ${parts.join(' ')}`
  }
  return parts.join(' ')
}

export function buildLinuxDesktopEntry(input: LaunchShortcutCommandInput & {
  name: string
  iconPath?: string
}): string {
  const args = ['--no-window', 'launch', quoteDoubleArg(input.instancePath)]
  if (input.userId) {
    args.push('--user', quoteDoubleArg(input.userId))
  }

  let execLine: string
  if (input.flatpakId) {
    execLine = `flatpak run ${input.flatpakId} ${args.join(' ')}`
  } else {
    const executable = input.appImagePath || input.execPath
    const prefix = input.isDev && input.devEntry
      ? `${quoteDoubleArg(executable)} ${quoteDoubleArg(input.devEntry)}`
      : quoteDoubleArg(executable)
    execLine = `${prefix} ${args.join(' ')}`
  }

  const displayName = input.name.replace(/\.desktop$/i, '')
  const lines = [
    '[Desktop Entry]',
    'Version=1.0',
    'Type=Application',
    'Terminal=false',
    `Name=${displayName}`,
    `Exec=${execLine}`,
    'Categories=Game;',
  ]
  if (input.iconPath) {
    lines.push(`Icon=${input.iconPath}`)
  }
  return `${lines.join('\n')}\n`
}

export function buildMacOsLaunchScript(input: LaunchShortcutCommandInput): string {
  const parts = [quotePosixShellArg(input.execPath)]
  if (input.isDev && input.devEntry) {
    parts.push(quotePosixShellArg(input.devEntry))
  }
  parts.push('--no-window', 'launch', quotePosixShellArg(input.instancePath))
  if (input.userId) {
    parts.push('--user', quotePosixShellArg(input.userId))
  }
  return `#!/bin/sh\nexec ${parts.join(' ')}\n`
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

export function buildMacOsInfoPlist(name: string, iconFileName?: string): string {
  const displayName = escapeXml(name.replace(/\.app$/i, ''))
  const iconEntry = iconFileName
    ? `  <key>CFBundleIconFile</key>\n  <string>${escapeXml(iconFileName)}</string>\n`
    : ''
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>${displayName}</string>
  <key>CFBundleDisplayName</key>
  <string>${displayName}</string>
  <key>CFBundleExecutable</key>
  <string>launch</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>LSUIElement</key>
  <true/>
${iconEntry}</dict>
</plist>
`
}
