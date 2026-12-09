---
id: marketplace-resource-install
description: Discover compatible marketplace (modrinth/curseforge) resources, stage exact files, review pending changes, and apply them once.
tags: [marketplace, modrinth, curseforge, mod, resourcepack, shaderpack, modpack, datapack, install]
---
# Install resources from a marketplace

Use current tool and provider results as authoritative for available versions and compatibility. Inspect exact tool schemas with `read({ path: "v:tools/<name>" })` or search tools with `search({ path: "v:tools", query: "modrinth" })` / `search({ path: "v:tools", query: "curseforge" })`.

## 1. Check the target and hardware

1. Inspect the selected instance runtime (`read({ path: "instance.json" })`) and existing resources (`read({ path: "mods" })`, `read({ path: "resourcepacks" })`, `read({ path: "shaderpacks" })`) before searching.
2. Before recommending shaders, high-resolution resource packs, large modpacks, or performance-heavy mods, read `v:system` (`read({ path: "v:system" })`) and account for CPU, memory, disk, and GPU capabilities.
3. Use `invoke_tool({ name: "version_metadata", args: { kind: "<forge|neoforge|fabric|quilt>", minecraft } })` to inspect mod-loader versions. When the selected instance runtime must change, call `invoke_tool({ name: "instances_edit", args: { minecraft: "<version>", "<forge|neoForged|fabricLoader|quiltLoader>": "<exact-version>", clearOtherLoaders: true } })` with exact versions, followed by `invoke_tool({ name: "runtime_install", args: {} })`.

## 2. Search with compatible filters

1. `modrinth_search` accepts `projectType` (`"mod" | "resourcepack" | "shader" | "modpack" | "datapack"`), and `curseforge_files` accepts `projectId`.
2. `modrinth_search`, `modrinth_versions`, `curseforge_search`, and `curseforge_files` default to the selected instance Minecraft version and mod loader and report their effective filters. Pass `all: true` only when intentionally requesting unfiltered results.
3. Use `invoke_tool({ name: "fetch", args: { url: "..." } })` (see `v:skills/marketplace-api`) to inspect specific project metadata, categories, changelogs, or hashes when needed.

## 3. Resolve exact install references

1. Select a compatible version or file and use the exact provider `installRef` returned by a Modrinth or CurseForge search, version, or file result (e.g. `modrinth:<projectId>@<versionId>` or `curseforge:<modId>/<fileId>`).
2. Stage resources with `invoke_tool({ name: "install_stage", args: { ref: "<installRef>", kind?: "mod" | "resourcepack" | "shaderpack" | "save", dependencies?: "required" | "none" } })`. `kind` defaults to `"mod"`; pass `"resourcepack"`, `"shaderpack"`, or `"save"` for non-mod market assets. `dependencies` defaults to `"required"`.
3. Never pass search filters to `install_stage`, and never pass a marketplace slug as a bare local path.

## 4. Stage and apply once

1. `install_stage` only stages pending changes. Staging does not require confirmation, and staged files are not installed yet.
2. Stage every requested resource, then inspect the complete pending set with `read({ path: "v:manifest" })`.
3. Call `invoke_tool({ name: "install_apply", args: {} })` once after review. Applying requires user confirmation.
4. After an apply that changes mods, inspect its `modDiagnosis` result for dependency incompatibilities or duplicates before continuing. Treat a `pending` diagnosis as inconclusive. The same diagnosis is retained as passive launcher context.
