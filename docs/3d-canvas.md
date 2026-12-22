# 3D Canvas: what our import writes for it

[3D Canvas](https://wiki.theripper93.com/levels-3d-preview) (module id `levels-3d-preview`, by
theripper93) draws a Foundry scene in 3D. It shows walls as solid walls and the scene background
as the ground, and it can show glTF models on tiles and tokens. This page sums up what the module
reads, in our own words, as far as it matters for importing scenes from our games
(`scripts/canvas3d.mjs`). The [format](ofm-scene.md) describes the `3d` block the games send.

**Untested against the real module.** Everything here was checked only against fakes
(`test/build.test.mjs`, `test/canvas3d.test.mjs`).

## Where this comes from

We read the wiki through archived copies, because wiki.theripper93.com refused automated
requests. The wiki names options by their labels in the configuration sheets, almost never by
their flag keys. The keys below come from the module's public source code,
[github.com/theripper93/levels-3d-preview](https://github.com/theripper93/levels-3d-preview).
We read branch `v13` (version 8.0.x, for Foundry v13) and `master` (10.x, for Foundry v14 only).
The source has no licence file, so nothing of it is copied here.

Each statement is marked:

* **wiki**: the wiki says so.
* **source**: we read it in the code.
* **guess**: our inference, untried.

The pages we used (archived, January to September 2026):

* [main page](https://web.archive.org/web/20260120085810/https://wiki.theripper93.com/levels-3d-preview)
* [tiles](https://web.archive.org/web/20260120081729/https://wiki.theripper93.com/levels-3d-preview/info/entities/tiles)
* [walls](https://web.archive.org/web/20260120085721/https://wiki.theripper93.com/levels-3d-preview/info/entities/walls)
* [lights](https://web.archive.org/web/20260905150725/https://wiki.theripper93.com/levels-3d-preview/info/entities/lights)
* [fog of war](https://web.archive.org/web/20260817112848/https://wiki.theripper93.com/levels-3d-preview/info/fow)
* [Mapmaking Pack](https://web.archive.org/web/20260718181451/https://wiki.theripper93.com/levels-3d-preview/canvas3dcompendium)
* [FAQ](https://web.archive.org/web/20260817110804/https://wiki.theripper93.com/faq)

## Versions

This module supports Foundry v12 and v13, so we write for 3D Canvas 8.x, the line for those
versions.

3D Canvas 10.x needs Foundry v14 and works differently in two places (source):

* **Wall heights.** It takes them from Foundry v14's own scene levels, not from per-wall flags.
* **Levels.** It puts new documents on the current scene level.

Once Foundry v14 is supported, the wall heights and levels need another look.

## Units

* **One 3D unit is 1000 canvas pixels** (source).
* **Positions.** A point at canvas pixel (x, y) and elevation e sits at:
  * 3D x = x / 1000
  * 3D z = y / 1000
  * height = e × grid size / grid distance / 1000
* **Elevations and wall heights** are in the scene's distance units (ft, m), as with Levels
  (source; the particle page on the wiki says the same).
* **A tile's width, height, depth and offset** are in canvas pixels (source).

We turn grid units from a game into both:

* pixels = grid units × grid size
* elevation = grid units × grid distance

So a GM who changes what a square stands for keeps the scene's proportions.

## Tiles with models

A model tile is an ordinary Tile document with flags under `levels-3d-preview` (source):

* **`model3d`**: the path of a `.glb` or `.gltf` file. The wiki says FBX still works but is on its
  way out.
* **`fillType: "stretch"`** (the default): the model's bounding box is stretched to fit the tile:
  * box x = the tile's `width`
  * box z = the tile's `height`
  * box height = the **`depth`** flag (pixels)

  We write each tile's width, height and depth from the model's own bounding box times its scale,
  so the stretch keeps the model's proportions. The bounding box is read from the glTF's accessor
  bounds through its node tree, as three.js finds it. If `depth` is missing, 3D Canvas works one
  out on its own and writes it back; for most models it guesses wrong, so we always set it.
* **`autoCenter`** centres the bounding box on the tile, and **`autoGround`** stands it on the
  tile's elevation. We set both to `false`, so the model's origin sits at the tile's centre and
  elevation, as in the games (source: without them the origin is the anchor).
* **Rotation** is the core Tile `rotation`, in degrees, clockwise seen from above (source: the
  model turns by minus that angle about the vertical). There is no scale or rotation flag on
  tiles. `tiltX` and `tiltZ` tip a model, in degrees; we leave them unset.
* **Elevation** is the core Tile `elevation`, in scene units. With the Levels module on, we also
  set `flags.levels.rangeTop` from the level's roof (guess: as Levels expects of a tile).
* **The tile's 2D image.** A tile needs one so Levels can manage it, and the wiki advises against
  leaving it blank. We use 3D Canvas's own transparent placeholder,
  `modules/levels-3d-preview/assets/blank.webp` (source).
* **Other keys we write:**
  * `castShadow: true`
  * `collision: true` (blocks movement in 3D)
  * `sight: true` (blocks sight once "3D sight" is on)
  * `enableAnim: false` (our models stand still; characters would otherwise play their first
    clip)
* **Keys we leave alone:**
  * `color`, `imageTexture`, `dynaMesh`
  * the material keys (`roughness`, `metalness`…)
  * the door keys (`doorType`, `doorState`…)
  * the repeat and scatter keys

**Where models come from.** Paths are data-folder paths, so models must be in the Foundry data
folder. We fetch each one from the game's site (GitHub Pages, which serves files to any origin)
and pack it into **one self-contained GLB**, with its `.bin` and textures inside. We upload it
with Foundry's FilePicker to `ofm-scenes/<game>/<its path on the site>.glb`, and use a file
already there as it is.

* **Why pack (guess):** Foundry lets the FilePicker upload `.glb` and `.gltf`, but not `.bin`, so a
  glTF split into files would not survive the upload.

## Walls

* **Heights (source, 8.x).** Taken from the Wall Height module's flags,
  `flags["wall-height"].bottom` and `.top`, in scene units. Without them a wall runs from 0 to
  twice the grid distance.
* **What we write.** Those flags on every wall we make: from the scene's `3d.walls` heights by
  kind, a wall's own `bottom` and `top`, and its level's floor.
* **Without the Wall Height module** the flags just sit there.
  * Guess: 3D Canvas reads them anyway, since it reads the flag object directly.
* **3D Canvas's own wall flags (source).** `wallTexture`, `wallSidesTexture`, `wallTint`,
  `wallOpacity`, `wallDepth` (thickness in pixels, 30 by default), `joinWall`, `stretchTex`,
  `alwaysVisible`. We set none: walls get the module's default look.
* **Drawing walls (wiki).** Walls are shown in 3D, not drawn there; tiles are the way to block
  things in 3D.

## Lights

* **Core lights (wiki).** 3D Canvas uses core AmbientLight documents, and only some animations
  carry over.
* **Height (source).** A light's height is the core `elevation`, in scene units.
* **What we write.** Each light's height: its own `z` above its level's floor, else 1.5 m.
* **Shadows (wiki).** A light can cast shadows (`castShadow`), but the wiki warns to keep that to
  two or three lights a scene, so we leave it off.

## The scene

Scene flags under `levels-3d-preview` (source):

* **`auto3d: true`** opens the scene in 3D when it loads (for the GM; for players only with
  `enablePlayers`, which we leave to the GM).
* **`renderBackground: true`** draws the scene's background as the ground. Our backgrounds are the
  game's picture or a drawn plan, so the floor is the map.
* **`initialPosition: {position, target, firstPersonMode}`** is where the camera starts, in 3D
  units. Shift+R goes back there (wiki). We write it from the scene's `3d.camera`, or else look
  at the middle of the scene from the south, above it.
* **Keys we leave alone:**
  * `object3dSight` (3D geometry blocks sight; the wiki says it turns 2D vision off)
  * `enableFogOfWar`, `exr`, `skybox`
  * `dynamicSky`, `sunPosition`, fog, bloom and post-processing
  * the table and map edge

## Levels and floors

* **3D Canvas 8.x and the Levels module (wiki, tiles page).** 3D Canvas follows Levels: tiles sit
  at their elevation, and with "Mirror Levels Tile Visibility" what is above the viewer's level
  is hidden.
* **What we do.** One scene from our games shows one level (an inn's floor, a bastion's storey).
  Its floor height comes from `3d.levels`, and every model, wall and light on it is raised to
  that floor. A scene whose walls name several levels gets each wall's height from its own level.

## Credits and licences

* **Only CC0 and CC BY models are imported.** A CC BY model must say whose it is. Anything
  share-alike, non-commercial, no-derivatives, unmarked, or not on the game's site is left out,
  and the scene notes say how many were.
* **The credits** (who, which licence, how many models) go into a journal entry linked to the
  scene, named "<scene>: 3D model credits".
* **The module itself** is free (the wiki shows a "Free" badge). A paid add-on, `canvas3d-premium`,
  unlocks building tools we do not use.
* **The free Mapmaking Pack** is CC0 for its models. Some of its materials and skyboxes may only
  be used inside 3D Canvas (wiki), and we use none of them.

## No importer, no API we need

* **No importer.** The wiki and the source show no importer for other formats (Dungeondraft,
  Dungeon Alchemist, UVTT).
* **The script object.** `game.Levels3DPreview`, also `game.canvas3D`, has `toggle`, `reload` and
  `resetCamera`, but no documented way to set the camera. The `initialPosition` flag does that.
* **Why we need neither.** We only write documents and flags, which also works when 3D Canvas is
  installed but closed.
