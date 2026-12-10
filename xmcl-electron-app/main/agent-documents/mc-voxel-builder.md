---
id: mc-voxel-builder
description: Design, procedurally generate with isolated Node vm JS scripts, inspect in 3D/Y-slices, and export Minecraft voxel buildings and structures (.litematic, .schem, .nbt).
tags: [building, architecture, voxel, blueprint, schematic, litematica, worldedit, structure, nbt, map]
---
# Build & inspect Minecraft voxel structures and maps

XMCL provides a voxel building & schematic studio (`blueprint_project`, `blueprint_edit`, `blueprint_run_script`, `blueprint_render`, `blueprint_export`) backed by native Minecraft schematic formats (`.litematic`, `.schem`, `.nbt`, Building Gadgets `.json`).

## Recommended workflow

1. **Create or import a blueprint**:
   - Fresh build: `invoke_tool({ name: "blueprint_project", args: { action: "create", id: "tang-pavilion", size: { x: 21, y: 18, z: 21 } } })`
   - Edit an existing building: `action: "import_file", fileName: "house.litematic"`.
   - Use `mc_assets_search` / `mc_assets_read` when referencing mod blocks or checking valid blockstate properties.
2. **Generate voxel geometry with a single modular `blueprint_run_script`**:
   - **Always prefer `blueprint_run_script`** for buildings, pavilions, castles, bridges, interiors, trees, and terrain! It runs JavaScript in an isolated Node `vm` sandbox (no fs/network/require) with pre-bound `b` / `builder` methods:
     - `b.set(x, y, z, block)` / `b.get(x, y, z)` / `b.isAirAt(x, y, z)`
     - `b.fill(x1, y1, z1, x2, y2, z2, block, mode)` (`solid` | `hollow` | `walls` | `outline` | `keep` | `replace`)
     - `b.line(x1, y1, z1, x2, y2, z2, block, thickness)`
     - `b.cylinder(cx, y0, cz, radius, height, block, hollow)`
     - `b.sphere(cx, cy, cz, radius, block, { hollow, dome })`
     - `b.gableRoof(x1, baseY, z1, x2, z2, { stairs, ridgeBlock, gableWall, ridgeAxis })`
     - `b.pagodaRoof(x1, baseY, z1, x2, z2, { stairs, slab, fillBlock, cornerBlock, ridgeBlock, levels, upturnCorners })` — four-sided hipped / East-Asian curved-eave roof in one call!
     - `b.arch(cx, yBase, cz, span, height, axis, block, { stair, slab, clearInterior })` — framed archway with optional inverted stair corbels!
     - `b.layerGrid(y, palette, rows, originX, originZ)` — ASCII floor plans & furniture layouts
     - `b.replace(fromBlock, weightedMix)` — instant weathering/material texture variation (e.g. `[{ block: 'minecraft:stone_bricks', weight: 7 }, { block: 'minecraft:mossy_stone_bricks', weight: 2 }, { block: 'minecraft:cracked_stone_bricks', weight: 1 }]`)
     - `b.copyRegion(src, dst, { rotateY, mirror, skipAir })` / `b.mirrorRegion(src, axis, plane)` — automatically rotates/mirrors stairs, doors, fences, logs
     - `b.setBlockEntity(x, y, z, data)` / `b.addEntity(x, y, z, data)`
     - `b.placeModel(x, y, z, modelId, { rotationY?, scale?, solid?, lightLevel? })` — places a custom 3D model from **Model Studio** directly inside the building as a native `minecraft:item_display` entity (bottom-anchored on the voxel floor, with optional `barrier` or `light` block). Custom models placed this way are **rendered natively as full 3D textured models inside the building** by `blueprint_render` and the interactive 3D preview!
   - For quick targeted fixes after inspection, use `blueprint_edit` with declarative `ops[]` (including `{ op: "place_model", ... }`).
3. **Architectural craftsmanship checklist** (makes buildings look hand-crafted instead of flat boxes):
   - **Depth & Framing**: recess wall fills 1 block behind corner pillars/beams; add foundation plinths, eaves overhang (at least 1–2 blocks past walls), and window sills/shutters.
   - **Material Palette**: pair 1 structural stone/wood + 1 contrasting trim + 1 accent roof color + subtle weathering mix (`b.replace`).
   - **Interior + Custom 3D Props**: furnish each floor (staircases connecting floors without blocking doorways, tables, railings, bookshelves, carpets) and place custom 3D models (`b.placeModel(...)`) for hero pieces like lanterns, statues, tea tables, or anvils!
4. **Inspect visually in 3D — exterior AND interior cutaway**:
   - Call `blueprint_render({ id, mode: "sheet", size: 768 })` for the 2×2 exterior multi-angle overview.
   - **For multi-story or furnished buildings, also call `blueprint_render({ id, mode: "sheet", maxY: <floorCeilingY>, size: 640 })`** to inspect the cutaway interior layout and verify furniture, stairs, and placed custom 3D models!
   - When the active instance is an older MC version (e.g. 1.7.10) that lacks modern block textures, XMCL automatically falls back to the latest installed Minecraft client jar for textures.
5. **Export into the instance (only when requested)**:
   - Litematica / WorldEdit: `blueprint_export({ id, format: "litematic" })` (or `"schem"`).
   - Directly into a Minecraft world for `/place template`: `format: "structure", saveName: "<worldName>", namespace: "custom"`.
