# The scene format, `ofm-scene/1`

What a game's **Export to Foundry** gives. The games that export it:

* OpenDelve, OpenDorf, Argentiera, OpenBastion
* Cartiglio
* OpenInn and its inns (Nagori, Rifugio)

Who reads it:

* **The scene generator** (`POST /scene/{game}` on vectors.fantasymaps.org,
  `/srv/ofm/vtt/services/scenegen/scenes.py`) draws the background and turns walls and lights into
  scene pixels.
* **This module** builds the scene from that.

Each game keeps the shared helpers in its own copy of `js/ofm-scene.js`.

## The description

Every length is in **grid units**: 1 is one grid space. x grows right, y grows down, and the origin
is the scene's top-left corner.

```text
{
  "format": "ofm-scene/1",
  "source": "opendelve",                 opendelve | opendorf | argentiera | cartiglio | openbastion | openinn
  "title": "The Sunken Halls",
  "ref": "seed-or-id",                   optional: what the game calls it
  "link": "https://ingmmo.com/…",        optional: where it came from
  "grid": {"type": "square" | "hex-even-r" | "gridless", "distance": 5, "units": "ft"},
  "size": [cols, rows],
  "ground": "rock",                      what fills the background outside the floors
  "floors": [{"role": "stone", "poly": [[x, y], …], "holes": [[[x, y], …]], "color": "#rrggbb"?}],
  "lines":  [{"role": "road", "pts": [[x, y], …], "width": 0.3}],
  "walls":  [{"c": [x1, y1, x2, y2], "kind": "wall" | "door" | "window" | "fence" | "water",
              "level": 0?, "bottom": 0?, "top": 2?}],
  "lights": [{"x": 3.5, "y": 2.5, "bright_m": 6, "dim_m": 12, "color": "#ff9b40", "kind": "torch",
              "level": 0?, "z": 1?}],
  "props":  [{"x": 3.5, "y": 2.5, "w": 1, "h": 1, "rot": 0, "kind": "chest"}],
  "notes":  [{"x": 3.5, "y": 2.5, "text": "Library"}],
  "background": "data:image/jpeg;base64,…",   optional: the game's top-down view of [0, 0, cols, rows]
  "3d": {…}                                   optional: see below
}
```

**Share codes.** A share code is `ofm1.` + base64url(raw DEFLATE(JSON)), or `ofm1j.` +
base64url(JSON) where the browser cannot compress. Codes never carry `background`; files may.

**Unknown keys** are ignored by older readers. The scene generator drops them, except the ones
below.

## Added in 2.2 (all optional; older scenes stay valid)

* **On a wall:**
  * `level`: an integer, the level the wall is on.
  * `bottom` and `top`: its height above that level's floor, in grid units.
* **On a light:**
  * `level`
  * `z`: its height above the level's floor, in grid units.
* **The `3d` block**, for 3D views of the scene (this module writes it for
  [3D Canvas](3d-canvas.md)):

```text
"3d": {
  "base": "https://ingmmo.com/opendelve/",     where models are: each src is relative to it
  "credits": {                                  who made the models, by a key the models name
    "kenney": {"licence": "CC0-1.0", "text": "3D models by Kenney (https://kenney.nl), CC0"}
  },
  "walls": {"wall": 2, "door": [0, 1.6], "window": [0.6, 1.6], "fence": 0.7},
                                                each kind's height: top, or [bottom, top], in grid
                                                units above its level's floor (a kind left out
                                                takes "wall"'s, else the level's ceiling, else 2)
  "levels": [{"id": 0, "name": "Ground floor", "floor": 0, "ceiling": 2, "roof": 2.4}],
                                                floor, ceiling and roof heights, in grid units
  "level": 0,                                   the level this scene shows (walls, lights and
                                                models without their own `level` are on it)
  "models": [{
    "src": "models/props/barrel.glb",           a .glb or .gltf under base (no "..", no other site)
    "x": 3.5, "y": 2.5,                         where the model's origin stands (grid units)
    "z": 0,                                     its height above its level's floor (grid units)
    "rot": 90,                                  degrees about the vertical, clockwise seen from
                                                above (as props' rot, and Foundry's tiles)
    "scale": 0.675,                             grid units per model unit, or [x, y, z]
    "size": [w, height, d]?,                    optional: its size in grid units, when it is known
                                                better than from the file
    "level": 0?,
    "credit": "kenney",                         a key of credits, or the credit text itself
    "licence": "CC0-1.0"?,                      when not given by its credit
    "name": "barrel"?
  }],
  "camera": {"x": 10, "y": 18, "z": 9, "target": [10, 6, 0]}
                                                a suggested view: where the eye is and what it
                                                looks at (x, y, height), in grid units
}
```

### Rules

* **Licences.** Only **CC0** and **CC BY** models may be listed, each with its licence, and a CC BY
  model with its credit line. Readers refuse every other model: share-alike, non-commercial,
  no-derivatives, unmarked, bought art.
* **Coordinates.** Models use the game's model files as they are. glTF is y-up; the model's x runs
  along the scene's x and its z along the scene's y. Its origin goes at `(x, y)`, on its floor.
* **Without a 3D viewer** the block changes nothing: the scene is made as before.

## Tests

* **This module:** the `test/` folder has a fake Foundry. `build.test.mjs` holds 2.1.0's output,
  call for call, and checks that the import is unchanged without 3D Canvas.
* **The scene generator:** `tests/test_scenes.py` checks that the block and the levels are kept in
  the description and in the code.
* **Each game:** `tests/foundry.test.mjs` checks its export.
