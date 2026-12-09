---
id: marketplace-api
title: Marketplace & Metadata HTTP APIs
description: Query Modrinth, CurseForge, Mojang, and mod-loader metadata APIs directly with the allowlisted fetch tool.
tags: [marketplace, modrinth, curseforge, mojang, api, fetch, metadata, hash, changelog, categories]
---
# Query Marketplace & Metadata APIs with `fetch`

For routine search and version discovery, prefer the built-in `modrinth_search`, `modrinth_versions`, `curseforge_search`, and `curseforge_files` tools. When you need project details, categories, tags, changelogs, file hashes/fingerprints, user/team info, or upstream loader/Mojang metadata, call `invoke_tool({ name: "fetch", args: { url, method?, headers?, body?, timeoutMs? } })`.

## Allowed hosts & automatic authentication

- Allowed HTTPS hosts: `api.modrinth.com`, `api.curseforge.com`, `launchermeta.mojang.com`, `piston-meta.mojang.com`, `piston-data.mojang.com`, `meta.fabricmc.net`, `meta.quiltmc.org`, `maven.neoforged.net`, `files.minecraftforge.net`.
- `api.curseforge.com`: the launcher host automatically injects `x-api-key` from the host configuration.
- `api.modrinth.com`: the launcher host automatically injects the signed-in user's Modrinth `Authorization` header when available.
- Caller-supplied `Authorization`, `x-api-key`, `Cookie`, and `Host` headers are stripped.
- `GET` requests run without confirmation; mutating methods (`POST`, `PUT`, `PATCH`, `DELETE`) require user confirmation.

## Modrinth API (`https://api.modrinth.com/v2/...`)

- Project details: `GET https://api.modrinth.com/v2/project/<id-or-slug>` (or batch `GET https://api.modrinth.com/v2/projects?ids=["id1","id2"]`)
- Version details: `GET https://api.modrinth.com/v2/version/<version-id>`
- Lookup by file hash: `GET https://api.modrinth.com/v2/version_file/<sha1-or-sha512>?algorithm=sha1`
- Tags & categories: `GET https://api.modrinth.com/v2/tag/category`, `.../tag/loader`, `.../tag/game_version`, `.../tag/license`
- Users & teams: `GET https://api.modrinth.com/v2/user/<id-or-username>`, `GET https://api.modrinth.com/v2/project/<id-or-slug>/members`

## CurseForge API (`https://api.curseforge.com/v1/...`)

- Project details: `GET https://api.curseforge.com/v1/mods/<modId>`
- Project description: `GET https://api.curseforge.com/v1/mods/<modId>/description`
- File details & changelog: `GET https://api.curseforge.com/v1/mods/<modId>/files/<fileId>`, `GET https://api.curseforge.com/v1/mods/<modId>/files/<fileId>/changelog`
- Categories: `GET https://api.curseforge.com/v1/categories?gameId=432`
- Batch lookup / fingerprints (requires confirmation as `POST`): `POST https://api.curseforge.com/v1/mods/files` with `{ fileIds: [...] }`, or `POST https://api.curseforge.com/v1/fingerprints/432` with `{ fingerprints: [...] }`

## Mojang & Mod-Loader Metadata

- Minecraft version manifest: `GET https://piston-meta.mojang.com/mc/game/version_manifest_v2.json`
- Fabric loader versions: `GET https://meta.fabricmc.net/v2/versions/loader`
- Quilt loader versions: `GET https://meta.quiltmc.org/v3/versions/loader`
