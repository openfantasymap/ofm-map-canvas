// Unit tests for scenes from our games (scripts/games.mjs, the generator's POST, the water wall).
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";

import {
  GAMES, GameInputError, backgroundPlan, dataUrlBytes, describeScene, fromBase64url, gameFromUrl, gamePictureOf, gameSaveName,
  gameSceneFlags, gridScale, gridTypeFor, parseInput, readCode, readGameRecord, regenerateInput, requestBody, resolveInput
} from "../scripts/games.mjs";
import { GeneratorClient, GeneratorError } from "../scripts/generator.mjs";
import { MODULE_ID, readSceneRecord, wallDocs } from "../scripts/scene-data.mjs";

const scene = {
  format: "ofm-scene/1", source: "opendorf", title: "Realm", grid: { type: "hex-even-r", distance: 100, units: "m" },
  size: [13, 9.8], walls: [{ c: [0, 0, 1, 0], kind: "wall" }, { c: [1, 0, 2, 0], kind: "door" }, { c: [2, 0, 3, 0], kind: "water" }],
  lights: [{ x: 1, y: 1, bright_m: 15, dim_m: 35 }]
};
const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const code = "ofm1." + b64url(deflateRawSync(Buffer.from(JSON.stringify(scene))));

test("games: the six, by name, and from a link", () => {
  assert.deepEqual(GAMES.map((g) => g.id), ["opendelve", "opendorf", "argentiera", "cartiglio", "openbastion", "openinn"]);
  assert.equal(gameFromUrl("https://ingmmo.com/openinn/play/?game=village-inn"), "openinn");
  assert.equal(gameFromUrl("https://ingmmo.com/opendelve/?seed=x"), "opendelve");
  assert.equal(gameFromUrl("https://raw.githubusercontent.com/me/cartiglio-maps/main/x.foundry.json"), "cartiglio");
  assert.equal(gameFromUrl("https://example.org/scene.json"), null);
});

test("games: codes read back, raw-deflate and plain, inside links and with line breaks", async () => {
  assert.deepEqual(await readCode(code), scene);
  assert.deepEqual(await readCode(`look: https://ingmmo.com/opendorf/#${code.slice(0, 30)}\n${code.slice(30)}`), scene);
  const plain = "ofm1j." + b64url(Buffer.from(JSON.stringify(scene)));
  assert.deepEqual(await readCode(plain), scene);
  await assert.rejects(readCode("ofm1.AAAAAAAAAAAA"), (e) => e instanceof GameInputError && e.code === "bad_code");
  assert.deepEqual([...fromBase64url(b64url(Buffer.from([1, 2, 250])))], [1, 2, 250]);
});

test("games: what was pasted", async () => {
  assert.equal(parseInput(code).kind, "code");
  assert.deepEqual(parseInput(" https://ingmmo.com/x.json trailing"), { kind: "url", url: "https://ingmmo.com/x.json" });
  assert.equal(parseInput(JSON.stringify(scene)).kind, "scene");
  assert.equal(parseInput(scene).scene, scene);
  for (const [bad, codeName] of [["", "empty"], ["{nope", "bad_json"], ["hello", "unknown"], [{ a: 1 }, "not_scene"]]) {
    assert.throws(() => parseInput(bad), (e) => e.code === codeName, String(bad));
  }
  assert.throws(() => parseInput({ pieces: {}, cells: {}, entrance: 1 }), (e) => e.code === "game_save" && e.message === "OpenDelve");
  assert.equal(gameSaveName({ cmds: [], scenario: "massa" }), "Argentiera");
  assert.equal((await resolveInput(code)).scene.title, "Realm");
});

test("games: the description shown before asking the generator", () => {
  const d = describeScene({ ...scene, background: "data:image/jpeg;base64,AA" });
  assert.deepEqual([d.game, d.cols, d.rows, d.gridType, d.distance, d.units, d.hasPicture, d.walls, d.doors, d.lights],
    ["opendorf", 13, 9.8, "hex-even-r", 100, "m", true, 2, 1, 1]);
  assert.equal(describeScene(scene).hasPicture, false);
});

test("games: the request, the grid type and the scale", () => {
  assert.deepEqual(requestBody({ kind: "code", code }, { gridPx: 99.6, layers: "edges,walls", mode: "draw" }),
    { gridPx: 100, mode: "draw", background: true, layers: "edges,walls", shareCode: code });
  assert.equal(requestBody({ kind: "url", url: "https://x" }).url, "https://x");
  assert.equal(requestBody({ kind: "scene", scene }).scene, scene);
  const T = { GRIDLESS: 0, SQUARE: 1, HEXODDR: 2, HEXEVENR: 3 };
  assert.equal(gridTypeFor("hex-even-r", T), 3);
  assert.equal(gridTypeFor("square", T), 1);
  assert.equal(gridTypeFor(undefined, T), 1);
  assert.deepEqual(gridScale({ grid: { distance: 100, units: "m" } }), { distance: 100, units: "m" });
  assert.deepEqual(gridScale({ grid: { distance: 100, units: "m" } }, { distance: 0.25, units: "mi" }), { distance: 0.25, units: "mi" });
  assert.deepEqual(gridScale({ grid: { distance: 100, units: "m" } }, { distance: 0, units: "mi" }), { distance: 100, units: "m" });
});

test("games: what the scene remembers, and Regenerate", () => {
  const flags = gameSceneFlags({ game: "opendelve", code, gridPx: 100, layers: { walls: true, doors: false, lights: true }, mode: "game", background: "ofm-map-canvas/scenes/x.jpg", hasGamePicture: true, width: 4000, height: 3100 });
  const rec = readGameRecord(flags);
  assert.equal(rec.kind, "game");
  assert.equal(rec.layers.doors, false);
  assert.equal(readSceneRecord(flags), null, "not a map scene");
  assert.equal(readGameRecord({ [MODULE_ID]: { world: "toril", bbox: [0, 0, 1, 1] } }), null);
  assert.deepEqual(regenerateInput(rec), { kind: "code", code });
  assert.deepEqual(regenerateInput({ url: "https://x" }), { kind: "url", url: "https://x" });
  // the game's picture is remembered apart, so a drawn plan can go back to it
  const drawn = readGameRecord(gameSceneFlags({ game: "opendelve", code, gridPx: 80, layers: {}, mode: "draw", background: "b.jpg", gamePicture: "a.jpg" }));
  assert.equal(gamePictureOf(drawn), "a.jpg");
  assert.equal(drawn.hasGamePicture, true);
  assert.equal(gamePictureOf(readGameRecord(gameSceneFlags({ game: "x", gridPx: 1, layers: {}, mode: "draw", background: "b.jpg" }))), null);
  assert.equal(gamePictureOf(rec), "ofm-map-canvas/scenes/x.jpg", "2.1 records made before gamePicture: their background");
  // the game's picture is kept on Regenerate (codes never carry it)
  assert.deepEqual(backgroundPlan({ mode: "game", hasGamePicture: true, previous: "a.jpg", regenerating: true }), { reuse: "a.jpg", ask: false });
  assert.deepEqual(backgroundPlan({ mode: "draw", hasGamePicture: true, previous: "a.jpg", regenerating: true }), { reuse: null, ask: true });
  assert.deepEqual(backgroundPlan({ mode: "game", hasGamePicture: true, previous: "a.jpg", regenerating: false }), { reuse: null, ask: true });
});

test("games: the water's edge stops feet but not eyes", () => {
  const docs = wallDocs(scene.walls);
  const water = docs.find((d) => d.flags[MODULE_ID].kind === "water");
  assert.deepEqual([water.move, water.sight, water.light, water.sound, water.door], [20, 0, 0, 0, 0]);
  assert.equal(docs.find((d) => d.flags[MODULE_ID].kind === "door").door, 1);
});

test("games: data URLs to bytes", () => {
  const out = dataUrlBytes("data:image/jpeg;base64," + Buffer.from([255, 216, 255]).toString("base64"));
  assert.equal(out.type, "image/jpeg");
  assert.deepEqual([...out.bytes], [255, 216, 255]);
  assert.equal(dataUrlBytes("nope"), null);
});

test("generator: POST /scene/{game}, and its errors", async () => {
  const calls = [];
  const ok = new GeneratorClient({ baseUrl: "https://g.example/", licence: "", fetchImpl: async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, json: async () => ({ walls: [], meta: { width: 10 } }) };
  } });
  const r = await ok.scene("opendelve", { shareCode: code, gridPx: 100 });
  assert.equal(r.meta.width, 10);
  assert.equal(calls[0].url, "https://g.example/scene/opendelve");
  assert.equal(calls[0].init.method, "POST");
  assert.equal(JSON.parse(calls[0].init.body).shareCode, code);
  const bad = new GeneratorClient({ baseUrl: "https://g.example", fetchImpl: async () => ({ ok: false, status: 422, statusText: "x", json: async () => ({ error: "game_save", detail: "this is a OpenDorf save" }) }) });
  await assert.rejects(bad.scene("opendorf", {}), (e) => e instanceof GeneratorError && e.code === "game_save" && /OpenDorf/.test(e.detail));
  const big = new GeneratorClient({ baseUrl: "https://g.example", fetchImpl: async () => ({ ok: false, status: 413, json: async () => ({ error: "too_big", detail: "x" }) }) });
  await assert.rejects(big.scene("opendorf", {}), (e) => e.code === "too_big");
  const down = new GeneratorClient({ baseUrl: "https://g.example", fetchImpl: async () => { throw new Error("refused"); } });
  await assert.rejects(down.scene("opendorf", {}), (e) => e.code === "down");
});
