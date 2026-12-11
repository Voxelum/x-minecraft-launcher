import type { RemoteServerConnection } from '@xmcl/instance'

export function shQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`
}

export function buildSocketFile(serviceName: string): string {
  return [
    '[Unit]',
    `Description=XMCL managed Minecraft server console input socket (${serviceName})`,
    '',
    '[Socket]',
    `ListenFIFO=%t/${serviceName}.stdin`,
    'SocketMode=0600',
    'RemoveOnStop=yes',
    `Service=${serviceName}.service`,
    '',
    '[Install]',
    'WantedBy=sockets.target',
    '',
  ].join('\n')
}

export function buildUnitFile(profile: RemoteServerConnection, serviceName: string, startCommand: string): string {
  return [
    '[Unit]',
    `Description=XMCL managed Minecraft server (${serviceName})`,
    'After=network.target',
    '',
    '[Service]',
    'Type=simple',
    `WorkingDirectory=${profile.remotePath}`,
    `ExecStart=${startCommand}`,
    `Sockets=${serviceName}.socket`,
    'StandardInput=socket',
    'StandardOutput=journal',
    'StandardError=journal',
    'Restart=on-failure',
    'RestartSec=5',
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n')
}

export function validateRemoteConsoleCommand(command: string): { ok: true; command: string } | { ok: false; message: string } {
  const trimmed = command.trim()
  if (!trimmed) {
    return { ok: false, message: 'Command cannot be empty.' }
  }
  if (/[\r\n]/.test(trimmed)) {
    return { ok: false, message: 'Command must be a single line.' }
  }
  if (trimmed.length > 500) {
    return { ok: false, message: 'Command exceeds the 500-character limit.' }
  }
  return { ok: true, command: trimmed }
}

export function buildSendCommandScript(serviceName: string, trimmedCommand: string): string {
  const unit = `${serviceName}.service`
  const fifoName = `${serviceName}.stdin`
  return [
    'runtime_dir="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"',
    `fifo="$runtime_dir/${fifoName}"`,
    `if ! systemctl --user is-active --quiet ${shQuote(unit)}; then`,
    '  echo "__XMCL_NOT_ACTIVE__"',
    '  exit 0',
    'fi',
    'if [ ! -p "$fifo" ]; then',
    '  echo "__XMCL_NO_FIFO__"',
    '  exit 0',
    'fi',
    'if command -v timeout >/dev/null 2>&1; then',
    `  timeout 3 sh -c 'printf "%s\\n" "$1" > "$2"' _ ${shQuote(trimmedCommand)} "$fifo"`,
    'else',
    `  printf '%s\\n' ${shQuote(trimmedCommand)} > "$fifo"`,
    'fi',
  ].join('\n')
}
