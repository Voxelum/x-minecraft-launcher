---
id: mc-model-studio
description: Design, texture, visually inspect in 3D, and export custom Minecraft Java block/item models and resource packs using XMCL's native Model Studio tools.
tags: [model, blockbench, resourcepack, texture, pixel-art, item, block, 3d, custom-model]
---
# Create & inspect custom Minecraft 3D models and textures

XMCL exposes a native Minecraft Java model & pixel texture studio (`model_project`, `model_edit`, `model_texture`, `model_render`, `model_export`) plus an instance asset dictionary (`mc_assets_search`, `mc_assets_read`).

The data format is pure Minecraft Java model JSON (`elements`, `faces`, `textures`, `display`), coordinates are in Minecraft model units (`0..16` is one standard block; valid bounds are `-16..32`; element rotations are single-axis in `[-45, 45]`, classically `-45, -22.5, 0, 22.5, 45`).

## Fast, high-quality workflow (minimize round-trips!)

1. **Inspect existing vanilla / mod assets when relevant**:
   - `mc_assets_search` / `mc_assets_read` (pass `includePixelGrid: true` on PNGs to inspect exact pixel layout).
2. **Create or import a project**:
   - `invoke_tool({ name: "model_project", args: { action: "create", id: "red-lantern", namespace: "custom", modelPath: "block/red_lantern", displayPreset: "block" } })`
   - Remodel / retexture existing asset: `action: "import_asset", assetId: "minecraft:block/lantern"`.
3. **Build clean, Z-fighting-free geometry in ONE batch + `autoPackUv`**:
   - Call `model_edit` with ALL base elements in a single `add_elements` op, using `mirror` (`duplicate: true`) for symmetric parts, and pass `autoPackUv: { textureKey: "0", pixelsPerBlock: 16, fillBackground: "#1e222a" }` **in the same call**!
   - **Group parts by material** via `group` (e.g. `group: "wood"`, `group: "metal"`, `group: "glow"`, `group: "roof"`) and give every element a clear `name`.
   - **Prevent Z-fighting**: never place two cubes with coplanar overlapping faces; inset or recess adjacent trims by `0.2..0.5` units.
   - **Block bounds**: keep placeable furniture/block models within `y: 0..16` (unless intentionally oversized for `item_display`). Set `shade: false` (and `light_emission: 15`) on glowing cores/screens so they stay vibrant from all angles.
4. **Paint ALL groups & faces in ONE `model_texture` call using `paintFaces`!**
   - **STRONGLY PREFERRED**: use `model_texture({ id, paintFaces: [ ... ] })` instead of manually calculating atlas `(x, y)` coordinates or calling `model_texture` 5 separate times!
   - Each `paintFaces` entry targets an element name, `"group:<name>"`, or `"*"`, with `faces: ["all"]` / `["sides"]` / `["up", "down", ...]`, and automatically maps your `grid` (ASCII pixel art) or procedural `ops` (`gradient`, `rect_outline`, `noise`) straight into every matching face's exact UV rectangle:
     ```json
     {
       "id": "red-lantern",
       "paintFaces": [
         { "target": "group:wood", "faces": ["all"], "ops": [{ "op": "gradient", "from": "#4a2511", "to": "#6e3819", "direction": "vertical" }, { "op": "noise", "amount": 8, "monochrome": true }] },
         { "target": "group:gold", "faces": ["all"], "ops": [{ "op": "fill", "color": "#d4a838" }, { "op": "noise", "amount": 6, "monochrome": true }] },
         { "target": "core", "faces": ["sides"], "grid": { "palette": { "R": "#b31b1b", "O": "#ff5522", "Y": "#ffdd66", "W": "#fff7cc" }, "rows": ["RROORR", "ROYYOR", "OYWWYO", "OYWWYO", "ROYYOR", "RROORR"] } }
       ]
     }
     ```
   - `autoPackUv` already resizes the `#0` canvas to match the exact power-of-two atlas dimensions, so never overwrite it with `create` unless intentionally changing resolution.
5. **Visually inspect in 3D and refine once**:
   - Call `invoke_tool({ name: "model_render", args: { id: "red-lantern", mode: "sheet", size: 640 } })` to inspect the 2×2 multi-angle 3D render.
   - Only iterate if the render reveals an actual visual flaw (proportion, contrast, alignment); aim to finish a crisp 3D model in 3–5 tool calls total.
6. **Export or embed into a 3D Building**:
   - Embed in a building: use `b.placeModel(x, y, z, "red-lantern", { rotationY, scale, solid, lightLevel })` inside `blueprint_run_script`!
   - Export as Resource Pack: `model_export({ id: "red-lantern", enablePack: true })`.
