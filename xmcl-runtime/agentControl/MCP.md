# XMCL agent control MCP

This is a machine interface for a closed agent. While the server is enabled, any client that can reach the loopback socket can call the tools. They do not open a confirmation dialog, a terminal, or an in-game command channel.

## Endpoint

The launcher listens on loopback and writes the URL to `<appData>/agent-control/endpoint`. The default file is `http://127.0.0.1:<port>/mcp`.

The endpoint starts after the game data path exists. On a first launch that path is chosen by the bootstrap window. A headless start must already contain `<appData>/root`, one line, the absolute game data directory. Until that file exists, agent control waits.

Isolated boot, after `pnpm --prefix=xmcl-electron-app compile`:

```bash
ROOT=/tmp/xmcl-mcp-isolated
mkdir -p "$ROOT/game" "$ROOT/xmcl"
printf '%s' "$ROOT/game" > "$ROOT/xmcl/root"
XMCL_E2E=1 XMCL_E2E_APP_DATA="$ROOT" XMCL_AGENT_CONTROL_PORT=32123 \
  xvfb-run -a "$(pnpm --prefix=xmcl-electron-app exec node -p "require('electron')")" \
  --no-sandbox --disable-gpu xmcl-electron-app/dist/index.js
```

Run that from the repository root. `XMCL_E2E_APP_DATA` is the launcher app-data parent. The `root` file lives in `$XMCL_E2E_APP_DATA/xmcl/root`. The bound URL is `$XMCL_E2E_APP_DATA/xmcl/agent-control/endpoint`. This does not select an account or accept a Minecraft EULA. `launch` returns `User selection required` until a real account exists.

`XMCL_AGENT_CONTROL_PORT` chooses the port. `0` lets the operating system pick one. `XMCL_AGENT_CONTROL_HOST` defaults to `127.0.0.1`. Do not publish that socket. A remote client that cannot reach this machine's loopback needs a tunnel or other forwarder that the client's product actually allows. This repository does not assume a particular remote app can open localhost or speak MCP.

Streamable HTTP:

1. `POST /mcp` with `Accept: application/json, text/event-stream` and `Content-Type: application/json`.
2. `initialize` returns `Mcp-Session-Id`. Send that header on later requests.
3. `GET /mcp` returns 405. This server does not push. Poll `task_status`.
4. `DELETE /mcp` ends that HTTP session. It does not stop the server.

`XMCL_AGENT_CONTROL_STDIO=1` also speaks the SDK stdio transport, which is one JSON-RPC message per line. Use that only when the client can spawn a process on this computer.

## Access

The only network restriction is the listen address: `127.0.0.1` or `localhost`. There is no pairing code, no bearer token, no instance allowlist, and no writable-root allowlist. A local client calls the tools directly. Settings can turn the server on or off and choose the port. `0` lets the operating system pick the port.

Instance-scoped URL paths would be the shape to use if a later change wanted per-instance filtering. This interface does not do that. Every tool can see the instances the launcher can see.

## Tools

`capabilities`, `instances_list`, `instances_create`, `instances_edit`, `instances_duplicate`, `instances_delete`, `accounts_list`, `modrinth_search`, `modrinth_versions`, `curseforge_search`, `curseforge_files`, `fetch`, `vfs_list`, `vfs_read`, `vfs_grep`, `vfs_write`, `vfs_rollback`, `vfs_delete`, `vfs_rm`, `install_plan`, `install_stage`, `install_status`, `install_discard`, `install_apply`, `import_modpack`, `runtime_install`, `launch`, `processes_list`, `process_stop`, `logs_read`, `launches_list`, `launch_evidence_read`, `mods_diagnose`, `java_list`, `resourcepacks_list`, `shaderpacks_list`, `saves_list`, `worlds_import`, `worlds_export`, `worlds_clone`, `world_link_server`, `custom_css_get`, `custom_css_set`, `resource_toggle`, `system_info`, `version_metadata`, `versions_list`, `version_refresh`, `version_delete`, `version_open`, `game_wait`, `server_mods_deploy`, `server_start`, `server_stop`, `remote_test`, `remote_service`, `java_diagnose`, `java_install`, `instance_diagnose`, `instance_repair`, `mod_dependencies_check`, `mod_dependencies_install`, `mod_unused_scan`, `mod_update_check`, `mod_update_stage`, `task_status`, `task_cancel`.

`tools/list` publishes the same Zod object that validates the call. Every field description is in that JSON Schema, and unknown fields are rejected instead of dropped. A validation error names the field path, the problem, and the expected fields. `version` and `loader` are not accepted aliases of `minecraft` and `fabricLoader`; the error says which field to send.

`install_apply`, `import_modpack`, `runtime_install`, and `launch` accept an optional `timeoutMs` (default `30000`, `0` to return immediately, max `300000`). If the work completes within `timeoutMs`, the settled task view (`state`, `result`, `error`, `effect`, `cancellation`) is returned directly; otherwise a running task view with `taskId` and `timedOut: true` is returned. Call `task_status` until `state` is no longer `running`. `task_cancel` sets `cancellation` to `requested` and aborts the task signal. The task stays `running` until the work settles. A `task_cancelled` rejection is `honored` and reports the worker's `effect`: `none`, `partial`, or `unknown`. A cancelled task can leave files behind. If the work still returns a result, `cancellation` is `unsupported` and `effect` is `applied`. A failed task keeps `error.code`, `error.message`, and `error.hint` from the failure. Stopping the server aborts the same signal.

`instances_create` takes `name` plus optional `minecraft` (for example `1.20.1`) and `fabricLoader` (a concrete version such as `0.16.14`, or `latest`). `latest`, `*`, and `stable` all mean the launcher's latest loader: the newest Fabric or Quilt catalog entry, Forge's `latest` label or otherwise the newest Forge build, and the newest NeoForge build from the launcher sort. The concrete version is what gets stored. Forge and NeoForge `latest` also require `minecraft`. `instances_list` returns those loader fields and the resolved version id after `runtime_install` writes it. The version id is empty until that install finishes. `instances_delete` removes an instance. `deleteFiles` defaults to true. `accounts_list` returns account ids, names, authorities, and which id `launch` uses when `user` is omitted. It does not log in and does not return tokens. The offline account id is `OFFLINE`; the word `offline` is only the CLI authority alias.

`modrinth_search` takes `query`, optional `projectType` (`mod` by default, or `resourcepack`, `shader`, `modpack`, `datapack`), and, with `instanceId`, filters to that instance's Minecraft version and (for mods and modpacks; skipped for shaders, resource packs, and datapacks) loader. `hit.best.ref` is `modrinth:<projectId>@<versionId>`. `modrinth_versions` lists the same kind of ref for one project id or slug. `curseforge_search` and `curseforge_files` discover CurseForge projects/files (default `classId: 6` for mods; `12` resource packs, `17` worlds, `4471` modpacks, `6552` shaders) and return `curseforge:<projectId>/<fileId>` refs ready for `install_plan` and `install_stage` (requires `CURSEFORGE_API_KEY`). `instances_edit` updates an existing instance's name, Minecraft version, loader versions (resolving `latest` and clearing with `""`), Java path, or JVM memory limits. `install_stage` accepts optional `kind` (`mod` default, or `resourcepack`, `shaderpack`, `save`) to stage non-mod market assets; `install_discard` clears the pending install manifest without applying it. `resource_toggle` enables, disables, or stage-removes a mod, resource pack, or shader pack (removals are staged into the install manifest for `install_apply`). `system_info` reports host OS, CPU, memory, and disk info for diagnostics. `instances_duplicate` clones an existing managed instance into a new instance. `version_metadata` queries available `minecraft`, `fabric`, `forge`, `quilt`, or `neoforge` versions (`forge` and `neoforge` require `minecraft`), and `versions_list` lists locally installed versions. `launches_list` returns recent launch records for an instance, and `launch_evidence_read` reads bounded trailing lines of `game.log`, `debug.log`, `crash-report.txt`, or `launcher-output.log` for a `launchId` or `"latest"`. `worlds_import`, `worlds_export`, and `worlds_clone` import, export (zip or directory), and clone Minecraft worlds. `install_plan` uses that ref and still returns required, optional, incompatible, and embedded dependencies.

`runtime_install` installs the runtime already stored on the instance. It accepts `side` `client` or `server` and does not accept a version field. `launch` accepts `side` and `user`. `user` is an account id from `accounts_list`. With no account, the task fails as `account_required` instead of opening a selector. The launcher's offline account is still created by `user.login` with authority `x://dev` (the CLI alias is `offline`) and a username. That login stays on the launcher command. It is not an MCP tool. `logs_read` takes `name` (for example `latest.log`), not `path`. A missing file returns `exists: false` and `lines: []`. `processes_list` `ready` is true only when `phase` is `window-ready`, after process stdout contains a window marker. KubeJS lines in `latest.log` can appear while `ready` is still false. Use `logs_read` to confirm startup. A second launch that overlaps instance preparation fails as `conflict` and tells the caller to poll the first task, then `processes_list`, before launching again. `vfs_list` with no path lists the instance directory. `mods`, `instance.json`, and `server/` can be read and written. `libraries`, `versions`, `assets`, and `jre` are omitted.

`vfs_write` `kind` is `content` or `replacements`. `expectedHash: null` with `kind: "content"` and `content` creates the file and any missing parent directories, including `kubejs/startup_scripts/` before the first launch. An existing file needs `expectedHash` from `vfs_read`, shaped `sha256:<64 hex>`. `kind: "replacements"` uses `replacements: [{ match, replace, all? }]`, and `match` is exact text. `vfs_delete` uses the same hash. A mismatch returns `conflict` with `currentHash` and a short snippet. `changeId` rolls back only while the file still has that write's hash, and only for the instance that owns the change. A second rollback of the same id conflicts. The transport is the official MCP SDK Streamable HTTP server.

JSON is parsed. TOML is parsed with `smol-toml`. KubeJS files are text with a 512 KiB limit. Whether a script runs is visible only in a later bounded `logs_read`, after `launch`.

Mods, resource packs, and shader packs are staged with `install_stage` and copied by `install_apply`. They are not text-edited.

`install_plan` inspects one market version in the instance's Minecraft version and loader. Modrinth returns required, optional, incompatible, and embedded dependencies. CurseForge maps required, optional, tool, incompatible, and embedded/included relations. A tool or optional dependency is not staged unless `includeOptional` names its project id. A missing loader, a missing compatible file, a pinned version that does not fit, a conflict, a cycle, a missing CurseForge API key, or a failed CurseForge request is `blocked`. That is not reported as an empty dependency list. The API key is never included in the result. `install_stage` defaults to `dependencies: "required"` and stages the requested version plus required dependencies that are not already installed. A blocked plan stages nothing. `dependencies: "none"` stages only the requested ref and still returns the plan.

`install_apply` accepts `side`: `client` (default), `server`, or `both`. The manifest is still materialized under `instance/mods`. `server` and `both` then copy the server-eligible jars into `instance/server/mods` through the existing server mod install. A Modrinth project whose `server_side` is `unsupported` is left out of that copy and reported. Unknown environment metadata is copied and labeled, not dropped. Calling apply again with the same jars replaces `server/mods` with that same set. `runtime_install` with `side: "server"` installs the dedicated-server runtime, including a Fabric server when the instance has `fabricLoader`. The dedicated server reads KubeJS from `server/kubejs/**`. The rest of `server/` is writable too. `process_stop` writes `/stop` only when the process is a server and `ready` is true.

Allowlisted HTTP & VFS removal tools: `fetch` performs host-allowlisted HTTPS requests (`api.modrinth.com`, `api.curseforge.com`, `launchermeta.mojang.com`, `piston-meta.mojang.com`, `piston-data.mojang.com`, `meta.fabricmc.net`, `meta.quiltmc.org`, `maven.neoforged.net`, `files.minecraftforge.net`) with automatic host credential injection (`x-api-key` for CurseForge, Modrinth OAuth `Authorization` when signed in), redirect re-validation, and a 512 KiB response cap. `vfs_rm` removes instance files: paths under `mods/`, `resourcepacks/`, and `shaderpacks/` stage removal into the install manifest for `install_apply`; paths under `saves/`, `logs/`, `crash-reports/`, and `config|kubejs|defaultconfigs|scripts|datapacks|server/` delete directly.

Local version, world, process, and server lifecycle tools: `version_refresh` refreshes local client or server version metadata, `version_delete` deletes a locally installed client version, and `version_open` opens the local versions folder (or a specific version directory) in the OS file manager. `world_link_server` links a singleplayer world save as the local server world for an instance. `game_wait` waits for a running game process to exit or sleeps for a bounded timeout. `server_mods_deploy` deploys server-compatible mods from an instance to its local server, `server_start` starts the local server (requiring an accepted EULA), and `server_stop` stops it. `remote_test` tests the SSH connection to a configured remote server, and `remote_service` manages its systemd service (`install`, `uninstall`, `start`, `stop`, `restart`).

Diagnostics, repair, and mod maintenance tools: `java_diagnose` checks Java compatibility for an instance and `java_install` installs a compatible Java runtime (or a specific major version). `instance_diagnose` inspects version resolution, libraries, assets, and Java, and `instance_repair` repairs missing or corrupted files. `mod_dependencies_check` finds missing required mod dependencies, `mod_dependencies_install` stages them into the pending install manifest, `mod_unused_scan` scans for unused library mods, `mod_update_check` finds compatible mod updates, and `mod_update_stage` stages selected updates into the pending install manifest for `install_apply`.

## Security

- Access is open to any local client because the server only listens on loopback. There is no pairing, bearer, instance grant, or writable-root grant.
- The command table is an allowlist. `login`, `user.login`, token getters, and OS shell names are denied even if a service method exists. Login is not an MCP tool.
- Tool results do not include account access tokens. Launch uses the existing `instance.launch` command, which resolves the account inside the launcher.
- Virtual paths stay inside one instance directory. `.` and `..` are rejected. Every path component is `lstat`'d and symlinks are not followed, so a link cannot escape the instance.
- `libraries`, `versions`, `assets`, and `jre` cannot be written, including through rollback. A hardlinked file (`nlink > 1`) is replaced by renaming a new file over that directory entry. The shared inode is not written in place, so a cache or another instance keeps the old bytes.
- Writes go to a temporary file, are validated, then renamed into place. The resolved path must stay inside the instance directory.
- This interface cannot chat, run commands, or change a player inside a running world.
