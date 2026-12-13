---
id: server-management
description: Set up, configure, deploy mods to, control, and run console commands on a local dedicated Minecraft server — or route to Remote SSH / Managed Together server skills.
tags: [server, local, dedicated, eula, worlds, deploy, logs, console]
---
# Manage a Minecraft dedicated server

## Choose the right server mode first

XMCL supports three server deployment targets. Follow the matching skill for the user's server:

- **Local server** (runs on this computer): continue with this skill (`server-management`).
- **Remote SSH server** (runs on the user's own Linux host over SSH/SFTP): read `v:skills/remote-ssh-server`.
- **Managed Together server** (XMCL cloud-hosted dedicated server): read `v:skills/together-dedicated-server`.
- **Server crashes / startup failures / mod conflicts / OOM**: read `v:skills/server-crash-diagnosis` and run `server_diagnose`.

---

## Local server workflow

### 1. Check current local server status

1. Inspect server state with `read({ path: "v:server" })` and list server files with `read({ path: "server" })`.

### 2. Configure server files and EULA

1. Read `server/server.properties`, `server/eula.txt`, `server/ops.json`, or `server/whitelist.json` using `read`.
2. Edit files with `write({ path, baseRevision, replacements })`. Accepting `eula=true` requires explicit user confirmation.

### 3. Install runtime, deploy mods, and link a world

1. Install local server runtime files via `invoke_tool({ name: "runtime_install", args: { side: "server" } })` (requires confirmation).
2. Deploy server-compatible mods via `invoke_tool({ name: "server_mods_deploy", args: { compatible: true } })`.
3. Optionally link an existing local world as the server world via `invoke_tool({ name: "world_link_server", args: { saveName: "<saveName>" } })`.

### 4. Start, stop, inspect logs, and send live console commands

1. Start or stop the local server with `invoke_tool({ name: "server_start", args: {} })` / `invoke_tool({ name: "server_stop", args: {} })`.
2. While running (or after a run), inspect live logs via `read({ path: "server/logs/latest.log" })`.
3. Send live Minecraft console commands (for example `op <player>`, `whitelist add <player>`, `gamerule keepInventory true`, `say ...`, `list`) via `invoke_tool({ name: "server_console_command", args: { command: "..." } })` (mutating; requires user confirmation).

### 5. Granting OP to the current launcher user ("make me OP")

1. **Resolve the exact Minecraft player name**: use `Selected Minecraft player` in the session context or `read({ path: "v:accounts" })` (`selected.profileName` and `selected.profileId`). Always use `profileName` — never pass an account email (`username`) to `op`.
2. **Identify the target server**: check `Bound Together dedicated server` / `Active server tab` in the session context or `read({ path: "v:server" })`:
   - If the active target is a **Managed Together server** (or `dedicatedServiceId` is bound and running), follow `v:skills/together-dedicated-server` and call `dedicated_server_console_command({ serviceId, command: "op <profileName>" })`.
   - If the active target is a **Remote SSH server**, follow `v:skills/remote-ssh-server` and call `remote_console_command({ command: "op <profileName>" })` (or edit `ops.json` via `remote_file_read` / `remote_file_write` when stopped).
   - If the active target is a **Local server**:
     - When `v:server` shows `running: true`: ALWAYS run `invoke_tool({ name: "server_console_command", args: { command: "op <profileName>" } })` directly (the launcher shows a native confirmation dialog automatically). **Never edit `server/ops.json` while the server is running** — Minecraft ignores disk edits while running and overwrites `ops.json`.
     - When stopped (`running: false`): read `server/ops.json` (or create it if missing) and add `{ "uuid": "<hyphenated-profileId>", "name": "<profileName>", "level": 4, "bypassesPlayerLimit": false }` via `write`.

