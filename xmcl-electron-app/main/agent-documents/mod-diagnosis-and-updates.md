---
id: mod-diagnosis-and-updates
description: Check missing mod dependencies, scan unused library mods, and check/stage/apply mod updates for the selected instance.
tags: [mods, dependencies, updates, unused, diagnosis, compatibility, manifest]
---
# Diagnose and update installed mods

## 1. Inspect installed mods and instance runtime

1. Read `instance.json` (`read({ path: "instance.json" })`) and list mods (`read({ path: "mods" })`, paginate with `offset` if truncated).
2. Run `invoke_tool({ name: "instance_diagnose", args: {} })` to check resolved version, libraries, assets, and Java.

## 2. Check and install missing dependencies

1. Run `invoke_tool({ name: "mod_dependencies_check", args: {} })`.
2. If missing dependencies are reported, stage them with `invoke_tool({ name: "mod_dependencies_install", args: {} })`.

## 3. Check and stage mod updates

1. Run `invoke_tool({ name: "mod_update_check", args: { skipVersion: false } })` (or specify `policy: "modrinth" | "curseforge" | "modrinthOnly" | "curseforgeOnly"`).
2. Stage available updates with `invoke_tool({ name: "mod_update_stage", args: {} })`.
3. Optionally scan for unused library mods with `invoke_tool({ name: "mod_unused_scan", args: {} })` and stage removals via `invoke_tool({ name: "vfs_rm", args: { paths: ["mods/<fileName>"] } })`.

## 4. Review and apply once

1. Review all pending additions and removals with `read({ path: "v:manifest" })`.
2. Apply once with `invoke_tool({ name: "install_apply", args: {} })` (requires user confirmation) and inspect the returned `modDiagnosis`.
