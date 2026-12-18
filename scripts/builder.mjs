// Makes (or remakes) a Foundry scene from a frame: asks the generator, draws the background,
// uploads it and writes the scene with its walls, lights and tiles.

import { GeneratorError, layersParam } from "./generator.mjs";
import { renderStyleImage, styleFor, timedTransform } from "./map-styles.mjs";
import { bboxCenter, sceneMetresPerPixel, scenePixels } from "./scale.mjs";
import {
  MODULE_ID, chunks, fileSlug, lightDocs, readSceneRecord, sceneBaseData, sceneFlags, treeTileDocs, wallDocs
} from "./scene-data.mjs";
import { setting } from "./settings.mjs";

export const STEPS = ["vectors", "background", "upload", "scene"];

function FP() {
  // v13: namespaced; v12: a global class, which is not a property of window
  // eslint-disable-next-line no-undef
  return foundry.applications?.apps?.FilePicker?.implementation ?? (typeof FilePicker !== "undefined" ? FilePicker : undefined);
}

async function ensureDir(path) {
  try {
    await FP().createDirectory("data", path, {});
  } catch (_) { /* exists already, or the storage does not need it */ }
}

export async function uploadBackground(blob, name, ext) {
  const dir = `${MODULE_ID}/scenes`;
  await ensureDir(MODULE_ID);
  await ensureDir(dir);
  const filename = `${fileSlug(name)}-${Date.now().toString(36)}.${ext}`;
  const type = ext === "webp" ? "image/webp" : ext === "png" ? "image/png" : "image/jpeg";
  const file = new File([blob], filename, { type });
  const res = await FP().upload("data", dir, file, {}, { notify: false });
  if (res === false || res?.status === "error") {
    throw new GeneratorError("upload", game.i18n.localize("OFMMC.Error.upload"), { detail: res?.message ?? "" });
  }
  return res?.path ?? `${dir}/${filename}`;
}

async function folderFor(name) {
  if (!name) return null;
  const existing = game.folders.find((f) => f.type === "Scene" && f.name === name && !f.folder);
  if (existing) return existing.id;
  const f = await Folder.implementation.create({ name, type: "Scene", color: "#2a5d84" });
  return f?.id ?? null;
}

function canvasRedrawn(ms = 60000) {
  return new Promise((resolve) => {
    const id = Hooks.once("canvasReady", () => { clearTimeout(timer); resolve(); });
    const timer = setTimeout(() => { Hooks.off("canvasReady", id); resolve(); }, ms);
  });
}

/** The tree image for tiles: the setting, else Baileywiki's if that module is on, else Foundry's. */
export function treeImage() {
  const set = setting("TREE_IMAGE");
  if (set) return set;
  if (game.modules.get("baileywiki-maps")?.active) return "modules/baileywiki-maps/maps/wilderness/swamp/cypresstop01.webp";
  return "icons/environment/wilderness/tree-spruce-green.webp";
}

/**
 * @param {object} p   world {slug,name}, bbox, zoom, spec, gridPx, padding, layers, renderMode,
 *                     atDate, place, name, scene (to regenerate), folder (id), client, maplibregl
 * @param {object} cb  onStep(step), onNote(text), signal
 */
export async function buildScene(p, { onStep = () => {}, onNote = () => {}, signal } = {}) {
  const px = scenePixels(p.spec, p.gridPx);
  if (!px.ok) {
    throw new GeneratorError("too_big", game.i18n.localize("OFMMC.Error.too_big"));
  }
  if (px.shrunk) onNote(game.i18n.format("OFMMC.Note.gridShrunk", { px: px.gridPx }));
  const notes = [];
  const slug = p.world.slug;
  const wantVectors = p.layers.walls || p.layers.doors || p.layers.lights || p.layers.tiles;

  // 1. walls, doors, lights, trees
  onStep("vectors");
  let vectors = { walls: [], lights: [], trees: [], meta: {} };
  try {
    vectors = await p.client.vectors({
      world: slug, bbox: p.bbox, width: px.width, height: px.height, zoom: p.zoom,
      layers: wantVectors ? layersParam(p.layers) : "edges", atDate: p.atDate
    }, { signal });
  } catch (err) {
    // Overpass busy or a world's database down: the background alone is still a scene.
    if (err instanceof GeneratorError && err.code === "upstream") {
      notes.push(game.i18n.format("OFMMC.Note.noVectors", { detail: err.detail || err.message }));
      onNote(notes.at(-1));
    } else throw err;
  }
  for (const n of vectors.meta?.notes ?? []) {
    const key = String(n).split(":")[0];
    const text = game.i18n.has(`OFMMC.ServerNote.${key}`) ? game.i18n.localize(`OFMMC.ServerNote.${key}`) : n;
    notes.push(text);
    onNote(text);
  }

  // 2. the background
  onStep("background");
  let blob, ext;
  if (p.renderMode === "map") {
    const style = styleFor(slug, { maptilerKey: setting("MAPTILER_KEY") });
    const out = await renderStyleImage({
      maplibregl: p.maplibregl ?? globalThis.maplibregl, style, bbox: p.bbox,
      width: px.width, height: px.height,
      transformRequest: slug !== "osm" && slug !== "ohm" && p.atDate != null ? timedTransform(p.atDate) : undefined,
      atDateOhm: slug === "ohm" ? p.atDate : null
    });
    blob = out.blob; ext = out.ext;
  } else {
    const out = await p.client.render({
      world: slug, bbox: p.bbox, width: px.width, height: px.height, zoom: p.zoom,
      mode: p.renderMode, atDate: p.atDate
    }, { signal });
    blob = out.blob; ext = "jpg";
  }

  // 3. upload
  onStep("upload");
  const name = p.scene?.name ?? (p.name || p.place || p.world.name);
  const bg = await uploadBackground(blob, name, ext);

  // 4. the scene
  onStep("scene");
  const counts = { walls: 0, doors: 0, lights: 0, tiles: 0 };
  const flags = sceneFlags({
    world: slug, worldName: p.world.name, place: p.place ?? null, bbox: p.bbox,
    center: bboxCenter(p.bbox), zoom: p.zoom ?? null, spec: p.spec, gridPx: px.gridPx,
    width: px.width, height: px.height, metresPerPixel: sceneMetresPerPixel(p.spec, px.gridPx),
    renderMode: p.renderMode, layers: p.layers, atDate: p.atDate ?? null,
    generator: p.client.base, counts, notes
  });
  const data = sceneBaseData({
    name: p.scene ? null : name, width: px.width, height: px.height, gridPx: px.gridPx, spec: p.spec,
    padding: p.padding, background: bg, flags, gridType: CONST.GRID_TYPES?.SQUARE ?? 1
  });

  let scene = p.scene;
  if (scene) {
    const record = readSceneRecord(scene.flags);
    const generated = (coll) => coll.filter((d) => record?.legacy || d.getFlag(MODULE_ID, "generated")).map((d) => d.id);
    for (const [type, coll] of [["Wall", scene.walls], ["AmbientLight", scene.lights], ["Tile", scene.tiles]]) {
      const ids = generated(coll);
      for (const part of chunks(ids, 500)) await scene.deleteEmbeddedDocuments(type, part);
    }
    // The scene on screen redraws when its size or background change: wait for that, or the
    // walls created next would be drawn into a canvas that is being torn down.
    const redrawn = scene.isView ? canvasRedrawn() : null;
    await scene.update(data);
    if (redrawn) await redrawn;
  } else {
    data.folder = p.folder ?? await folderFor(setting("SCENE_FOLDER"));
    scene = await Scene.implementation.create(data);
  }

  const dims = scene.getDimensions?.() ?? scene.dimensions ?? {};
  const offset = { x: dims.sceneX ?? 0, y: dims.sceneY ?? 0 };
  const consts = {
    WALL_SENSE_TYPES: CONST.WALL_SENSE_TYPES, WALL_MOVEMENT_TYPES: CONST.WALL_MOVEMENT_TYPES,
    WALL_DOOR_TYPES: CONST.WALL_DOOR_TYPES, OCCLUSION_MODES: CONST.OCCLUSION_MODES ?? CONST.TILE_OCCLUSION_MODES ?? { FADE: 1 }
  };
  const walls = wallDocs(vectors.walls, { offset, include: { walls: p.layers.walls, doors: p.layers.doors }, consts });
  const lights = p.layers.lights ? lightDocs(vectors.lights, { offset, units: p.spec.units }) : [];
  const tiles = p.layers.tiles
    ? treeTileDocs(vectors.trees, { offset, img: treeImage(), elevation: scene.foregroundElevation ?? 20, consts })
    : [];
  for (const part of chunks(walls, 500)) await scene.createEmbeddedDocuments("Wall", part);
  for (const part of chunks(lights, 500)) await scene.createEmbeddedDocuments("AmbientLight", part);
  for (const part of chunks(tiles, 500)) await scene.createEmbeddedDocuments("Tile", part);
  counts.walls = walls.filter((w) => w.flags[MODULE_ID].kind !== "door").length;
  counts.doors = walls.length - counts.walls;
  counts.lights = lights.length;
  counts.tiles = tiles.length;
  await scene.setFlag(MODULE_ID, "counts", counts);

  try {
    const thumb = await scene.createThumbnail({ img: bg });
    if (thumb?.thumb) await scene.update({ thumb: thumb.thumb });
  } catch (err) {
    console.warn(`${MODULE_ID} | thumbnail`, err);
  }

  const record = scene.getFlag(MODULE_ID, "world") ? scene.flags[MODULE_ID] : flags[MODULE_ID];
  Hooks.callAll("ofmMapCanvasSceneReady", scene, record);
  return { scene, counts, notes };
}
