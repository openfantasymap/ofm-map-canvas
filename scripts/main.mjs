// FantasyMaps Map Canvas 2: scenes from FantasyMaps worlds and real-world maps, as part of
// Foundry's own "Create Scene" flow.

import { buildScene } from "./builder.mjs";
import { REAL_WORLDS } from "./catalogue.mjs";
import { GeneratorError, NOMINATIM, OHM_NOMINATIM, geocode, parseWorldSearch } from "./generator.mjs";
import { MapPicker, generatorClient, loadCatalogue, openPicker } from "./picker.mjs";
import { GamePicker, openGamePicker } from "./game-picker.mjs";
import { buildGameScene } from "./game-builder.mjs";
import { gameName, readGameRecord, regenerateInput, resolveInput } from "./games.mjs";
import * as scale from "./scale.mjs";
import { MODULE_ID, readSceneRecord } from "./scene-data.mjs";
import { migrateLegacy, registerSettings, setting } from "./settings.mjs";

const L = (k, d) => (d ? game.i18n.format(`OFMMC.${k}`, d) : game.i18n.localize(`OFMMC.${k}`));
const esc = (s) => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const asElement = (html) => (html instanceof HTMLElement ? html : html?.[0] ?? null);

let picker = null;

/** Open the picker (one "new scene" picker at a time; regenerating opens its own). */
export function open(opts = {}) {
  if (!game.user.isGM) return ui.notifications.warn(L("Note.gmOnly"));
  if (!opts.scene && picker?.rendered) {
    picker.bringToFront?.() ?? picker.bringToTop?.();
    return picker;
  }
  const app = openPicker(opts);
  if (!opts.scene) picker = app;
  return app;
}

/** Open "From one of our games" (or, with `scene`, remake a scene made from a game). */
export function openGame(opts = {}) {
  if (!game.user.isGM) return ui.notifications.warn(L("Note.gmOnly"));
  return openGamePicker(opts);
}

/**
 * Make a scene from one of our games without the dialog.
 * @param {string|object} input  a share code, a link, a scene file's text or its parsed JSON
 * @param {object} o  game (else the scene's own), gridPx, layers, mode (auto|game|draw|flat), scale, name, folder
 */
export async function sceneFromGame(input, o = {}) {
  const p = await resolveInput(input);
  const gameId = o.game ?? p.scene?.source;
  if (!gameId) throw new GeneratorError("bad_request", L("Game.Which"));
  const progress = ui.notifications.info(L("Headless.working", { name: o.name ?? p.scene?.title ?? gameName(gameId) }));
  try {
    const out = await buildGameScene({
      input: p, game: gameId, gridPx: o.gridPx ?? setting("GRID_PX") ?? 100,
      layers: { walls: true, doors: true, lights: true, ...(o.layers ?? {}) }, mode: o.mode ?? "auto", scale: o.scale ?? null,
      name: o.name ?? null, scene: o.scene ?? null, folder: o.folder ?? null, client: generatorClient(), padding: setting("PADDING") ?? 0.1
    }, { onNote: (n) => ui.notifications.warn(n) });
    ui.notifications.info(L("Done.notification", { name: out.scene.name }));
    return out.scene;
  } finally {
    try { progress?.remove?.(); } catch (_) { /* v12 returns an id */ }
  }
}

/* ---------------------------------------------------------------- headless API */

async function worldEntry(slug) {
  const { worlds } = await loadCatalogue();
  return worlds.find((w) => w.slug === slug) ?? REAL_WORLDS.find((w) => w.slug === slug)
    ?? { slug, name: slug, base: { lat: 0, lng: 0, zoom: 12 } };
}

function defaultSpec(preset) {
  return scale.presetSpec(preset ?? setting("PRESET") ?? "encounter", setting("UNITS") || "ft");
}

async function runHeadless(p) {
  const progress = ui.notifications.info(L("Headless.working", { name: p.name ?? p.scene?.name ?? p.world.name }));
  try {
    const params = { client: generatorClient(), padding: setting("PADDING") ?? 0.1, ...p };
    params.layers = p.layers ?? { walls: true, doors: true, lights: true, tiles: false };
    params.renderMode = p.renderMode ?? (p.world.slug === "osm" ? "photo" : p.world.slug === "ohm" ? "map" : "draw");
    params.gridPx = p.gridPx ?? setting("GRID_PX") ?? 100;
    const out = await buildScene(params, { onNote: (n) => ui.notifications.warn(n) });
    ui.notifications.info(L("Done.notification", { name: out.scene.name }));
    return out.scene;
  } catch (err) {
    const key = `OFMMC.Error.${err?.code}`;
    ui.notifications.error(game.i18n.has(key) ? game.i18n.format(key, { url: setting("GENERATOR_URL"), detail: err.detail ?? err.message }) : String(err?.message ?? err));
    throw err;
  } finally {
    try { progress?.remove?.(); } catch (_) { /* v12 returns an id */ }
  }
}

/**
 * Make a scene without the dialog.
 * @param {object} o  world (slug), lon+lat or place, preset or spec, name, renderMode, layers, atDate
 */
export async function sceneAt(o = {}) {
  const world = await worldEntry(o.world ?? "toril");
  let lon = Number(o.lon), lat = Number(o.lat), place = o.place ?? null;
  if (!(Number.isFinite(lon) && Number.isFinite(lat))) {
    if (!place) throw new GeneratorError("bad_request", "sceneAt needs lon/lat or a place");
    const results = world.slug === "osm" || world.slug === "ohm"
      ? await geocode(place, { endpoint: world.slug === "osm" ? NOMINATIM : OHM_NOMINATIM, language: game.i18n.lang })
      : parseWorldSearch(await generatorClient().search(world.slug, place));
    if (!results.length) throw new GeneratorError("not_found", L("Picker.NoResults"));
    ({ lon, lat } = results[0]);
    place = results[0].name;
  }
  const spec = o.spec ?? defaultSpec(o.preset);
  const bbox = scale.bboxAround({ lng: lon, lat }, spec);
  return runHeadless({
    world, bbox, spec, place, name: o.name ?? (place ? `${place} (${world.name})` : world.name),
    renderMode: o.renderMode, layers: o.layers ? { walls: true, doors: true, lights: true, tiles: false, ...o.layers } : undefined,
    atDate: o.atDate ?? null, folder: o.folder ?? null
  });
}

/** Remake a generated scene with the same frame; `overrides` changes the look, layers or date. */
export async function regenerate(scene, overrides = {}) {
  const grec = readGameRecord(scene?.flags);
  if (grec) {
    return sceneFromGame(regenerateInput(grec)?.code ?? regenerateInput(grec)?.url, {
      game: grec.game, gridPx: overrides.gridPx ?? grec.gridPx, layers: { ...grec.layers, ...(overrides.layers ?? {}) },
      mode: overrides.renderMode ?? grec.mode, scale: overrides.scale ?? grec.scale, scene
    });
  }
  const rec = readSceneRecord(scene?.flags);
  if (!rec) throw new GeneratorError("bad_request", L("SceneConfig.notGenerated"));
  const world = await worldEntry(overrides.world ?? rec.world);
  const bbox = overrides.bbox ?? rec.bbox;
  let spec = rec.cols ? { preset: rec.preset, cols: rec.cols, rows: rec.rows, distance: rec.distance, units: rec.units } : null;
  if (!spec) {
    // a 1.x scene: keep its pixel size with 100-px squares, in metres
    const gridPx = setting("GRID_PX") ?? 100;
    const m = scale.bboxMetres(bbox);
    const cols = Math.max(1, Math.round((overrides.width ?? rec.width ?? scene.width) / gridPx));
    const rows = Math.max(1, Math.round((overrides.height ?? rec.height ?? scene.height) / gridPx));
    spec = { preset: "custom", cols, rows, distance: Math.round((m.width / cols) * 100) / 100, units: "m" };
  }
  return runHeadless({
    world, bbox, spec, scene, place: rec.place ?? null, zoom: overrides.zoom ?? rec.zoom,
    renderMode: overrides.renderMode ?? (rec.renderMode === "default" ? "draw" : rec.renderMode),
    layers: { walls: true, doors: true, lights: true, tiles: false, ...(rec.layers ?? {}), ...(overrides.layers ?? {}) },
    atDate: overrides.atDate ?? rec.atDate ?? null, gridPx: rec.gridPx
  });
}

/* ---------------------------------------------------------------- hooks */

Hooks.once("init", () => {
  registerSettings();
  const mod = game.modules.get(MODULE_ID);
  mod.api = {
    open, sceneAt, regenerate, MapPicker, openGame, sceneFromGame, GamePicker,
    catalogue: () => loadCatalogue().then((c) => c.worlds),
    client: () => generatorClient(),
    readSceneRecord,
    scale
  };
});

Hooks.once("ready", () => {
  migrateLegacy().catch((err) => console.warn(`${MODULE_ID} | migrate`, err));
});

// Scenes directory: a "From a FantasyMaps map" button under Create Scene / Create Folder.
Hooks.on("renderSceneDirectory", (app, html) => {
  if (!game.user.isGM) return;
  const root = asElement(html);
  const actions = root?.querySelector(".header-actions");
  if (!actions || actions.querySelector(".ofmmc-directory-button")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ofmmc-directory-button";
  btn.dataset.tooltip = L("Directory.tooltip");
  btn.innerHTML = `<i class="fas fa-map-location-dot"></i> ${esc(L("Directory.button"))}`;
  btn.addEventListener("click", (ev) => { ev.preventDefault(); open({}); });
  const gbtn = document.createElement("button");
  gbtn.type = "button";
  gbtn.className = "ofmmc-directory-button ofmmc-directory-game";
  gbtn.dataset.tooltip = L("Game.DirectoryTooltip");
  gbtn.innerHTML = `<i class="fas fa-dice-d20"></i> ${esc(L("Game.Directory"))}`;
  gbtn.addEventListener("click", (ev) => { ev.preventDefault(); openGame({}); });
  actions.append(btn, gbtn);
});

// The Create Scene dialog: offer the map, keeping the name (and folder) the GM typed.
function sceneCreateTitle() {
  const type = game.i18n.localize(Scene.metadata?.label ?? "DOCUMENT.Scene");
  return game.i18n.format("DOCUMENT.Create", { type });
}

function injectCreateChoice(app, html) {
  if (!game.user.isGM) return;
  const title = app.data?.title ?? app.options?.window?.title ?? app.title;
  if (title !== sceneCreateTitle()) return;
  const root = asElement(html);
  const form = root?.querySelector("form");
  const nameInput = form?.querySelector("input[name=name]");
  if (!form || !nameInput || root.querySelector(".ofmmc-create-choice")) return;
  const box = document.createElement("div");
  box.className = "ofmmc-create-choice";
  box.innerHTML = `<p>${esc(L("CreateDialog.hint"))}</p>
    <button type="button" class="ofmmc-create-map"><i class="fas fa-map-location-dot"></i> ${esc(L("Directory.button"))}</button>
    <button type="button" class="ofmmc-create-game"><i class="fas fa-dice-d20"></i> ${esc(L("Game.Directory"))}</button>`;
  const go = (fn) => (ev) => {
    ev.preventDefault();
    const name = nameInput.value?.trim() || null;
    const folder = form.querySelector("[name=folder]")?.value || null;
    app.close();
    fn({ name, folder });
  };
  box.querySelector(".ofmmc-create-map").addEventListener("click", go(open));
  box.querySelector(".ofmmc-create-game").addEventListener("click", go(openGame));
  form.append(box);
  if (typeof app.setPosition === "function") {
    try { app.setPosition({ height: "auto" }); } catch (_) { /* fine */ }
  }
}
Hooks.on("renderDialog", injectCreateChoice);
Hooks.on("renderDialogV2", injectCreateChoice);

// Scene configuration: where the scene came from, Regenerate, Open on the map.
Hooks.on("renderSceneConfig", (app, html) => {
  const scene = app.document ?? app.object;
  const grec = readGameRecord(scene?.flags);
  if (grec && game.user.isGM) return gameSceneConfig(app, html, scene, grec);
  const rec = readSceneRecord(scene?.flags);
  if (!rec || !game.user.isGM) return;
  const root = asElement(html);
  const tab = root?.querySelector('.tab[data-tab="basic"], .tab[data-tab="basics"]');
  if (!tab || tab.querySelector(".ofmmc-scene-map")) return;
  const fs = document.createElement("fieldset");
  fs.className = "ofmmc-scene-map";
  const b = rec.bbox.map((v) => Number(v).toFixed(5)).join(", ");
  const scaleText = rec.cols
    ? L("SceneConfig.scaleText", {
      cols: rec.cols, rows: rec.rows, distance: rec.distance, units: rec.units, px: rec.gridPx,
      w: scale.formatMetres(rec.cols * rec.distance * scale.unitMetres(rec.units)),
      h: scale.formatMetres(rec.rows * rec.distance * scale.unitMetres(rec.units))
    })
    : L("SceneConfig.legacyScale");
  const layers = Object.entries(rec.layers ?? {}).filter(([, v]) => v).map(([k]) => L(`Layer.${k}`)).join(", ") || "—";
  const mode = rec.renderMode && game.i18n.has(`OFMMC.Mode.${rec.renderMode}`) ? L(`Mode.${rec.renderMode}`) : (rec.renderMode ?? "—");
  fs.innerHTML = `<legend><i class="fas fa-map-location-dot"></i> ${esc(L("SceneConfig.legend"))}</legend>
    <dl>
      <dt>${esc(L("SceneConfig.world"))}</dt><dd>${esc(rec.worldName ?? rec.world)} <span class="ofmmc-muted">(${esc(rec.world)})</span></dd>
      ${rec.place ? `<dt>${esc(L("SceneConfig.place"))}</dt><dd>${esc(rec.place)}</dd>` : ""}
      <dt>${esc(L("SceneConfig.bounds"))}</dt><dd><code>${esc(b)}</code></dd>
      <dt>${esc(L("SceneConfig.scale"))}</dt><dd>${esc(scaleText)}</dd>
      <dt>${esc(L("SceneConfig.look"))}</dt><dd>${esc(mode)} · ${esc(layers)}</dd>
      ${rec.atDate != null ? `<dt>${esc(L("Picker.Date"))}</dt><dd>${esc(rec.atDate)}</dd>` : ""}
      ${rec.generatedAt ? `<dt>${esc(L("SceneConfig.made"))}</dt><dd>${esc(new Date(rec.generatedAt).toLocaleString(game.i18n.lang))}</dd>` : ""}
    </dl>
    <p class="ofmmc-hint">${esc(L("SceneConfig.hint"))}</p>
    <div class="ofmmc-buttons">
      <button type="button" data-ofmmc="regenerate"><i class="fas fa-rotate"></i> ${esc(L("SceneConfig.regenerate"))}</button>
      <button type="button" data-ofmmc="open"><i class="fas fa-map"></i> ${esc(L("SceneConfig.open"))}</button>
    </div>`;
  fs.querySelector('[data-ofmmc="regenerate"]').addEventListener("click", (ev) => {
    ev.preventDefault();
    app.close(); // its form holds the old size and background: saving it later would undo the regeneration
    open({ scene });
  });
  fs.querySelector('[data-ofmmc="open"]').addEventListener("click", (ev) => {
    ev.preventDefault();
    const spec = rec.cols ? { preset: rec.preset ?? "custom", cols: rec.cols, rows: rec.rows, distance: rec.distance, units: rec.units } : undefined;
    open({ world: rec.world, bbox: rec.bbox, center: scale.bboxCenter(rec.bbox), spec, place: rec.place ?? "", atDate: rec.atDate });
  });
  tab.append(fs);
  try { app.setPosition?.({ height: "auto" }); } catch (_) { /* fine */ }
});

function gameSceneConfig(app, html, scene, rec) {
  const root = asElement(html);
  const tab = root?.querySelector('.tab[data-tab="basic"], .tab[data-tab="basics"]');
  if (!tab || tab.querySelector(".ofmmc-scene-map")) return;
  const fs = document.createElement("fieldset");
  fs.className = "ofmmc-scene-map";
  const layers = Object.entries(rec.layers ?? {}).filter(([, v]) => v).map(([k]) => L(`Layer.${k}`)).join(", ") || "—";
  const mode = game.i18n.has(`OFMMC.Game.Mode.${rec.mode}`) ? L(`Game.Mode.${rec.mode}`) : rec.mode;
  const grid = scene.grid ?? {};
  fs.innerHTML = `<legend><i class="fas fa-dice-d20"></i> ${esc(L("Game.ConfigLegend"))}</legend>
    <dl>
      <dt>${esc(L("Game.ConfigGame"))}</dt><dd>${esc(gameName(rec.game))}${rec.title ? ` · ${esc(rec.title)}` : ""}</dd>
      <dt>${esc(L("SceneConfig.scale"))}</dt><dd>${esc(L("Game.ConfigScale", { distance: grid.distance ?? "?", units: grid.units ?? "", px: rec.gridPx, w: rec.width, h: rec.height }))}</dd>
      <dt>${esc(L("SceneConfig.look"))}</dt><dd>${esc(mode)} · ${esc(layers)}</dd>
      ${rec.url ? `<dt>${esc(L("Game.ConfigLink"))}</dt><dd><code>${esc(rec.url)}</code></dd>` : ""}
      ${rec.generatedAt ? `<dt>${esc(L("SceneConfig.made"))}</dt><dd>${esc(new Date(rec.generatedAt).toLocaleString(game.i18n.lang))}</dd>` : ""}
    </dl>
    <p class="ofmmc-hint">${esc(L("Game.ConfigHint"))}</p>
    <div class="ofmmc-buttons">
      <button type="button" data-ofmmc="regenerate"><i class="fas fa-rotate"></i> ${esc(L("SceneConfig.regenerate"))}</button>
    </div>`;
  fs.querySelector('[data-ofmmc="regenerate"]').addEventListener("click", (ev) => {
    ev.preventDefault();
    app.close();
    openGame({ scene });
  });
  tab.append(fs);
  try { app.setPosition?.({ height: "auto" }); } catch (_) { /* fine */ }
}

// Scene controls: a shortcut in the Tiles tools.
Hooks.on("getSceneControlButtons", (controls) => {
  if (!game.user?.isGM) return;
  const tool = {
    name: "ofmMapCanvas",
    title: "OFMMC.Controls.open",
    icon: "fas fa-map-location-dot",
    button: true,
    visible: true
  };
  if (Array.isArray(controls)) {
    const tiles = controls.find((c) => c.name === "tiles") ?? controls.find((c) => c.name === "token");
    tiles?.tools.push({ ...tool, onClick: () => open({}) });
  } else {
    const tiles = controls.tiles ?? controls.tokens;
    if (tiles?.tools) tiles.tools[tool.name] = { ...tool, order: Object.keys(tiles.tools).length + 1, onChange: () => open({}) };
  }
});

// ofm-shared-world asks for a scene to be (re)made: [sceneId, name, world, w, h, bbox, zoom, key, mode]
// (1.x) or { sceneId, world, bbox, renderMode, layers }.
Hooks.on("ofmSharedWorldUpdateScene", async (args) => {
  if (!game.user.isGM) return;
  const a = Array.isArray(args) ? { sceneId: args[0], world: args[2], width: args[3], height: args[4], bbox: args[5], zoom: args[6], renderMode: args[8] } : args ?? {};
  const scene = game.scenes.get(a.sceneId);
  if (!scene) return ui.notifications.warn(L("Note.sceneMissing"));
  if (!readSceneRecord(scene.flags) && a.world && a.bbox) {
    await scene.setFlag("ofm", "world", a.world);
    await scene.setFlag("ofm", "bbox", a.bbox);
  }
  try {
    await regenerate(scene, {
      world: a.world, bbox: a.bbox, width: a.width, height: a.height, zoom: a.zoom,
      renderMode: a.renderMode && a.renderMode !== "default" ? a.renderMode : undefined, layers: a.layers
    });
  } catch (_) { /* already shown */ }
});
