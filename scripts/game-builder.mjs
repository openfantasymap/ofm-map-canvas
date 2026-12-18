// Makes (or remakes) a Foundry scene from one of our games: asks the generator (POST /scene/{game}),
// uploads the background and writes the scene with its grid, walls and lights.

import { GeneratorError, layersParam } from "./generator.mjs";
import { backgroundPlan, dataUrlBytes, gamePictureOf, gameSceneFlags, gridScale, gridTypeFor, readGameRecord, requestBody } from "./games.mjs";
import { uploadBackground } from "./builder.mjs";
import { MODULE_ID, chunks, lightDocs, sceneBaseData, wallDocs } from "./scene-data.mjs";
import { setting } from "./settings.mjs";

export const GAME_STEPS = ["vectors", "background", "upload", "scene"];

function canvasRedrawn(ms = 60000) {
  return new Promise((resolve) => {
    const id = Hooks.once("canvasReady", () => { clearTimeout(timer); resolve(); });
    const timer = setTimeout(() => { Hooks.off("canvasReady", id); resolve(); }, ms);
  });
}

async function folderFor(name) {
  if (!name) return null;
  const existing = game.folders.find((f) => f.type === "Scene" && f.name === name && !f.folder);
  if (existing) return existing.id;
  const f = await Folder.implementation.create({ name, type: "Scene", color: "#2a5d84" });
  return f?.id ?? null;
}

/**
 * @param {object} p   input ({kind, code|url|scene}), game, gridPx, layers {walls, doors, lights},
 *                     mode (auto|game|draw|flat), scale ({distance, units} or null), name,
 *                     scene (to regenerate), folder, client, padding
 * @param {object} cb  onStep(step), onNote(text), signal
 */
export async function buildGameScene(p, { onStep = () => {}, onNote = () => {}, signal } = {}) {
  const prev = p.scene ? readGameRecord(p.scene.flags) : null;
  const oldPicture = gamePictureOf(prev);
  const plan = backgroundPlan({ mode: p.mode, hasGamePicture: Boolean(oldPicture), previous: oldPicture, regenerating: Boolean(p.scene) });

  onStep("vectors");
  const reply = await p.client.scene(p.game, requestBody(p.input, {
    gridPx: p.gridPx, layers: layersParam({ ...p.layers, tiles: false }), mode: plan.reuse ? "auto" : p.mode, background: plan.ask
  }), { signal });
  const meta = reply.meta ?? {};
  const notes = [];
  for (const n of meta.notes ?? []) {
    const key = String(n).split(":")[0];
    const text = game.i18n.has(`OFMMC.ServerNote.${key}`) ? game.i18n.localize(`OFMMC.ServerNote.${key}`) : n;
    notes.push(text);
    onNote(text);
  }

  onStep("background");
  let bg = plan.reuse;
  if (!bg) {
    const img = dataUrlBytes(reply.background);
    if (!img) throw new GeneratorError("server", game.i18n.localize("OFMMC.Error.noBackground"));
    onStep("upload");
    const name = p.scene?.name ?? (p.name || meta.title || "scene");
    bg = await uploadBackground(new Blob([img.bytes], { type: img.type }), name, "jpg");
  }

  onStep("scene");
  const gridPx = meta.grid?.size ?? p.gridPx;
  const scale = gridScale(meta, p.scale);
  const counts = { walls: 0, doors: 0, lights: 0, tiles: 0 };
  const T = CONST.GRID_TYPES ?? {};
  const gridType = gridTypeFor(meta.grid?.type, { GRIDLESS: T.GRIDLESS ?? 0, SQUARE: T.SQUARE ?? 1, HEXODDR: T.HEXODDR ?? 2, HEXEVENR: T.HEXEVENR ?? 3 });
  const flags = gameSceneFlags({
    game: p.game, title: meta.title, code: reply.code ?? prev?.code ?? null, url: p.input.kind === "url" ? p.input.url : prev?.url ?? null,
    gridPx, gridType: meta.grid?.type ?? "square", mode: p.mode, layers: p.layers, scale: p.scale ?? null,
    background: bg, gamePicture: plan.reuse || meta.backgroundMode === "game" ? bg : oldPicture,
    width: meta.width, height: meta.height, metresPerPixel: meta.metres_per_pixel, counts, notes, generator: p.client.base
  });
  const data = sceneBaseData({
    name: p.scene ? null : (p.name || meta.title), width: meta.width, height: meta.height, gridPx,
    spec: scale, padding: p.padding ?? 0.1, background: bg, flags, gridType,
    backgroundColor: meta.grid?.type === "hex-even-r" ? "#111111" : "#000000"
  });

  let scene = p.scene;
  if (scene) {
    const generated = (coll) => coll.filter((d) => d.getFlag(MODULE_ID, "generated")).map((d) => d.id);
    for (const [type, coll] of [["Wall", scene.walls], ["AmbientLight", scene.lights]]) {
      for (const part of chunks(generated(coll), 500)) await scene.deleteEmbeddedDocuments(type, part);
    }
    const redrawn = scene.isView ? canvasRedrawn() : null;
    await scene.update(data);
    if (redrawn) await redrawn;
  } else {
    data.folder = p.folder ?? await folderFor(setting("SCENE_FOLDER"));
    scene = await Scene.implementation.create(data);
  }

  const dims = scene.getDimensions?.() ?? scene.dimensions ?? {};
  const offset = { x: dims.sceneX ?? 0, y: dims.sceneY ?? 0 };
  const consts = { WALL_SENSE_TYPES: CONST.WALL_SENSE_TYPES, WALL_MOVEMENT_TYPES: CONST.WALL_MOVEMENT_TYPES, WALL_DOOR_TYPES: CONST.WALL_DOOR_TYPES };
  const walls = wallDocs(reply.walls, { offset, include: { walls: p.layers.walls, doors: p.layers.doors }, consts });
  const lights = p.layers.lights ? lightDocs(reply.lights, { offset, units: scale.units }) : [];
  for (const part of chunks(walls, 500)) await scene.createEmbeddedDocuments("Wall", part);
  for (const part of chunks(lights, 500)) await scene.createEmbeddedDocuments("AmbientLight", part);
  counts.walls = walls.filter((w) => w.flags[MODULE_ID].kind !== "door").length;
  counts.doors = walls.length - counts.walls;
  counts.lights = lights.length;
  await scene.setFlag(MODULE_ID, "counts", counts);

  try {
    const thumb = await scene.createThumbnail({ img: bg });
    if (thumb?.thumb) await scene.update({ thumb: thumb.thumb });
  } catch (err) {
    console.warn(`${MODULE_ID} | thumbnail`, err);
  }
  Hooks.callAll("ofmMapCanvasSceneReady", scene, scene.flags[MODULE_ID]);
  return { scene, counts, notes, meta };
}
