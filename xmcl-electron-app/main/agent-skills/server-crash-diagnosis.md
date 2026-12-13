---
id: server-crash-diagnosis
description: Diagnose and repair Minecraft server crashes, startup failures, client-only mod errors, mixin conflicts, Java mismatches, OOM kills, corrupt configs, and ticking entity/block crashes across Local, Remote SSH, and Together Dedicated servers.
tags: [server, crash, diagnosis, troubleshoot, logs, mods, mixin, oom, java, repair, together, ssh]
---

# Server Crash Diagnosis & Repair

Follow this evidence-first workflow whenever a Minecraft server fails to start, crashes mid-run, gets OOM-killed, or loops on restart across **Local**, **Remote SSH**, or **Together Dedicated** servers.

## 1. Always gather structured evidence first

1. Call `invoke_tool({ name: "server_diagnose", args: {} })` first (it auto-resolves the active server target from session context, or pass `target: "local" | "remote" | "together"` and `serviceId` explicitly).
   - Returns deterministic crash classification (`analysis.category`), `suspectedMods`, `keyStackFrames`, `referencedConfigs`, `recommendedActions`, latest `crash-reports/*.txt`, `hs_err_pid*.log`, `latest.log` / `debug.log` tails, SSH `journalctl` or Together exit code / `oomKilled`, server runtime issues, port conflicts, and deployed client-only / duplicate mod checks.
2. Never guess or delete mods blindly before reading the crash stack.
3. For large logs (`>2 MiB`), rotated `.log.gz` archives, or deeper context around the first `ERROR`/`Exception`, use `server_logs_search` instead of plain `read`/`search`:
   - `invoke_tool({ name: "server_logs_search", args: { source: "all", query: "Caused by:|Exception|FATAL|ERROR", contextLines: 3 } })`
   - For SSH startup crashes before `latest.log` exists, pass `source: "journal"` (or `remote_logs_read({ source: "journal" })`).
   - For Together Dedicated crashes (including after a failed allocation already released), `server_diagnose({ target: "together", serviceId })` or `dedicated_server_diagnostics_read({ serviceId })` retrieves persisted crash reports, `debug.log`, `hs_err`, exit code, and `oomKilled`.
4. When a stack trace names a class, package prefix, or mixin config (e.g. `net.irisshaders.iris`, `xyz.mixins.json`) without clearly naming the `.jar` file, call:
   - `invoke_tool({ name: "server_mod_inspect", args: { scope: "server", query: "<class-or-mixin>" } })`

## 2. Targeted repair playbook by root cause

- **`client_only_mod`** (`Invalid dist DEDICATED_SERVER`, `NoClassDefFoundError` on `net.minecraft.client.*` / `blaze3d` / `glfw` / `ClientModInitializer`):
  - Confirm the owning JAR via `server_mod_inspect`.
  - **Do NOT delete or disable the user's client mod in `mods/`.** Instead exclude it from the server only:
    - Local: `invoke_tool({ name: "server_mods_deploy", args: { excludeMods: ["<fileName-or-modId>"] } })` (this also persists `instance.serverConfig.mods`).
    - Remote SSH: redeploy local `server/mods` with `server_mods_deploy({ excludeMods: [...] })`, then `remote_deploy({ policies: { mods: "mirror", world: "preserve" } })` and `remote_service({ action: "restart" })`.
    - Together Dedicated: `invoke_tool({ name: "dedicated_server_deploy_instance", args: { serviceId, excludeMods: ["<fileName-or-modId>"] } })` (or pass explicit `selectedModPaths`), then `dedicated_server_start`.
- **`missing_dependency` / `duplicate_mod`**:
  - Run `mods_diagnose` and `mod_dependencies_check` to identify missing mandatory libraries or duplicate `modId`s.
  - Install the compatible server dependency (`mod_dependencies_install` + `install_apply({ side: "both" })` or `server_mods_deploy`), or exclude the incompatible mod from server deployment.
- **`mixin_conflict`**:
  - Identify the failing mixin config and target class with `server_mod_inspect`.
  - Check `mod_update_check` for a newer compatible build, or exclude the conflicting mod from server deployment (server-only) and inform the user.
- **`java_version_mismatch`** (`UnsupportedClassVersionError`, class file version mismatch):
  - Check `v:java` and `java_diagnose` (Local) or `remote_status.javaMajorVersion` (SSH).
  - For Local: install the required Java major version via `java_install` and switch with `instances_edit({ instanceId, java })`.
  - For SSH: report the exact detected vs required Java version on the remote host.
- **`oom_heap` / `oom_killed`** (`OutOfMemoryError`, exit code `137`, `SIGKILL`, `OOMKilled`):
  - Compare `v:system` / `remote_status` / Together `offer.memoryGiB` against configured heap.
  - For Local: adjust `maxMemory` or `vmOptions` via `instances_edit` or `write({ path: "instance.json", ... })` within host RAM, or lower `view-distance` in `server/server.properties`.
  - For Together Dedicated: lower `viewDistance` via `dedicated_server_update` or recommend upgrading to a higher RAM tier.
- **`port_in_use`**:
  - Check `v:server` / `v:processes` for an already running server, stop it, or change `server-port` in `server/server.properties` (or `remote_file_write` for SSH).
- **`eula_not_accepted`**:
  - Ask the user to confirm agreement with the Minecraft EULA, then write `eula=true` to `server/eula.txt` (or `remote_file_write`).
- **`corrupt_config`** (`ConfigLoadingException`, `nightconfig`, `ParsingException`, `JsonSyntaxException`):
  - Read the exact file listed in `analysis.referencedConfigs` (under `server/config/...` or `config/...`), fix syntax errors with `write`, or remove the broken config file (`vfs_rm`) so the mod regenerates defaults on next boot.
- **`ticking_entity` / `ticking_block_entity` / `corrupt_world`**:
  - **Always back up the world first!** Call `invoke_tool({ name: "server_world_backup", args: { label: "before-crash-fix" } })` for Local servers (or `dedicated_server_world_download` for Together).
  - For Forge/NeoForge ticking entity/block crashes, consider temporarily enabling `removeErroringEntities` / `removeErroringBlockEntities` in `server/world/serverconfig/forge-server.toml` (or `neoforge-server.toml`), starting once to clear the bad entity, then turning it back off.
  - For `session.lock` conflicts, verify no stale server process is running before removing `session.lock`.

## 3. Mandatory post-fix verification loop

Never claim a server crash is fixed until the server boots cleanly:
1. Start or restart the server (`server_start`, `remote_service({ action: "restart" })`, or `dedicated_server_start`).
2. Call `invoke_tool({ name: "server_wait_ready", args: { timeoutMs: 120000 } })` to wait for either:
   - `status: "ready"` (`Done (...)! For help, type "help"`) — fix verified!
   - `status: "crashed"` — inspect the newly returned `analysis` and `latestCrashReport`, and iterate cleanly (many modpacks reveal a second broken mod after fixing the first).
