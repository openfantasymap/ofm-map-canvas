// buildGameScene (scripts/game-builder.mjs) in a fake Foundry (test/fake-foundry.mjs): every call
// that would touch the world, compared with what 2.1.0 made. Without 3D Canvas (or with the
// setting off) the import must stay exactly as it was, a `3d` block in the scene or not.
// UPDATE_SNAPSHOT=1 rewrites test/fixtures/build-2.1.0.json (only from the 2.1.0 code).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

import { installFakeFoundry, fakeClient, generatorReply } from "./fake-foundry.mjs";
import { readGltf } from "../scripts/canvas3d.mjs";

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

// ------------------------------------------------------------------ with 3D Canvas (fakes only)

/** A GLB holding just a glTF JSON (no geometry bytes: 3D Canvas is not here to draw it). */
export function glb(json) {
  let text = JSON.stringify(json);
  while (text.length % 4) text += " ";
  const body = new TextEncoder().encode(text);
  const out = new Uint8Array(20 + body.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, body.length, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(body, 20);
  return out;
}

// a barrel 1 wide, 1.2 high, 0.8 deep in its own units, with a texture beside it
export const BARREL = glb({
  asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ min: [-0.5, 0, -0.4], max: [0.5, 1.2, 0.4], type: "VEC3", count: 8, componentType: 5126 }],
  images: [{ uri: "Textures/colormap.png" }], buffers: [{ byteLength: 0 }]
});

function site(files) {
  const fetched = [];
  const fetchImpl = async (url) => {
    fetched.push(url);
    const f = files[url];
    return f ? { ok: true, status: 200, arrayBuffer: async () => f.slice().buffer } : { ok: false, status: 404 };
  };
  return { fetchImpl, fetched };
}

const ON = { "levels-3d-preview": { active: true } };
const SITE = {
  "https://ingmmo.com/opendelve/models/props/barrel.glb": BARREL,
  "https://ingmmo.com/opendelve/models/props/Textures/colormap.png": new Uint8Array([137, 80, 78, 71])
};

if (!process.env.UPDATE_SNAPSHOT) {
  const snap = JSON.parse(readFileSync(SNAPSHOT, "utf8"));

  test("3D Canvas installed but off, or the setting off: still 2.1.0's import", async () => {
    assert.deepEqual((await run(NEW_SCENE, { modules: { "levels-3d-preview": { active: false } } })).log, snap["scene with a 3d block"]);
    const off = { ...SETTINGS, "ofm-map-canvas.USE_3D_CANVAS": false };
    assert.deepEqual((await run(NEW_SCENE, { modules: ON, settings: off })).log, snap["scene with a 3d block"]);
    // and a scene without a 3d block makes nothing 3D even with it on
    assert.deepEqual((await run(OLD_SCENE, { modules: ON })).log, snap["old scene"]);
  });

  test("with 3D Canvas: model tiles, wall heights, light heights, camera, credits", async () => {
    const { fetchImpl, fetched } = site(SITE);
    const { env, log, out } = await run(NEW_SCENE, { modules: ON, fetchImpl });
    // the model and its texture, fetched from the game's site, packed into one GLB and uploaded
    // to ofm-scenes/<game>/<path>
    assert.deepEqual(fetched, Object.keys(SITE));
    const ups = log.filter((c) => c[0] === "FilePicker.upload" && c[2].startsWith("ofm-scenes")).map((c) => `${c[2]}/${c[3]}`);
    assert.deepEqual(ups, ["ofm-scenes/opendelve/models/props/barrel.glb"]);
    assert.equal(log.find((c) => c[0] === "FilePicker.upload" && c[3] === "barrel.glb")[4], "model/gltf-binary");
    const packed = readGltf(env.uploaded.get("ofm-scenes/opendelve/models/props/barrel.glb"));
    assert.equal(packed.json.images[0].uri, undefined, "the texture is inside");
    assert.deepEqual([...packed.bin.subarray(0, 4)], [137, 80, 78, 71]);
    for (const d of ["ofm-scenes", "ofm-scenes/opendelve", "ofm-scenes/opendelve/models", "ofm-scenes/opendelve/models/props"]) {
      assert.ok(log.some((c) => c[0] === "FilePicker.createDirectory" && c[2] === d), d);
    }

    // the tile: centred on the model's origin, its footprint the model's x and z, depth its height
    const [tile] = log.find((c) => c[0] === "create.Tile")[1];
    const s = 0.675 * 100; // grid units per model unit × pixels per grid unit
    const pad = { x: 80, y: 50 };
    assert.deepEqual([tile.width, tile.height], [Math.round(1 * s * 10) / 10, Math.round(0.8 * s * 10) / 10]);
    assert.equal(tile.x, Math.round((3 * 100 + pad.x - tile.width / 2) * 10) / 10);
    assert.equal(tile.y, Math.round((3 * 100 + pad.y - tile.height / 2) * 10) / 10);
    assert.equal(tile.rotation, 90);
    assert.equal(tile.elevation, 0);
    assert.equal(tile.texture.src, "modules/levels-3d-preview/assets/blank.webp");
    const f = tile.flags["levels-3d-preview"];
    assert.equal(f.model3d, "ofm-scenes/opendelve/models/props/barrel.glb");
    assert.equal(f.depth, Math.round(1.2 * s * 10) / 10);
    assert.deepEqual([f.fillType, f.autoCenter, f.autoGround], ["stretch", false, false]);
    for (const k of ["castShadow", "collision", "sight"]) assert.equal(typeof f[k], "boolean");
    assert.deepEqual(tile.flags["ofm-map-canvas"], { generated: true, kind: "model", src: "models/props/barrel.glb", licence: "CC0-1.0", credit: "3D models by Kenney (https://kenney.nl), CC0" });

    // walls: Wall Height's flags, in the scene's units (5 ft a grid space); doors and windows theirs
    const walls = log.find((c) => c[0] === "create.Wall")[1];
    const h = (kind) => walls.filter((w) => w.flags["ofm-map-canvas"].kind === kind).map((w) => w.flags["wall-height"]);
    assert.deepEqual(h("wall")[0], { bottom: 0, top: 10 });
    assert.deepEqual(h("door")[0], { bottom: 0, top: 8 });
    assert.deepEqual(h("window")[0], { bottom: 3, top: 8 });
    assert.deepEqual(h("edge")[0], { bottom: 0, top: 10 }, "the scene's edge as a wall");
    // otherwise the walls are 2.1.0's
    const old = snap["scene with a 3d block"].find((c) => c[0] === "create.Wall")[1];
    assert.deepEqual(walls.map(({ flags: { "wall-height": _h, ...fl }, ...w }) => ({ ...w, flags: fl })), old);

    // a light at 1.5 m when the scene does not say
    const [light] = log.find((c) => c[0] === "create.AmbientLight")[1];
    assert.equal(light.elevation, Math.round((1.5 / 1.524) * 5 * 100) / 100);

    // the scene opens in 3D, from the suggested camera
    const upd = log.find((c) => c[0] === "Scene.update" && c[1].flags?.["levels-3d-preview"])[1].flags["levels-3d-preview"];
    assert.equal(upd.auto3d, true);
    assert.equal(upd.renderBackground, true);
    assert.deepEqual(upd.initialPosition.position, { x: (400 + 80) / 1000, y: 0.6, z: (900 + 50) / 1000 });
    assert.deepEqual(upd.initialPosition.target, { x: 0.48, y: 0, z: 0.3 });

    // the credits, in a journal entry linked to the scene
    const j = log.find((c) => c[0] === "JournalEntry.create")[1];
    assert.match(j.pages[0].text.content, /Kenney.*CC0-1\.0, 1 model/);
    assert.equal(out.scene.journal, env.journals[0].id);
    assert.equal(out.counts.tiles, 1);
  });

  test("with 3D Canvas: files already in the data folder are used as they are", async () => {
    const { fetchImpl, fetched } = site({});
    const files = { "ofm-scenes/opendelve/models/props/barrel.glb": BARREL };
    // the model is read back from Foundry (its own URL) for its size; nothing is uploaded
    const local = async (url) => (files[url] ? { ok: true, status: 200, arrayBuffer: async () => files[url].slice().buffer } : fetchImpl(url));
    const { log } = await run(NEW_SCENE, { modules: ON, files, fetchImpl: local });
    assert.equal(log.filter((c) => c[0] === "FilePicker.upload" && c[2].startsWith("ofm-scenes")).length, 0);
    assert.deepEqual(fetched, [], "nothing from the game's site");
    assert.equal(log.find((c) => c[0] === "create.Tile")[1].length, 1);
  });

  test("with 3D Canvas: only CC0 and CC BY models, CC BY with its credit; never unmarked ones", async () => {
    const { fetchImpl, fetched } = site(SITE);
    const models = [
      { src: "models/props/barrel.glb", x: 1, y: 1, licence: "CC-BY-NC-4.0", creditText: "someone" },
      { src: "models/props/barrel.glb", x: 1, y: 1, licence: "CC-BY-SA-4.0", creditText: "someone" },
      { src: "models/props/barrel.glb", x: 1, y: 1 },
      { src: "models/props/barrel.glb", x: 1, y: 1, licence: "CC-BY-4.0" },
      { src: "models/props/barrel.glb", x: 1, y: 1, licence: "proprietary", creditText: "GuttyKreum" },
      { src: "https://elsewhere.example/x.glb", x: 1, y: 1, licence: "CC0" },
      { src: "../../secret.glb", x: 1, y: 1, licence: "CC0" }
    ];
    const { log } = await run({ ...OLD_SCENE, "3d": { ...THREE_D, models } }, { modules: ON, fetchImpl });
    assert.deepEqual(fetched, []);
    assert.equal(log.filter((c) => c[0] === "create.Tile").length, 0);
    const j = log.find((c) => c[0] === "JournalEntry.create")[1];
    assert.match(j.pages[0].text.content, /7 models were left out/);
  });

  test("with 3D Canvas: a model the site does not have is left out with a note", async () => {
    const { fetchImpl } = site({});
    const notes = [];
    const env = installFakeFoundry({ modules: ON, settings: SETTINGS });
    globalThis.fetch = fetchImpl;
    const { buildGameScene } = await import("../scripts/game-builder.mjs");
    const out = await buildGameScene({
      input: { kind: "scene", scene: NEW_SCENE }, game: "opendelve", gridPx: 100, layers: { walls: true, doors: true, lights: true },
      mode: "auto", client: fakeClient(generatorReply(NEW_SCENE)), padding: 0.1
    }, { onNote: (n) => notes.push(n) });
    assert.equal(out.counts.tiles, 0);
    assert.match(notes.join(" "), /modelFailed/);
    assert.ok(env.log.some((c) => c[0] === "create.Wall"));
  });
}
