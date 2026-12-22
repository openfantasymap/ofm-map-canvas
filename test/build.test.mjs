// buildGameScene (scripts/game-builder.mjs) in a fake Foundry (test/fake-foundry.mjs): every call
// that would touch the world, compared with what 2.1.0 made. Without 3D Canvas (or with the
// setting off) the import must stay exactly as it was, a `3d` block in the scene or not.
// UPDATE_SNAPSHOT=1 rewrites test/fixtures/build-2.1.0.json (only from the 2.1.0 code).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

import { installFakeFoundry, fakeClient, generatorReply } from "./fake-foundry.mjs";

const SNAPSHOT = new URL("./fixtures/build-2.1.0.json", import.meta.url);

export const OLD_SCENE = {
  format: "ofm-scene/1", source: "opendelve", title: "Two rooms", ref: "seed-1",
  grid: { type: "square", distance: 5, units: "ft" }, size: [8, 5], ground: "rock",
  floors: [{ role: "stone", poly: [[1, 1], [4, 1], [4, 4], [1, 4]] }],
  walls: [{ c: [1, 1, 4, 1], kind: "wall" }, { c: [4, 1, 4, 2], kind: "wall" }, { c: [4, 2, 4, 3], kind: "door" }, { c: [1, 4, 2, 4], kind: "window" }],
  lights: [{ x: 2.5, y: 2.5, bright_m: 6, dim_m: 12, color: "#ff9b40", kind: "torch" }],
  props: [{ x: 3, y: 3, w: 1, h: 0.5, kind: "chest" }],
  notes: [{ x: 2, y: 2, text: "Library" }]
};

export const THREE_D = {
  base: "https://ingmmo.com/opendelve/",
  credits: { kenney: { licence: "CC0-1.0", text: "3D models by Kenney (https://kenney.nl), CC0" } },
  walls: { wall: 2, door: [0, 1.6], window: [0.6, 1.6] },
  models: [{ src: "models/props/barrel.glb", x: 3, y: 3, rot: 90, scale: 0.675, credit: "kenney" }],
  camera: { x: 4, y: 9, z: 6, target: [4, 2.5, 0] }
};
export const NEW_SCENE = { ...OLD_SCENE, "3d": THREE_D };

export const SETTINGS = {
  "ofm-map-canvas.SCENE_FOLDER": "FantasyMaps", "ofm-map-canvas.PADDING": 0.1, "ofm-map-canvas.GRID_PX": 100
};

async function run(scene, { modules = {}, settings = SETTINGS, files = {}, fetchImpl } = {}) {
  const env = installFakeFoundry({ modules, settings, files });
  Date.now = () => 1766400000000; // file names carry the time
  if (fetchImpl) globalThis.fetch = fetchImpl;
  const { buildGameScene } = await import("../scripts/game-builder.mjs");
  const client = fakeClient(generatorReply(scene));
  const out = await buildGameScene({
    input: { kind: "scene", scene }, game: scene.source, gridPx: 100, layers: { walls: true, doors: true, lights: true },
    mode: "auto", scale: null, name: null, scene: null, folder: null, client, padding: 0.1
  });
  // the record's date changes from run to run
  const log = JSON.parse(JSON.stringify(env.log, (k, v) => (k === "generatedAt" ? "<date>" : v)));
  return { env, out, log, client };
}
export { run };

const CASES = {
  "old scene": () => run(OLD_SCENE),
  "scene with a 3d block": () => run(NEW_SCENE)
};

if (process.env.UPDATE_SNAPSHOT) {
  test("snapshot of 2.1.0", async () => {
    const snap = {};
    for (const [name, f] of Object.entries(CASES)) snap[name] = (await f()).log;
    writeFileSync(SNAPSHOT, JSON.stringify(snap, null, 1) + "\n");
  });
} else {
  const snap = existsSync(SNAPSHOT) ? JSON.parse(readFileSync(SNAPSHOT, "utf8")) : null;
  for (const [name, f] of Object.entries(CASES)) {
    test(`without 3D Canvas the import is 2.1.0's, call for call (${name})`, async () => {
      assert.ok(snap, "the 2.1.0 snapshot is there");
      assert.deepEqual((await f()).log, snap[name]);
    });
  }
}
