---
id: mc-skin-studio
description: Design, edit multi-layer Minecraft player skins (Classic Steve 4px arms & Slim Alex 3px arms), preview in 3D, save/re-edit via XMCL Local Closet, and upload directly to a signed-in Minecraft account.
tags: [skin, player, alex, slim, steve, classic, closet, wardrobe, upload, avatar, pixel-art, layer]
---
# Create, edit, preview & upload Minecraft player skins

XMCL provides a native multi-layer Player Skin Studio (`skin_project`, `skin_layer`, `skin_edit`, `skin_render`, `skin_save`).

## Core concepts

1. **Two arm models (`variant`)**:
   - `"classic"` — Steve model with **4px-wide arms** (`right_arm` / `left_arm` front & back are `4×12`, top & bottom are `4×4`).
   - `"slim"` — Alex model with **3px-wide arms** (`right_arm` / `left_arm` front & back are `3×12`, top & bottom are `3×4`).
   - `skin_edit` (`paintParts`) and `skin_render` automatically adapt every UV rectangle and 3D arm mesh to the project's `variant`! You can switch `variant` later via `skin_project({ action: "set_meta", id, variant })`.

2. **Two kinds of "layers" working together**:
   - **Canvas editing layers (`skin_layer` / `layerId`)**: non-destructive bottom-to-top Photoshop-style RGBA layers stored in the project (defaults: `"base"` → `"clothing"` → `"accessories"`, or custom layers via `skin_layer`). You can add, hide/show (`visible`), adjust `opacity`, duplicate, reorder, merge down, or flatten layers without destroying lower layers.
   - **Minecraft 3D skin layers (`partLayer` inside `paintParts`)**:
     - `"base"` — the inner skin body (`head`, `body`, `right_arm`, `left_arm`, `right_leg`, `left_leg`). Keep `"base"` opaque so the skin never shows black voids in-game!
     - `"overlay"` — Minecraft's raised 2nd 3D layer (**hat**, **jacket**, **left/right sleeves**, **left/right pants**). Use transparent pixels (`.`) wherever the inner skin should show through; great for 3D bangs/hair strands, glasses, crowns, hoods, collars, cuffs, belts, and boots!

## Exact face dimensions (`width × height` in pixels)

- `head` (base & overlay): all 6 faces = **8×8**
- `body` (base & overlay): `front`/`back` = **8×12**, `left`/`right` = **4×12**, `top`/`bottom` = **8×4**
- `right_arm` / `left_arm` (base & overlay):
  - Classic (`variant: "classic"`): `front`/`back` = **4×12**, `left`/`right` = **4×12**, `top`/`bottom` = **4×4**
  - Slim (`variant: "slim"`): `front`/`back` = **3×12**, `left`/`right` = **4×12**, `top`/`bottom` = **3×4**
- `right_leg` / `left_leg` (base & overlay): `front`/`back` = **4×12**, `left`/`right` = **4×12**, `top`/`bottom` = **4×4**

## Fast, high-quality workflow

1. **Create a new skin OR import an existing skin for re-editing**:
   - New skin:
     `invoke_tool({ name: "skin_project", args: { action: "create", id: "cyber-mage", name: "Cyber Mage", variant: "slim" } })`
   - Browse Local Closet & accounts:
     `invoke_tool({ name: "skin_project", args: { action: "list_closet" } })`
   - Re-edit a Local Closet skin:
     `invoke_tool({ name: "skin_project", args: { action: "import_closet", id: "edit-hoodie", closetSkinId: "<id>" } })`
   - Re-edit the current account's skin:
     `invoke_tool({ name: "skin_project", args: { action: "import_account", id: "my-skin-v2" } })`
   - Fetch & re-edit any online Minecraft player's skin by username (Mojang/Microsoft default, or `"littleskin"` / `"ely.by"` / configured Yggdrasil URL):
     `invoke_tool({ name: "skin_project", args: { action: "import_player", id: "remix-skin", playerName: "Notch", authority: "microsoft" } })`
   - Re-edit a local PNG file:
     `invoke_tool({ name: "skin_project", args: { action: "import_file", id: "imported", filePath: "skins/custom.png", variant: "classic" } })`
   - Inspect an existing face as an ASCII grid before editing:
     `invoke_tool({ name: "skin_project", args: { action: "inspect_part", id: "my-skin-v2", part: "head", partLayer: "base", face: "front" } })`

2. **Paint cleanly across non-destructive layers with `skin_edit`**:
   - Paint skin tone, hair base, and eyes on `layerId: "base"` with `partLayer: "base"`.
   - Paint outfit (shirt, sleeves, pants, shoes) on `layerId: "clothing"` (`partLayer: "base"` for tight fabric + `partLayer: "overlay"` for raised jacket lapels, rolled cuffs, boot tops).
   - Paint 3D hair bangs, hat, visor, scarf, gloves, or cape clasp on `layerId: "accessories"` using `partLayer: "overlay"`.
   - Use **`mirrorLimbs`** (`[{ "limb": "arm", "from": "right" }, { "limb": "leg", "from": "right" }]`) in the same `skin_edit` call so you only have to paint one arm and one leg when symmetric!
   - Example batch call on `"base"`:
     ```json
     {
       "id": "cyber-mage",
       "layerId": "base",
       "paintParts": [
         {
           "part": "head",
           "partLayer": "base",
           "faces": ["all"],
           "ops": [{ "op": "fill", "color": "#f2c6a0" }, { "op": "noise", "amount": 5, "monochrome": true }]
         },
         {
           "part": "head",
           "partLayer": "base",
           "faces": ["front"],
           "grid": {
             "palette": { ".": "transparent", "H": "#2b2042", "S": "#f2c6a0", "E": "#38bdf8", "W": "#ffffff", "M": "#d6947a" },
             "rows": [
               "HHHHHHHH",
               "HSSSSSSH",
               "SSSSSSSS",
               "SWESSEWS",
               "SWESSEWS",
               "SSSSSSSS",
               "SSSMMMSS",
               "SSSSSSSS"
             ]
           }
         },
         {
           "part": "right_arm",
           "partLayer": "base",
           "faces": ["all"],
           "ops": [{ "op": "gradient", "from": "#f2c6a0", "to": "#dfb089", "direction": "vertical" }]
         }
       ],
       "mirrorLimbs": [{ "limb": "arm", "from": "right" }]
     }
     ```
   - **Shading tips**: never use flat single-color fills everywhere — combine `gradient`, subtle `noise` (`amount: 4..8, monochrome: true`), and darker pixels under the chin, armpits, hem, and waist for crisp Minecraft pixel-art depth. Always cover all 6 faces (`top`, `bottom`, `front`, `back`, `left`, `right`) of every `"base"` body part so no transparent holes appear when walking.

3. **Visually inspect in 3D**:
   - Call `invoke_tool({ name: "skin_render", args: { id: "cyber-mage", mode: "sheet", size: 512 } })`.
   - Inspect all 4 angles (Front-Right ISO, Back-Left ISO, Front, Back) for face clarity, hair continuity across sides/back, 2nd-layer overlay depth, and Classic/Slim arm proportions.
   - Use `skin_layer` to tweak/toggle layers (`visible`, `opacity`, `add`, `duplicate`, `merge_down`) or `skin_project({ action: "undo" })` if needed.

4. **Save locally and/or upload to the user's Minecraft account**:
   - **Save to XMCL Local Closet** (lets the user browse, equip, and re-edit later):
     `invoke_tool({ name: "skin_save", args: { id: "cyber-mage", target: "closet", name: "Cyber Mage" } })`
   - **Upload directly to a Minecraft account** (requires a signed-in account that supports skin upload: Microsoft, Yggdrasil/LittleSkin, or Offline):
     First verify available accounts via `skin_project({ action: "list_closet" })` (check `accounts[].uploadable` and `invalidated`), then call:
     `invoke_tool({ name: "skin_save", args: { id: "cyber-mage", target: "closet_and_upload", name: "Cyber Mage", userId: "<accountId>" } })`
     (or `target: "upload"` if the user only wants to upload without adding to Local Closet).
   - **Export raw 64×64 PNG file**:
     `invoke_tool({ name: "skin_save", args: { id: "cyber-mage", target: "file", outputPath: "skins/cyber-mage.png" } })`
   - Remember: `skin_save` requires user confirmation before modifying Local Closet, writing disk files, or uploading to a user account.
