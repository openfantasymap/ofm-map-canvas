# Changelog

## v2.2.0
- **Scenes from our games in 3D Canvas.** With theripper93's 3D Canvas (`levels-3d-preview`)
  installed and on, a game scene whose export carries a `3d` block gets the game's 3D models as
  model tiles (sized from each model's own bounds, turned and raised as in the game), wall heights
  (Wall Height's flags) by kind and level, light heights, the level's floor as elevation, and
  scene flags that open it in 3D on the game's picture with a suggested camera. A new setting,
  *Use 3D Canvas when available* (on by default), turns it off. Untested against the real module:
  see docs/3d-canvas.md for what is documented and what is guessed.
- The models are fetched from the game's site and uploaded into the data folder at import, packed
  into one GLB each (`ofm-scenes/<game>/<path>.glb`); files already there are reused. Only CC0
  and CC BY models are imported, each credited in a journal entry linked to the scene; any other
  model (unmarked, share-alike, non-commercial, bought) is refused, and the notes say how many.
- Without 3D Canvas, or with the setting off, the import is exactly 2.1's (a test in a fake
  Foundry compares every call with 2.1.0's).
- OpenInn's inns (and Nagori, Rifugio) as a sixth source. The format gains an optional `3d` block,
  and `level`/`bottom`/`top` on walls and `level`/`z` on lights (docs/ofm-scene.md); older scenes
  are read as before. Links and Regenerate keep the 3D data with scene generator 2.2.

## v2.1.0
- **From one of our games**: a second source beside the map, in the Scenes directory and the
  Create Scene dialog. Paste a scene code or a link, or drop a scene file, from OpenDelve,
  OpenDorf, Argentiera, Cartiglio or OpenBastion (each has *Export to Foundry* in its menu). It
  shows the game, the size and grid, a preview and the counts; you choose the grid's pixels, what
  a space stands for (the game's scale by default), walls, doors and lights, and the background:
  the game's own top-down picture (scene files carry it), a drawn plan or flat colours.
- OpenDorf's realms come on Foundry's hex grid (hexagonal rows, even), a hex a tile 100 m across;
  Argentiera's mine as its section seen from the side, 2 m a square.
- The scene remembers its code (or link), scale and look: **Regenerate…** in its configuration
  remakes the walls, doors and lights (keeping the game's picture) with other options.
- A new wall kind from the generator, the water's edge: it stops movement, not sight or light.
- API: `api.openGame(opts)`, `await api.sceneFromGame(codeOrLinkOrFile, opts)`; `api.regenerate`
  handles game scenes too. Needs the scene generator 2.1 (POST /scene/{game}).

## v2.0.0
- Part of Foundry's own flow: "From a FantasyMaps map" in the Scenes directory and in the Create
  Scene dialog (keeps the typed name and folder); a Map section in a generated scene's
  configuration with Regenerate and Open on the map; a shortcut in the Tiles controls.
- A new picker (ApplicationV2): the live world catalogue grouped Fantasy / Sci-fi / Real world,
  place search (world layers, Nominatim for OSM/OHM), a frame you drag and resize that snaps to
  squares and shows pixels and real size, presets, layer switches (walls, doors, lights, trees),
  render modes with a preview, a date for timed worlds and OpenHistoricalMap, step-by-step
  progress and clear errors. Optional: Tabula's party place.
- Scenes get their name, grid size and units from the real scale, padding, a thumbnail, and flags
  recording the source. Regenerating replaces only what the module made.
- The prefix "purge" that deleted scenes by name is gone.
- Licence key moved to a client setting (migrated from the old world setting). The MapTiler key
  that was in the code is gone: an optional client setting instead (OpenFreeMap without it).
- English and Italian. Foundry v12 and v13. Unit tests.
- Works with the revived generator at vectors.fantasymaps.org.

## v0.0.5
- Added experimental feature to store images instead of embedding them in the Scene document. This should help speedup the Scene update process.
- Added configuration to toggle image storage. 
- Forced the scale control to always show when rendering the map.
- DRY'd out some internal functions.  

## v0.0.4

- Updated README.md with new pictures. 
- Added button to toggle labels to take cleaner map captures.

## v0.0.3

- Updated modules.json to better support releases. 
- Added GitHub workflow to streamline the release process.
- fleshed out module file structure for future needs.
- Added a License file.
- Added CHANGELOG.md.

## v0.0.2

- Changed settings registration hook to 'init', this should fix bug #1.
- Changed over to esmodules.
- Added configuration option for Default Map Mode.
- Added configuration option for Default Map Style
- Added configuration option ofr Custom Map Styles.
- Added check when updating scene to generate the default Scene if it doesn't exist.
- Added several canned themes for the maps from: https://mapstyle.withgoogle.com/
- Added a (hacky?) method of temporarily dropping the Maps Controls to take unobstructed captures. Google copyrights and watermarks persist by design.
- Iterated a bit on the current Places Search implementation, not great but better. 

## v0.0.1

- Initial Release
