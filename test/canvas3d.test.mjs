// Unit tests for scenes in 3D Canvas (scripts/canvas3d.mjs): licences, the 3d block, glTF sizes
// and packing, tiles, wall and light heights, the camera. No Foundry, no 3D Canvas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

import {
  canvas3dActive, creditsHtml, gltfBounds, gltfDependencies, glbPath, lightElevationDocs, modelTarget, modelTileDocs, openLicence,
  packGlb, readGltf, readThree, safeModelPath, sceneFlags3d, wallHeightDocs, wants3d
} from "../scripts/canvas3d.mjs";
import { encodeCode, readCode } from "../scripts/games.mjs";

test("3d: only when 3D Canvas is on, the setting allows it and the scene has a 3d block", () => {
  const on = { modules: new Map([["levels-3d-preview", { active: true }]]) };
  const off = { modules: new Map([["levels-3d-preview", { active: false }]]) };
  assert.equal(canvas3dActive(on), true);
  assert.equal(canvas3dActive(off), false);
  assert.equal(canvas3dActive({ modules: new Map() }), false);
  assert.equal(wants3d({ game: on, desc: { "3d": {} } }), true);
  assert.equal(wants3d({ game: on, setting: false, desc: { "3d": {} } }), false);
  assert.equal(wants3d({ game: on, desc: {} }), false);
  assert.equal(wants3d({ game: off, desc: { "3d": {} } }), false);
});

test("3d: licences, CC0 and CC BY only", () => {
  for (const s of ["CC0", "cc0", "CC0-1.0", "CC0 1.0", "cc-zero"]) assert.equal(openLicence(s), "CC0-1.0", s);
  assert.equal(openLicence("CC BY 4.0"), "CC-BY-4.0");
  assert.equal(openLicence("CC-BY-3.0"), "CC-BY-3.0");
  assert.equal(openLicence("cc-by-4"), "CC-BY-4.0");
  assert.equal(openLicence("CC BY"), "CC-BY");
  for (const s of ["CC-BY-SA-4.0", "CC BY-NC 4.0", "CC-BY-ND-4.0", "CC-BY-NC-SA-4.0", "proprietary", "", null, undefined, "MIT", "royalty-free"]) {
    assert.equal(openLicence(s), null, String(s));
  }
});

test("3d: model paths stay on the game's site", () => {
  assert.equal(safeModelPath("models/props/barrel.glb"), "models/props/barrel.glb");
  assert.equal(safeModelPath("./models/kaykit/chest.gltf"), "models/kaykit/chest.gltf");
  for (const s of ["../x.glb", "a/../../x.glb", "/etc/x.glb", "https://x.org/a.glb", "models/x.fbx", "models/x.png", "a//b.glb", "a/<b>.glb", ""]) {
    assert.equal(safeModelPath(s), null, s);
  }
});

test("3d: the block read, models refused with their reason, credits counted", () => {
  const t = readThree({
    "3d": {
      base: "https://ingmmo.com/openinn/play",
      credits: { k: { licence: "CC0", text: "Kenney" }, v: { licence: "CC-BY-4.0", text: "3D models by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0" } },
      walls: { wall: 2, door: [0, 1.5], bad: "x" },
      levels: [{ id: 0, floor: 0, ceiling: 2 }, { id: 1, floor: 2.5, ceiling: 4.5 }, { name: "no id" }],
      level: 1,
      models: [
        { src: "models/a.glb", x: 1, y: 2, credit: "k" },
        { src: "models/b.glb", x: 1, y: 2, credit: "v", scale: [1, 2, 3], level: 0 },
        { src: "models/b.glb", x: 1, y: 2, credit: "v" },
        { src: "models/c.glb", x: 1, y: 2, licence: "CC-BY-4.0" },
        { src: "models/d.glb", x: 1, y: 2, licence: "CC0", creditText: "me" },
        { src: "models/e.glb", y: 2, licence: "CC0" },
        { src: "models/f.glb", x: 1, y: 2 }
      ],
      camera: { x: 1, y: 2, z: 3 }
    }
  });
  assert.equal(t.base, "https://ingmmo.com/openinn/play/");
  assert.equal(t.models[0].url, "https://ingmmo.com/openinn/play/models/a.glb");
  assert.deepEqual(t.models[1].scale, [1, 2, 3]);
  assert.deepEqual(t.models[0].scale, [1, 1, 1]);
  assert.deepEqual(t.refused.map((r) => r.why), ["credit", "position", "licence"]);
  assert.deepEqual(t.credits.map((c) => [c.licence, c.models]), [["CC0-1.0", 1], ["CC-BY-4.0", 2], ["CC0-1.0", 1]]);
  assert.deepEqual(t.walls, { wall: [0, 2], door: [0, 1.5] });
  assert.equal(t.levels.length, 2);
  assert.equal(t.level, 1);
  assert.deepEqual(t.camera, { x: 1, y: 2, z: 3, target: null });
  assert.equal(readThree({}), null);
  assert.deepEqual(readThree({ "3d": { models: [{ src: "a.glb", x: 0, y: 0, licence: "CC0" }] } }).refused, [{ src: "a.glb", why: "base" }]);
  const html = creditsHtml(t, { title: "Inn <1>", game: "OpenInn" });
  assert.match(html, /vinish\.dev.*CC-BY-4\.0, 2 models/);
  assert.match(html, /Inn &lt;1&gt;/);
  assert.match(html, /3 models were left out/);
});

test("3d: a glTF's size through its nodes, as three.js's Box3 finds it", () => {
  const box = { min: [-0.5, 0, -0.25], max: [0.5, 2, 0.25] };
  const json = (node) => ({ nodes: [node], scenes: [{ nodes: [0] }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [box] });
  assert.deepEqual(gltfBounds(json({ mesh: 0 })).size, [1, 2, 0.5]);
  const s = Math.SQRT1_2; // a quarter turn about y: x and z swap
  const r = gltfBounds(json({ mesh: 0, rotation: [0, s, 0, s], scale: [2, 1, 1], translation: [5, 1, 0] }));
  assert.deepEqual(r.size.map((v) => Math.round(v * 1e6) / 1e6), [0.5, 2, 2]);
  assert.equal(Math.round(r.min[1] * 1e6) / 1e6, 1);
  // a child under a scaled parent
  const tree = { nodes: [{ children: [1], scale: [3, 3, 3] }, { mesh: 0 }], scenes: [{ nodes: [0] }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [box] };
  assert.deepEqual(gltfBounds(tree).size, [3, 6, 1.5]);
  assert.equal(gltfBounds({ nodes: [] }), null);
});

// A small .gltf: a 6-byte .bin (not a multiple of 4, so the texture after it is padded) and a
// 5-byte texture, with distinct bytes so a misplaced or repeated chunk shows.
const SMALL = {
  asset: { version: "2.0" }, buffers: [{ uri: "x.bin", byteLength: 6 }],
  bufferViews: [{ buffer: 0, byteOffset: 2, byteLength: 4 }],
  images: [{ uri: "Tex%20Maps/tex.png" }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [{ bufferView: 0, min: [0, 0, 0], max: [1, 2, 3] }]
};
const BIN = [1, 2, 3, 4, 5, 6];
const PNG = [137, 80, 78, 71, 9];

function checkSmall(out) {
  const back = readGltf(out);
  assert.equal(back.json.buffers.length, 1);
  assert.equal(back.json.buffers[0].uri, undefined);
  assert.deepEqual(gltfDependencies(back.json), []);
  // exactly: the .bin, two bytes of padding, the texture, three of padding; nothing twice
  assert.deepEqual([...back.bin], [...BIN, 0, 0, ...PNG, 0, 0, 0]);
  assert.equal(back.json.buffers[0].byteLength, 16);
  assert.deepEqual(back.json.bufferViews[0], { buffer: 0, byteOffset: 2, byteLength: 4 });
  const img = back.json.images[0];
  assert.equal(img.mimeType, "image/png");
  const iv = back.json.bufferViews[img.bufferView];
  assert.deepEqual([...back.bin.subarray(iv.byteOffset, iv.byteOffset + iv.byteLength)], PNG);
  assert.deepEqual(gltfBounds(back.json).size, [1, 2, 3]);
  // the GLB's own length is the header's
  assert.equal(new DataView(out.buffer, out.byteOffset, out.byteLength).getUint32(8, true), out.byteLength);
  // packed again, the same bytes
  assert.deepEqual([...packGlb(back)], [...out]);
  return back;
}

test("3d: a .gltf with its .bin and texture packed into one GLB, each byte once, where its views say", () => {
  checkSmall(packGlb({ json: SMALL, bin: null }, new Map([["x.bin", new Uint8Array(BIN)], ["Tex Maps/tex.png", new Uint8Array(PNG)]])));
  assert.equal(glbPath("models/kaykit/chest.gltf"), "models/kaykit/chest.glb");
  assert.equal(modelTarget("OpenDelve", "models/a.glb"), "ofm-scenes/opendelve/models/a.glb");
});

test("3d: packing holds for every shape bytes come in (pooled Node Buffers, ArrayBuffers, views at an offset)", () => {
  // Node's small Buffers share one pooled ArrayBuffer: .buffer is far bigger than the bytes
  const pooledBin = Buffer.from(BIN), pooledPng = Buffer.from(PNG);
  assert.ok(pooledBin.buffer.byteLength > pooledBin.length, "pooled");
  checkSmall(packGlb({ json: SMALL, bin: null }, new Map([["x.bin", pooledBin], ["Tex Maps/tex.png", pooledPng]])));
  // plain ArrayBuffers, and DataViews in the middle of a larger buffer
  const big = new Uint8Array(64).fill(0xee);
  big.set(BIN, 10); big.set(PNG, 30);
  checkSmall(packGlb({ json: SMALL, bin: null }, new Map([["x.bin", new Uint8Array(BIN).buffer], ["Tex Maps/tex.png", new DataView(big.buffer, 30, PNG.length)]])));
  checkSmall(packGlb({ json: SMALL, bin: null }, new Map([["x.bin", big.subarray(10, 16)], ["Tex Maps/tex.png", Buffer.from(big.buffer, 30, PNG.length)]])));
  // a GLB read from a Node Buffer at an offset (as fs or a pool gives it) and packed again
  const glbBytes = packGlb({ json: SMALL, bin: null }, new Map([["x.bin", new Uint8Array(BIN)], ["Tex Maps/tex.png", new Uint8Array(PNG)]]));
  const host = Buffer.alloc(glbBytes.length + 13, 0xcc);
  host.set(glbBytes, 7);
  const inside = host.subarray(7, 7 + glbBytes.length);
  checkSmall(packGlb(readGltf(inside)));
  checkSmall(packGlb(readGltf(new DataView(host.buffer, host.byteOffset + 7, glbBytes.length))));
  assert.equal(readGltf("not bytes"), null);
});

test("3d: a real KayKit .gltf (OpenDelve's, when it is next door) packs whole", { skip: !existsSync("/srv/games/opendelve/models/kaykit/barrel_large.gltf") }, () => {
  const dir = "/srv/games/opendelve/models/kaykit/";
  const json = JSON.parse(readFileSync(dir + "barrel_large.gltf", "utf8"));
  const deps = gltfDependencies(json).sort();
  assert.deepEqual(deps, ["barrel_large.bin", "dungeon_texture.png"]);
  const files = new Map(deps.map((d) => [d, readFileSync(dir + d)]));
  const back = readGltf(packGlb({ json, bin: null }, files));
  assert.deepEqual(gltfDependencies(back.json), []);
  assert.deepEqual(gltfBounds(back.json), gltfBounds(json));
  const bin = files.get("barrel_large.bin"), png = files.get("dungeon_texture.png");
  assert.equal(back.bin.length, bin.length + ((4 - (bin.length % 4)) % 4) + png.length + ((4 - (png.length % 4)) % 4));
  for (const [i, v] of json.bufferViews.entries()) {
    const nv = back.json.bufferViews[i];
    const o = v.byteOffset ?? 0;
    assert.ok(Buffer.from(back.bin.subarray(nv.byteOffset, nv.byteOffset + v.byteLength)).equals(bin.subarray(o, o + v.byteLength)), `view ${i}`);
  }
  const iv = back.json.bufferViews[back.json.images[0].bufferView];
  assert.ok(Buffer.from(back.bin.subarray(iv.byteOffset, iv.byteOffset + iv.byteLength)).equals(png));
});

const THREE = readThree({
  "3d": {
    base: "https://ingmmo.com/x/", walls: { wall: 2, door: [0, 1.6], window: [0.6, 1.6] },
    levels: [{ id: 0, floor: 0, ceiling: 2 }, { id: 1, floor: 2.5, ceiling: 4.5, roof: 5 }], level: 0,
    models: [{ src: "m/a.glb", x: 2, y: 3, z: 0.5, rot: -90, scale: 0.5, level: 1, licence: "CC0" }]
  }
});

test("3d: model tiles, on their level, at the model's own proportions", () => {
  const files = new Map([["m/a.glb", { path: "ofm-scenes/x/m/a.glb", bounds: { size: [2, 3, 1] } }]]);
  const [t] = modelTileDocs(THREE.models, files, { gridPx: 100, distance: 5, offset: { x: 10, y: 20 }, three: THREE, levelsModule: true });
  assert.deepEqual([t.width, t.height, t.flags["levels-3d-preview"].depth], [100, 50, 150]);
  assert.deepEqual([t.x, t.y], [210 - 50, 320 - 25]);
  assert.equal(t.rotation, 270);
  assert.equal(t.elevation, 15, "level 1's floor (2.5) + 0.5, at 5 ft a grid space");
  assert.deepEqual(t.flags.levels, { rangeTop: 25 });
  assert.equal(modelTileDocs(THREE.models, new Map(), { gridPx: 100, distance: 5, three: THREE }).length, 0, "no file, no tile");
  const sized = modelTileDocs([{ ...THREE.models[0], size: [1, 1, 1] }], new Map([["m/a.glb", { path: "p", bounds: null }]]), { gridPx: 100, distance: 5, three: THREE, levelsModule: false });
  assert.equal(sized[0].width, 100);
  assert.equal(sized[0].flags.levels, undefined);
  // a flat model (a floor plate) still gets its tile, a pixel deep
  const flat = modelTileDocs(THREE.models, new Map([["m/a.glb", { path: "p", bounds: { size: [2, 0, 2] } }]]), { gridPx: 100, distance: 5, three: THREE });
  assert.equal(flat[0].flags["levels-3d-preview"].depth, 1);
});

test("3d: wall heights by kind and level, matched to the description's walls in order", () => {
  const desc = {
    walls: [
      { c: [0, 0, 1, 0], kind: "wall" },
      { c: [0, 0, 1, 0], kind: "wall", level: 1 },
      { c: [1, 0, 2, 0], kind: "door" },
      { c: [2, 0, 3, 0], kind: "window", top: 1.2 }
    ]
  };
  const docs = [
    { c: [10, 20, 110, 20], flags: { "ofm-map-canvas": { kind: "wall" } } },
    { c: [10, 20, 110, 20], flags: { "ofm-map-canvas": { kind: "wall" } } },
    { c: [110, 20, 210, 20], flags: { "ofm-map-canvas": { kind: "door" } } },
    { c: [210, 20, 310, 20], flags: { "ofm-map-canvas": { kind: "window" } } },
    { c: [0, 0, 999, 0], flags: { "ofm-map-canvas": { kind: "edge" } } }
  ];
  const out = wallHeightDocs(docs, desc, THREE, { gridPx: 100, distance: 5, offset: { x: 10, y: 20 } });
  assert.deepEqual(out.map((d) => d.flags["wall-height"]), [
    { bottom: 0, top: 10 }, { bottom: 12.5, top: 22.5 }, { bottom: 0, top: 8 }, { bottom: 3, top: 6 }, { bottom: 0, top: 10 }
  ]);
  assert.equal(docs[0].flags["wall-height"], undefined, "the documents passed in are left alone");
});

test("3d: lights raised above their level's floor", () => {
  const desc = { lights: [{ x: 1, y: 1 }, { x: 1, y: 1, z: 1, level: 1 }] };
  const out = lightElevationDocs([{ x: 1 }, { x: 2 }], desc, THREE, { gridPx: 100, distance: 5, metresPerUnit: 1.524 });
  assert.deepEqual(out.map((d) => d.elevation), [4.92, 17.5]);
});

test("3d: the camera, in 3D Canvas's units, the scene's padding added", () => {
  const f = sceneFlags3d({ ...THREE, camera: { x: 2, y: 8, z: 4, target: [2, 3, 0] } }, { gridPx: 100, width: 400, height: 600, offset: { x: 100, y: 200 } });
  assert.deepEqual(f.initialPosition, { position: { x: 0.3, y: 0.4, z: 1 }, target: { x: 0.3, y: 0, z: 0.5 }, firstPersonMode: false });
  assert.equal(f.auto3d, true);
  const d = sceneFlags3d({ ...THREE, camera: null }, { gridPx: 100, width: 400, height: 600 });
  assert.deepEqual(d.initialPosition.target, { x: 0.2, y: 0, z: 0.3 }, "no camera: look at the middle");
  assert.ok(d.initialPosition.position.y > 0);
});

test("3d: our own share code reads back with its 3d block", async () => {
  const desc = { format: "ofm-scene/1", source: "opendelve", "3d": { models: [{ src: "a.glb" }] }, background: "data:image/png;base64,AA" };
  const code = await encodeCode(desc);
  assert.match(code, /^ofm1\./);
  const back = await readCode(code);
  assert.deepEqual(back["3d"], desc["3d"]);
  assert.equal(back.background, undefined);
});
