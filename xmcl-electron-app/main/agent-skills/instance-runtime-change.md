---
id: instance-runtime-change
description: Change the selected instance Minecraft or mod-loader version, validate compatibility, clear conflicting runtimes, and install the resolved version.
tags: [instance, runtime, minecraft, version, upgrade, downgrade, loader, modloader, forge, neoforge, fabric, quilt]
---
# Change an instance Minecraft or mod-loader version

Runtime changes do not update mods or other instance content.

## 1. Choose a compatible target

1. Read `instance.json` (`read({ path: "instance.json" })`) and inspect installed mods (`read({ path: "mods" })`).
2. Discover Minecraft versions via `invoke_tool({ name: "version_metadata", args: { kind: "minecraft", type: "release" } })`.
3. Discover loader versions via `invoke_tool({ name: "version_metadata", args: { kind: "<forge|neoforge|fabric|quilt>", minecraft: "<minecraftVersion>" } })` and choose an exact returned loader version.

## 2. Change only the mod loader

Call `invoke_tool({ name: "instances_edit", args: { "<forge|neoForged|fabricLoader|quiltLoader>": "<exact-version>", clearOtherLoaders: true } })` using the exact top-level loader field (`forge`, `neoForged`, `fabricLoader`, or `quiltLoader`).

Use this when Minecraft stays unchanged. `clearOtherLoaders: true` clears conflicting loaders, OptiFine, and LabyMod. Then install the resolved version via `invoke_tool({ name: "runtime_install", args: {} })`.

## 3. Change Minecraft and runtime together

Set the exact Minecraft and loader versions atomically:

```json
{
  "name": "instances_edit",
  "args": {
    "minecraft": "1.21.1",
    "fabricLoader": "<exact-version-from-version-metadata>",
    "clearOtherLoaders": true
  }
}
```

To remove every mod loader instead, pass `{ "minecraft": "<version>", "noLoader": true }`. Runtime changes do not install files; always run `invoke_tool({ name: "runtime_install", args: {} })` afterward.

## 4. Install and verify

1. Re-read `instance.json` (`read({ path: "instance.json" })`), run `invoke_tool({ name: "instance_diagnose", args: {} })`, and review the returned mod diagnosis.
2. For incompatible mods, run `invoke_tool({ name: "mod_update_check", args: { skipVersion: false } })`; this may upgrade or downgrade a mod. Then stage updates via `invoke_tool({ name: "mod_update_stage", args: {} })`, review `read({ path: "v:manifest" })`, and apply once via `invoke_tool({ name: "install_apply", args: {} })`.
3. Launch only when requested and inspect the new log (`read({ path: "launches/latest" })`) if it fails.
