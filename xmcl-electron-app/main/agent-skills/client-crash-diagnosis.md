---
id: client-crash-diagnosis
description: Diagnose and fix local Minecraft client crashes, mod-vs-mod version conflicts, mod-vs-loader mismatches, Mixin errors, shader/Sodium/Iris/GPU crashes, Java/OOM failures, and run batch binary-search mod bisecting with launch verification.
tags: [client, crash, diagnosis, troubleshoot, mods, bisect, conflict, mixin, loader, opengl, gpu, shader, oom, java]
---

# Local Minecraft Client Crash Diagnosis & Repair

Follow this evidence-first workflow whenever the user's local Minecraft client crashes, fails to launch, freezes on startup, or closes with a non-zero exit code.

## 1. Gather structured crash evidence first

1. Call `invoke_tool({ name: "client_diagnose", args: {} })` first (pass `launchId` if given by the crash dialog).
   - Inspects `crash-reports/*.txt`, `hs_err_pid*.log`, `logs/latest.log`, `logs/debug.log`, `launches/latest`, and `mods_diagnose` (including Fabric `breaks`/`conflicts`, Quilt deps, NeoForge `type="incompatible"`, loader mismatches, duplicates, and Java version).
   - Classifies the failure into `gpu_driver_opengl`, `shader_render_conflict`, `mod_conflict`, `loader_version_mismatch`, `missing_dependency`, `mixin_conflict`, `java_version_mismatch`, `oom_heap`, `oom_killed`, `corrupt_config`, `ticking_entity`, `ticking_block_entity`, `corrupt_world`, `duplicate_mod`, or `unknown`.
2. For large logs (`>8 MiB debug.log`) or rotated archives (`logs/*.log.gz`), use:
   - `invoke_tool({ name: "client_logs_search", args: { source: "all", query: "Caused by:|Exception|FATAL|ERROR", contextLines: 3 } })`
3. When a crash stack names a class, package, or mixin config without naming the JAR, reverse-lookup the owning mod and its `depends`/`breaks`/`conflicts` metadata:
   - `invoke_tool({ name: "mod_inspect", args: { scope: "client", query: "<class-or-mixin-or-modId>" } })`

## 2. Targeted repair playbook by root cause

- **`mod_conflict` (`breaks` / `conflicts` / `incompatible` between Mod A and Mod B)**:
  - Check `modsSummary.incompatibilities` (entries with `conflict: true`) and `mod_inspect` to see the exact conflicting version range.
  - Prefer **switching one mod to a compatible version** (upgrade or downgrade via `modrinth_versions` / `curseforge_files` → `install_stage({ ref, dependencies: "none" })` → `install_apply`; `install_stage` automatically replaces the old JAR to avoid duplicates), OR **disabling** the redundant/conflicting mod via `resource_toggle({ kind: "mod", name: "<fileName>", action: "disable" })` (non-destructive, easily reversible).
- **`loader_version_mismatch` (Mod requires newer/older Fabric, Forge, NeoForge, or Quilt loader)**:
  - Compare the required loader range from `client_diagnose` / `mods_diagnose` against the instance's `runtime`.
  - If upgrading the loader satisfies all mods (the common case, e.g. Fabric Loader `0.16.10` → newer `0.16.x`), read `v:skills/instance-runtime-change`, query `version_metadata`, update atomically via `instances_edit`, and install with `runtime_install`.
  - Otherwise, downgrade/switch the specific incompatible mod via `mod_update_check` + `mod_update_stage({ mods: ["<mod>"] })` (or `modrinth_versions` + `install_stage`) + `install_apply`.
- **`missing_dependency` / `duplicate_mod`**:
  - Run `mod_dependencies_check` → `mod_dependencies_install` → `install_apply` (or `install_stage` for exact version matching the instance's loader).
  - For duplicate JARs, disable the older duplicate via `resource_toggle({ kind: "mod", name: "<oldJar>", action: "disable" })` or stage-remove it (`action: "remove"` + `install_apply`).
- **`shader_render_conflict` / `mixin_conflict`**:
  - Check `v:skills/sodium-neoforge-black-screen` for Sodium + NeoForge black-screen issues.
  - Pair Sodium/Embeddium with matching Iris/Oculus/Indium versions using `mod_inspect` + `modrinth_versions`, or temporarily disable the offending rendering/mixin mod via `resource_toggle`.
- **`java_version_mismatch` / `oom_heap` / `oom_killed`**:
  - Run `java_diagnose` / `read({ path: "v:java" })`; install and switch Java via `java_install` + `instances_edit`.
  - For OOM, compare `v:system` RAM with `instance.json` `maxMemory` and adjust `maxMemory` / `vmOptions` via `instances_edit`.
- **`gpu_driver_opengl`** (`GLFW error 65542/65543`, `EXCEPTION_ACCESS_VIOLATION` in `nvoglv64` / `atio6axx` / `igxelpicd64`):
  - Report the exact driver/DLL crash plainly to the user (recommend updating GPU driver and running on the discrete GPU), and offer to test disabling shader/render mods.
- **`corrupt_config`**:
  - Inspect the config file listed in `analysis.referencedConfigs`, fix syntax with `write`, or remove (`vfs_rm`) so the mod regenerates defaults.

## 3. Binary-search mod bisecting (when logs don't name a clear culprit)

When a large modpack crashes with an unclear stack trace (e.g. generic NPE or silent exit):
1. List enabled mods (never disable core APIs like `fabric-api` / `architectury` / `geckolib` unless isolating them specifically, or keep note of library dependencies).
2. Use **batch** `resource_toggle` to disable half the suspect mods in **one single confirmation**:
   - `invoke_tool({ name: "resource_toggle", args: { kind: "mod", names: ["mod1.jar", "mod2.jar", ...], action: "disable" } })`
3. Test-launch and wait for window-ready or crash:
   - `invoke_tool({ name: "launch", args: { side: "client" } })`
   - `invoke_tool({ name: "game_wait", args: { pid, waitFor: "ready", timeoutMs: 120000 } })`
4. Narrow the suspect half:
   - If `status: "ready"`: the culprit is inside the disabled half — re-enable half of the disabled group via batch `resource_toggle({ action: "enable", names: [...] })` and retest.
   - If `status: "crashed"`: the culprit is still inside the enabled group — disable half of the remaining enabled suspects and retest.
5. Once the exact culprit mod is isolated, **re-enable all innocent mods** with one batch `resource_toggle({ action: "enable", names: [...] })`, and keep only the culprit disabled (or switch its version).

## 4. Mandatory post-fix verification loop

Never claim a client crash is fixed until Minecraft launches cleanly:
1. Call `invoke_tool({ name: "launch", args: { side: "client" } })` to get `{ pid }`.
2. Call `invoke_tool({ name: "game_wait", args: { pid, waitFor: "ready", timeoutMs: 120000 } })`.
   - `status: "ready"` means the Minecraft window opened cleanly without crashing — fix verified!
   - `status: "crashed"` returns the fresh `analysis` and `crashReport` so you can immediately diagnose and resolve any secondary conflict.
