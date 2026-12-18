![](https://img.shields.io/badge/Foundry-v12--v13-informational)
![Latest Release Download Count](https://img.shields.io/github/downloads/openfantasymap/ofm-map-canvas/latest/module.zip)

# FantasyMaps Map Canvas

Make Foundry scenes from maps: any [FantasyMaps](https://www.fantasymaps.org) world (Toril,
Barovia, Doskvol, the Rock of Bral, Star Trek, Coriolis…), the real world today
(OpenStreetMap) or in the past (OpenHistoricalMap). Pick a world, find a place, frame the scene
at its real scale, and get the background, walls, doors, windows and lights.

## Where it is

* **Scenes directory → "From a FantasyMaps map"**, under Create Scene / Create Folder.
* **The Create Scene dialog** offers the same, and keeps the name (and folder) you typed.
* **The Tiles controls** have a shortcut (map icon).
* **A generated scene's configuration** (Basics tab) has a **Map** section: where the scene came
  from (world, place, bounds, scale, look), **Regenerate…** (same frame, other options) and
  **Open on the map**.

## The picker

1. **World**: the live catalogue (`static.fantasymaps.org/timelines.json`), grouped Fantasy,
   Sci-fi and Real world, with a filter. (Star systems are left out: their maps have no
   buildings.)
2. **Place**: search the world's places (the generator's `/search`), or Nominatim for
   OpenStreetMap / OpenHistoricalMap (one request per search, credited). With
   [Tabula for Foundry](https://github.com/openfantasymap/tabula-foundry), **Open the party's
   place** goes to the party's `location`.
3. **Frame**: the yellow rectangle is the scene. Drag its corners (it snaps to whole squares),
   drag its middle, or right-click the map. Presets: Encounter (30 × 20 squares of 5 ft),
   Building, Town (25 ft squares), Region (1 mile squares). The summary shows squares, pixels and
   metres/feet.
4. **What to build**: walls & windows, doors, lights, trees (as tiles).
5. **Background**: *Battle map* (textured, drawn by the generator), *Flat colours*, *As on the
   map* (the map's own style, drawn in your browser), and for the real world *Aerial photo* or
   *Street map*. A small preview shows it.
6. **Date** for worlds with a timeline (and OpenHistoricalMap).
7. **Name**, then **Create scene**. Progress is shown step by step; errors say what happened
   (generator down, licence key needed, frame too big…) with Try again.

Scenes get the grid size and units of the frame (e.g. 100 px squares of 5 ft), Foundry's
padding, the background uploaded to `Data/ofm-map-canvas/scenes/`, a thumbnail, and flags
recording the source (`flags.ofm-map-canvas`; `flags.ofm.{world,bbox}` too, for
`ofm-shared-world` and `ofm-items`). Regenerating replaces only the walls, lights and tiles this
module made; tokens and your own walls stay. Licence keys are never stored in scenes.

## Settings

| Setting | Scope | |
| --- | --- | --- |
| Licence key | this browser | Only some worlds need one; players never see it. (1.x kept it in a world setting: it is moved to the GM's browser and cleared.) |
| Scene generator URL | world | `https://vectors.fantasymaps.org` |
| MapTiler key | this browser | Optional, for MapTiler's street map in the picker; otherwise OpenFreeMap. No key is built in. |
| Units, Starting frame, Pixels per square, Scene padding, Folder for new scenes, Tree tile image | world | Defaults for new scenes |
| Use Tabula's party place | world | The "Open the party's place" button |

English and Italian.

## API

```js
const api = game.modules.get("ofm-map-canvas").api;
api.open({ name, world, place, bbox, spec });        // the picker
await api.sceneAt({ world: "toril", place: "Waterdeep", preset: "encounter", name: "Docks" });
await api.sceneAt({ world: "osm", lon: 11.3426, lat: 44.4938, renderMode: "photo" });
await api.regenerate(scene, { renderMode: "flat" });  // same frame, other options
api.readSceneRecord(scene.flags);                     // where a scene came from
Hooks.on("ofmMapCanvasSceneReady", (scene, record) => { /* … */ });
```

`ofm-shared-world` (and macros) can still call
`Hooks.call("ofmSharedWorldUpdateScene", [sceneId, name, world, w, h, bbox, zoom, key, mode])`
(the 1.x array) or `{ sceneId, world, bbox, renderMode, layers }`: the scene is remade without
the dialog.

## The generator

`https://vectors.fantasymaps.org` (`/srv/ofm/vtt/services/scenegen`): `/vectors/{world}` (walls,
doors, windows, fences, lights, trees in scene pixels), `/render/{world}.jpeg`, `/search/{world}`,
`/capabilities/{world}`.

## Development

`node --test test/pure.test.mjs` (Node 18+) tests the catalogue, the scale maths, the scene data
and the generator client. MapLibre GL JS 4.7.1 is vendored under `modules/vendor/`.

Loosely based on [mspellecacy/map-canvas](https://github.com/mspellecacy/map-canvas).
Support FantasyMaps on [Patreon](https://www.patreon.com/openfantasymap).
