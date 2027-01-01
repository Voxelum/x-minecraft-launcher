---
id: together-dedicated-server
description: Provision and manage XMCL Together cloud-hosted dedicated Minecraft servers, including regions and pricing, creation, modpack deployment, start/stop, live console commands, settings, world download/reset, and cancellation.
tags: [together, dedicated, server, cloud, rental, hosting, console, world, billing]
---
# Manage an XMCL Together dedicated server

Managed Together servers are cloud-hosted by XMCL. There is no raw root SSH access — use the `dedicated_server_*` tools for lifecycle, settings, console, and world management.

## 1. Discover catalog, regions, pricing, and existing servers (read-only)

1. Browse available regions and tiers via `invoke_tool({ name: "dedicated_server_catalog", args: {} })`:
   - Lists 5 global regions, `recommendedRegionCode`, 3 performance tiers (`Camp`, `Lodge`, `Village`), and each region/offer's `availabilityStatus`.
2. List the user's existing managed servers via `invoke_tool({ name: "dedicated_server_list", args: {} })` or inspect one server via `invoke_tool({ name: "dedicated_server_get", args: { serviceId } })`.

## 2. Create a managed server (HIGH RISK billing mutation)

1. Before calling `dedicated_server_create`, clearly present the chosen **region**, **tier**, **monthly base price + hourly usage rate**, and **subdomain** to the user.
2. Refuse or warn when a region or offer has `availabilityStatus: "coming_soon"` — do not attempt to create on unavailable regions.
3. Create the server via `invoke_tool({ name: "dedicated_server_create", args: { offerId, offerVersion, name?, subdomain? } })`.

## 3. Deploy a local instance and modpack

1. Deploy the current or specified instance via `invoke_tool({ name: "dedicated_server_deploy_instance", args: { serviceId, instanceId?, onlineMode?, motd? } })`.
2. Official Modrinth and CurseForge mods are downloaded directly on the dedicated server instance from official CDNs. Client-only mods are automatically excluded and returned in `skippedClientOnlyMods` — always report any skipped mods back to the user so they know what was omitted.

## 4. Configure settings and idle auto-stop

1. Update server metadata, idle auto-stop, and gameplay properties via `invoke_tool({ name: "dedicated_server_update", args: { serviceId, name?, subdomain?, idleAutoStopMinutes?, onlineMode?, motd?, maxPlayers?, viewDistance?, difficulty?, gamemode?, pvp?, whitelistEnabled? } })`.
2. If the server is currently running, note that gameplay property changes apply on the next start.

## 5. Start and track lifecycle progression

1. Start the server via `invoke_tool({ name: "dedicated_server_start", args: { serviceId } })` (billing mutation: 1-hour minimum usage charge plus automatic rolling lease renewal while running).
2. While the server is in a transitional state (`creating`, `bootstrapping`, `saved`, `releasing`), poll `dedicated_server_get({ serviceId })` or advance a step with `invoke_tool({ name: "dedicated_server_advance", args: { serviceId, action: "reconcile" | "bootstrap" | "release" } })`.

## 6. Live console, online players, and commands (including OP / whitelist)

1. Identify the bound server first: check `Bound Together dedicated server` in the session context or `read({ path: "v:server" })` (`dedicatedServiceId` / `dedicatedServer`). Fall back to `dedicated_server_list` if no binding is present.
2. Inspect recent logs, `onlinePlayers`, `onlinePlayerNames`, and `lastError` via `invoke_tool({ name: "dedicated_server_console_read", args: { serviceId } })`.
   - For crashes, OOM kills, or failed startups (including after an allocation already released), read `v:skills/server-crash-diagnosis` and run `invoke_tool({ name: "server_diagnose", args: { target: "together", serviceId } })` or `invoke_tool({ name: "dedicated_server_diagnostics_read", args: { serviceId } })`.
   - To exclude a crashing mod from Together deployment without touching the user's client mods, call `dedicated_server_deploy_instance({ serviceId, excludeMods: ["<modId-or-fileName>"] })`.
3. Send live Minecraft console commands (for example `op <profileName>`, `whitelist add <profileName>`, `say ...`) via `invoke_tool({ name: "dedicated_server_console_command", args: { serviceId, command: "..." } })`.
   - When the user asks to OP themselves, use `selected.profileName` from `read({ path: "v:accounts" })` (or `Selected Minecraft player` in the session context) — never pass an email address (`username`).
   - If the Together server is currently **stopped / paused** (no `ready` allocation), `dedicated_server_console_command` cannot run yet because there is no offline `ops.json` editor on Together servers. Clearly tell the user the server must be started first, and ask before calling `dedicated_server_start` (billing mutation).
4. Remember: managed servers do not expose raw root SSH; use `dedicated_server_console_read`, `dedicated_server_console_command`, `dedicated_server_update`, and world tools instead.

## 7. Stop, world backup/reset, and cancel

- **Stop & save world cleanly** (HIGH RISK): read `activeAllocation.generation` via `dedicated_server_get`, then request approval for that specific run: `invoke_tool({ name: "dedicated_server_stop", args: { serviceId, generation } })`. Never substitute a newer generation. An accepted stop is not a confirmed save: check the same generation’s committed snapshot and release before reporting success.
- **Download latest saved world snapshot** (read-only): `invoke_tool({ name: "dedicated_server_world_download", args: { serviceId } })` — returns a signed download URL.
- **Wipe / reset world** (stopped servers only, HIGH RISK): `invoke_tool({ name: "dedicated_server_world_reset", args: { serviceId } })`.
- **Cancel subscription** (stopped servers only, HIGH RISK): `invoke_tool({ name: "dedicated_server_cancel", args: { serviceId } })`.
