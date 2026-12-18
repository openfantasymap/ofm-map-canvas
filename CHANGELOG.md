# Changelog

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
