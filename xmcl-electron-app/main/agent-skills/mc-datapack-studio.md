---
id: mc-datapack-studio
description: Author, statically validate (1.20 vs 1.21 rules), and export Minecraft Data Packs including custom items with recipes, vanilla custom blocks (item_display + barrier/interaction), and worldgen structures linked from Model Studio & Blueprint Studio.
tags: [datapack, custom-block, custom-item, recipe, mcfunction, worldgen, structure, advancement, loot-table]
---
# Author & pair Minecraft Data Packs with 3D Models and Voxel Structures

XMCL's Data Pack Studio (`datapack_project`, `datapack_file`, `datapack_scaffold`, `datapack_export`) works natively with Minecraft's data pack format and directly links **Model Studio** (Resource Pack 3D models) and **Blueprint Studio** (voxel `.nbt` structures).

## Key Minecraft version rules (handled & validated automatically)

- **Minecraft 1.21+ (`pack_format >= 48`)**: top-level data folders and tags are **singular** (`function`, `recipe`, `loot_table`, `structure`, `advancement`, `predicate`, `item_modifier`, `tags/function`, `tags/block`, `tags/item`).
- **Minecraft 1.20.x (`pack_format <= 41`)**: folders are **plural** (`functions`, `recipes`, `structures`, `tags/functions`, etc.).
- **Minecraft 1.20.5+**: Item Components (`[minecraft:custom_name=...,minecraft:custom_data=...]`) replace legacy NBT `tag`.
- **Minecraft 1.21.2+**: `minecraft:item_model` gives any custom item a standalone 3D model without colliding with `custom_model_data`.

## Recommended workflows

### 1. Custom 3D Item or Vanilla Custom Block (Paired Resource Pack + Data Pack)
Vanilla Minecraft Data Packs cannot register native Java Block IDs, so XMCL uses the clean, zero-conflict vanilla custom-block pattern (`item_frame` placement item → `item_display` for the custom 3D model + `minecraft:barrier` or `minecraft:light` + `minecraft:interaction` hitbox for breaking/drops and optional right-click ON/OFF state toggling):

1. Design and visually inspect the 3D model(s) in **Model Studio** (`model_project` → `model_edit` → `model_texture` → `model_render`).
2. Create a Data Pack (`datapack_project({ action: "create", id: "neon-pack", namespace: "neon" })` — auto-detects the instance's Minecraft version).
3. Call `datapack_scaffold`:
   - For a custom weapon/tool/consumable: `kind: "custom_item"`, passing `modelProjectId`, `displayName`, `baseItem`, and optional `recipe`.
   - For a placeable custom 3D block: `kind: "custom_block"`, passing `modelProjectId`, optional `toggleModelProjectId` (for switchable lamps/doors/machines), `solid`, `lightLevel`, and optional `recipe`.
4. Add custom `mcfunction` / `advancement` / `loot_table` logic as needed with `datapack_file({ action: "write", id, files: { ... } })`.
5. Validate with `datapack_project({ action: "validate", id })` (checks folder plurality, JSON syntax, recipe keys, function references, and linked model IDs).
6. Export both packs together in one step:
   - `datapack_export({ id: "neon-pack", saveName: "<worldName>", linkedModelProjectIds: ["neon-lamp-off", "neon-lamp-on"], enableResourcePack: true })`.
   - When `saveName` is specified, XMCL automatically enables `file/<packName>` in `level.dat`.

### 2. Turn a Voxel Blueprint into a Natural Worldgen Structure
1. Build and inspect the structure in **Blueprint Studio** (`blueprint_project` → `blueprint_run_script` → `blueprint_render`).
2. Create a Data Pack (`datapack_project({ action: "create", id: "ruins-pack", namespace: "ruins" })`).
3. Call `datapack_scaffold({ id: "ruins-pack", kind: "worldgen_structure", blueprintId: "<bpId>", biomes: "#minecraft:is_overworld", spacing: 24, separation: 8 })`.
4. Export with `datapack_export` and share the returned `/place structure`, `/place template`, and `/locate structure` commands.
