---
id: sodium-neoforge-black-screen
description: Troubleshoot a NeoForge black screen involving Sodium by testing compatible Sodium versions before checking and updating NeoForge.
tags: [sodium, neoforge, black-screen, shader, iris, compatibility, troubleshooting]
---
# Troubleshoot a Sodium black screen on NeoForge

Use this when a NeoForge instance with Sodium opens to a black screen.

## 1. Try another Sodium version

1. Inspect `read({ path: "launches/latest/game.log" })`, `read({ path: "instance.json" })`, and `read({ path: "mods" })` to confirm the exact Minecraft, NeoForge, and Sodium versions.
2. Run `invoke_tool({ name: "mod_update_check", args: { skipVersion: false } })`. Choose a compatible Sodium version; it may be an upgrade or downgrade.
3. Stage only the Sodium replacement, review `read({ path: "v:manifest" })`, then call `invoke_tool({ name: "install_apply", args: {} })` once. Keep Iris, shader packs, and unrelated mods unchanged.
4. Launch once and inspect the new log. For this failure, switch the Sodium version first.

## 2. Then check NeoForge

1. If Sodium versions still fail, call `invoke_tool({ name: "version_metadata_loader", args: { loader: "neoforge", minecraft: "<minecraftVersion>", refresh: true } })`; it returns the newest version first.
2. If the instance is not current, call `invoke_tool({ name: "instance_runtime_set", args: { loader: "neoforge", loaderVersion: "<exact-version-from-list>" } })`, followed by `invoke_tool({ name: "instance_install", args: {} })`.
3. Repair reported mod incompatibilities with `mod_update_check`, `mod_update_stage`, `read({ path: "v:manifest" })`, and `install_apply`.
4. Launch once and report the tested Sodium/NeoForge combination if the black screen remains.
