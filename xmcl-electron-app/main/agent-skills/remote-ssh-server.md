---
id: remote-ssh-server
description: Set up and manage a remote SSH dedicated Minecraft server over SFTP and systemd, including file edits, deployment previews, logs, and live console commands.
tags: [server, remote, ssh, systemd, sftp, deploy, logs, console]
---
# Manage a Remote SSH dedicated server

Always use the dedicated `remote_*` dynamic tools for remote SSH servers. Never try to read or write `remote/server/...` through the instance VFS `read`/`write` tools.

## 1. Check connectivity and live host status

1. Test SSH/SFTP connectivity via `invoke_tool({ name: "remote_test", args: {} })`.
2. Inspect live remote host and service status via `invoke_tool({ name: "remote_status", args: {} })` (or read cached configuration/status via `read({ path: "v:remote" })`).

## 2. Read and edit allowlisted remote server files (SFTP)

1. Read allowlisted remote files (`server.properties`, `eula.txt`, `ops.json`, `whitelist.json`, `banned-ips.json`, `banned-players.json`, `usercache.json`) via `invoke_tool({ name: "remote_file_read", args: { file: "server.properties" } })`.
2. Update allowlisted remote files via `invoke_tool({ name: "remote_file_write", args: { file: "server.properties", content: "..." } })` (mutating; requires confirmation, including `eula=true`).

## 3. Preview and deploy instance files

1. Always preview deployment diffs first (read-only, no confirmation) via `invoke_tool({ name: "remote_deploy", args: { previewOnly: true } })` (optionally passing `policies`).
2. Review the planned additions/updates/deletions with the user, then deploy via `invoke_tool({ name: "remote_deploy", args: { previewOnly: false } })` (optionally passing `policies`).

## 4. Manage the remote `systemd --user` service

1. Control the remote service via `invoke_tool({ name: "remote_service", args: { action: "install" | "uninstall" | "start" | "stop" | "restart" } })`.
2. Note that `action: "install"` provisions both `<service>.service` and `<service>.socket` (a FIFO stdin pipe used for live console commands).

## 5. Read remote logs & diagnose crashes

1. Inspect recent server output via `invoke_tool({ name: "remote_logs_read", args: { lines: 100 } })` — supports `source: "latest" | "debug" | "journal" | "crash_report" | "hs_err"`.
2. For startup failures or server crashes, read `v:skills/server-crash-diagnosis` and run `invoke_tool({ name: "server_diagnose", args: { target: "remote" } })` (gathers Java version, crash reports, `hs_err`, `latest.log`, `debug.log`, `systemd` journal, and remote `mods/` list).

## 6. Send live console commands (including OP / whitelist)

1. Send live Minecraft console commands to a running remote server via `invoke_tool({ name: "remote_console_command", args: { command: "..." } })` (mutating; requires user confirmation).
2. When the user asks to OP themselves, use `selected.profileName` from `read({ path: "v:accounts" })` (or `Selected Minecraft player` in the session context) — never pass an email address (`username`). If the remote server is stopped, read and update `ops.json` via `remote_file_read` / `remote_file_write`.
3. If `remote_console_command` reports that the stdin FIFO pipe is missing (common on legacy systemd units installed before socket support), explain this to the user and offer to run `remote_service({ action: "install" })` followed by `remote_service({ action: "restart" })` to enable live console input.
