---
id: server-management
description: Set up, configure, deploy mods to, and control a local or remote dedicated Minecraft server for the selected instance.
tags: [server, dedicated, remote, eula, worlds, deploy, logs]
---
# Manage a local or remote dedicated server

## 1. Check current server status

1. Local server: inspect `read({ path: "v:server" })` and `read({ path: "server" })`.
2. Remote server: inspect `read({ path: "v:remote" })` and `read({ path: "remote/server" })`. Test connectivity with `invoke_tool({ name: "remote_test", args: {} })`.

## 2. Configure server files and EULA

1. Read `server/server.properties` or `server/eula.txt` (or `remote/server/...`) using `read`.
2. Edit with `write({ path, baseRevision, replacements })`. Accepting `eula=true` requires explicit user confirmation.

## 3. Install, deploy mods, and control

1. Install local server files via `invoke_tool({ name: "runtime_install", args: { side: "server" } })` (requires confirmation).
2. Deploy server-compatible mods via `invoke_tool({ name: "server_mods_deploy", args: { compatible: true } })`.
3. Link an existing world as the server world via `invoke_tool({ name: "world_link_server", args: { saveName: "<saveName>" } })`.
4. Start/stop the local server with `server_start` / `server_stop`, or manage the remote service with `remote_service` (`action: "install" | "uninstall" | "start" | "stop" | "restart"`).
5. Inspect logs via `read({ path: "server/logs/latest.log" })` or `read({ path: "remote/server/logs/latest.log" })`.
