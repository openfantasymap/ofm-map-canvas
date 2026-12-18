// Unit tests for the module's pure parts. Run: node --test test/ (Node 18+).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { filterWorlds, groupOf, groupWorlds, isTimedStyle, parseCatalogue, styleUrl } from "../scripts/catalogue.mjs";
import {
  bboxAround, bboxMetres, describeFrame, formatMetres, mapMetresPerPixel, presetSpec, sceneMetresPerPixel,
  scenePixels, snapBbox, unitMetres, zoomToFit
} from "../scripts/scale.mjs";
import {
  DEFAULT_CONSTS, MODULE_ID, chunks, fileSlug, lightDocs, readSceneRecord, sceneBaseData, sceneFlags, treeTileDocs, wallDocs
} from "../scripts/scene-data.mjs";
import { GeneratorClient, GeneratorError, bboxParam, classify, layersParam, parseNominatim, parseWorldSearch } from "../scripts/generator.mjs";
import { cameraFor, isLegacyFilter, ohmDateFilter, styleFor, timedTransform } from "../scripts/map-styles.mjs";

const timelines = JSON.parse(readFileSync(new URL("./fixtures/timelines.json", import.meta.url)));
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);

/* ---------------------------------------------------------------- catalogue */

test("catalogue: the live file parses, de-duplicated and sorted", () => {
  const worlds = parseCatalogue(timelines);
  const slugs = worlds.map((w) => w.slug);
  assert.equal(new Set(slugs).size, slugs.length, "no duplicate slugs");
  assert.ok(worlds.length >= 30 && worlds.length < timelines.length);
  for (const s of ["toril", "barovia2", "rock_of_bral_upper", "doskvol", "sta"]) assert.ok(slugs.includes(s), s);
  const names = worlds.map((w) => w.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
  // the richest duplicate wins: toril_2 has tags, the plain 'toril' entries keep their own slug
  const sta = worlds.find((w) => w.slug === "sta");
  assert.ok(sta.tags.includes("Star Trek"));
  // percent-encoded slugs are decoded
  assert.ok(slugs.includes("sta-wolf 359"));
  // unnamed test worlds (numeric slugs without tags) are dropped
  assert.ok(!slugs.some((s) => /^\d{10,}$/.test(s)));
});

test("catalogue: groups", () => {
  assert.equal(groupOf({ tags: ["Star Trek"], name: "x" }), "scifi");
  assert.equal(groupOf({ tags: ["d&d", "bral", "scifi"] }), "scifi");
  assert.equal(groupOf({ name: "Toril" }), "fantasy");
  assert.equal(groupOf({ name: "Sol", mode: "orbitals" }), "space");
  const groups = groupWorlds(parseCatalogue(timelines));
  assert.deepEqual(groups.map((g) => g.id), ["fantasy", "scifi", "real"]);
  assert.deepEqual(groups.at(-1).worlds.map((w) => w.slug), ["osm", "ohm"]);
  const withSpace = groupWorlds(parseCatalogue(timelines), { includeSpace: true });
  assert.ok(withSpace.some((g) => g.id === "space"));
});

test("catalogue: filter, odd input, style urls", () => {
  const worlds = parseCatalogue(timelines);
  assert.ok(filterWorlds(worlds, "trek").every((w) => /trek/i.test(w.name + w.tags.join())));
  assert.ok(filterWorlds(worlds, "TORIL").some((w) => w.slug === "toril"));
  assert.equal(filterWorlds(worlds, "").length, worlds.length);
  assert.deepEqual(parseCatalogue(null), []);
  assert.equal(parseCatalogue({ a: { url: "/x", name: "X" } })[0].slug, "x");
  assert.equal(parseCatalogue([{ url: "/h", name: "H", visible: false }]).length, 0);
  assert.equal(styleUrl("toril"), "https://static.fantasymaps.org/toril/map.json");
  assert.equal(isTimedStyle({ metadata: { ofm: { timed: [{ layer: "x" }] } } }), true);
  assert.equal(isTimedStyle({ metadata: {} }), false);
});

/* ---------------------------------------------------------------- scale */

test("scale: presets and real size", () => {
  const enc = presetSpec("encounter", "ft");
  assert.deepEqual(enc, { preset: "encounter", cols: 30, rows: 20, distance: 5, units: "ft" });
  assert.equal(presetSpec("region", "m").units, "km");
  assert.equal(presetSpec("nope").preset, "encounter");
  const b = bboxAround({ lng: 11.34, lat: 44.49 }, enc);
  const m = bboxMetres(b);
  close(m.width, 30 * 5 * 0.3048, 0.01);
  close(m.height, 20 * 5 * 0.3048, 0.01);
  assert.equal(unitMetres("mi"), 1609.344);
});

test("scale: pixels, limits and metres per pixel", () => {
  const enc = presetSpec("encounter");
  assert.deepEqual(scenePixels(enc, 100), { width: 3000, height: 2000, gridPx: 100, ok: true, shrunk: false });
  const big = { cols: 300, rows: 200, distance: 5, units: "ft" };
  const p = scenePixels(big, 100);
  assert.equal(p.gridPx, 54); assert.ok(p.ok && p.shrunk && p.width <= 16384);
  assert.equal(scenePixels({ cols: 400, rows: 10, distance: 5, units: "ft" }, 100).ok, false);
  close(sceneMetresPerPixel(enc, 100), 0.01524);
  const d = describeFrame(enc, 100);
  assert.equal(d.width, 3000); close(d.metresW, 45.72, 1e-9);
});

test("scale: snapping keeps the anchor corner and whole squares", () => {
  const spec = presetSpec("encounter");
  const b = bboxAround({ lng: 0, lat: 0 }, spec);
  const grown = [b[0], b[1] - (b[3] - b[1]) * 0.26, b[2] + (b[2] - b[0]) * 0.51, b[3]];
  const s = snapBbox(grown, spec, "nw");
  assert.equal(s.spec.cols, 45); assert.equal(s.spec.rows, 25);
  assert.equal(s.bbox[0], grown[0]); assert.equal(s.bbox[3], grown[3]);
  const s2 = snapBbox(grown, spec, "se");
  assert.equal(s2.bbox[2], grown[2]); assert.equal(s2.bbox[1], grown[1]);
  assert.equal(snapBbox([0, 0, 1e-9, 1e-9], spec).spec.cols, 1);
});

test("scale: map maths", () => {
  close(mapMetresPerPixel(0, 0), 78271.51696, 1e-6);
  close(mapMetresPerPixel(60, 1), 78271.51696 / 4, 1e-6);
  const z = zoomToFit(1000, 0, 500);
  close(mapMetresPerPixel(0, z), 2, 1e-9);
  assert.equal(formatMetres(45.72), "45.7 m");
  assert.equal(formatMetres(1500), "1.5 km");
  assert.equal(formatMetres(64374), "64 km");
});

/* ---------------------------------------------------------------- scene data */

const reply = {
  walls: [
    { c: [0, 0, 100, 0], kind: "edge" },
    { c: [10, 10, 20, 10], kind: "wall" },
    { c: [20, 10, 25, 10], kind: "door", door: 1 },
    { c: [25, 10, 30, 10], kind: "window" },
    { c: [0, 50, 40, 50], kind: "fence" },
    { c: [5, 5, 5, 5], kind: "wall" },
    { c: [1, 2, 3] },
    { c: [1, 1, 2, 2], door: 1 }
  ],
  lights: [{ x: 10, y: 20, radius_m: 3, bright_m: 3, dim_m: 6, color: "ffaa00" }, { x: 1, y: 1, config: { bright: 7, dim: 14 } }, { x: "a" }],
  trees: [{ x: 50, y: 50, size_px: 40 }, { x: 1, y: 1, size_px: 2 }]
};

test("scene data: walls by kind, offset, switches", () => {
  const all = wallDocs(reply.walls, { offset: { x: 100, y: 50 } });
  assert.equal(all.length, 6);
  assert.deepEqual(all[0].c, [100, 50, 200, 50]);
  const S = DEFAULT_CONSTS.WALL_SENSE_TYPES;
  const byKind = Object.fromEntries(all.map((w) => [w.flags[MODULE_ID].kind, w]));
  assert.equal(byKind.door.door, 1);
  assert.equal(byKind.window.sight, S.NONE);
  assert.equal(byKind.window.move, DEFAULT_CONSTS.WALL_MOVEMENT_TYPES.NORMAL);
  assert.equal(byKind.fence.sight, S.LIMITED);
  assert.ok(all.every((w) => w.flags[MODULE_ID].generated));
  assert.equal(wallDocs(reply.walls, { include: { walls: false, doors: true } }).length, 2);
  assert.equal(wallDocs(reply.walls, { include: { walls: true, doors: false } }).length, 4);
});

test("scene data: lights in the scene's units", () => {
  const ft = lightDocs(reply.lights, { units: "ft", offset: { x: 5, y: 5 } });
  assert.equal(ft.length, 2);
  assert.equal(ft[0].config.bright, 9.8); assert.equal(ft[0].config.dim, 19.7);
  assert.equal(ft[0].config.color, "#ffaa00");
  assert.deepEqual([ft[0].x, ft[0].y], [15, 25]);
  assert.equal(ft[1].config.bright, 7); // legacy reply
  assert.equal(lightDocs(reply.lights, { units: "m" })[0].config.dim, 6);
});

test("scene data: tree tiles only with an image", () => {
  assert.deepEqual(treeTileDocs(reply.trees, {}), []);
  const t = treeTileDocs(reply.trees, { img: "tree.webp", offset: { x: 10, y: 0 } });
  assert.equal(t.length, 1);
  assert.deepEqual([t[0].x, t[0].y, t[0].width], [40, 30, 40]);
  assert.equal(t[0].occlusion.mode, DEFAULT_CONSTS.OCCLUSION_MODES.FADE);
  assert.ok(!("overhead" in t[0]), "no v12-deprecated overhead field");
});

test("scene data: flags record the source, without keys", () => {
  const spec = presetSpec("encounter");
  const f = sceneFlags({ world: "toril", worldName: "Toril", place: "Waterdeep", bbox: [1, 2, 3, 4], spec, gridPx: 100, width: 3000, height: 2000, metresPerPixel: 0.015, renderMode: "draw", layers: { walls: true, doors: false, lights: true, tiles: false } });
  assert.equal(f[MODULE_ID].world, "toril");
  assert.equal(f[MODULE_ID].cols, 30);
  assert.deepEqual(f.ofm, { world: "toril", bbox: [1, 2, 3, 4], atDate: null });
  assert.ok(!JSON.stringify(f).includes("licen"));
  assert.deepEqual(readSceneRecord(f).bbox, [1, 2, 3, 4]);
  assert.equal(readSceneRecord(f).legacy, false);
  // a 1.x scene
  const legacy = readSceneRecord({ ofm: { world: "barovia", bbox: ["1", "2", "3", "4"], license: "secret", renderArgs: ["id", "n", "barovia", 2400, 1600, [1, 2, 3, 4], 19, "secret", "draw", false] } });
  assert.equal(legacy.legacy, true); assert.equal(legacy.width, 2400); assert.deepEqual(legacy.bbox, [1, 2, 3, 4]);
  assert.equal(readSceneRecord({}), null);
  const base = sceneBaseData({ name: "X", width: 3000, height: 2000, gridPx: 100, spec, padding: 0.1, background: "a.jpg", flags: f });
  assert.deepEqual(base.grid, { type: 1, size: 100, distance: 5, units: "ft", color: "#000000", alpha: 0.2 });
  assert.equal(base.background.src, "a.jpg");
  assert.ok(!("name" in sceneBaseData({ width: 1, height: 1, gridPx: 1, spec, flags: {} })));
});

test("scene data: helpers", () => {
  assert.deepEqual(chunks([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.equal(fileSlug("Città di Waterdeep (Toril)!"), "citta-di-waterdeep-toril");
  assert.equal(fileSlug("***"), "scene");
});

/* ---------------------------------------------------------------- generator client */

function fakeFetch(handler) {
  const calls = [];
  const f = async (url, init) => { calls.push(url); return handler(url, init); };
  f.calls = calls;
  return f;
}
const json = (status, body) => ({ ok: status < 400, status, statusText: "", json: async () => body, blob: async () => new Blob(["x"]), headers: { get: () => "" } });

test("generator: urls carry the bbox, sizes, layers and the key", async () => {
  const f = fakeFetch(() => json(200, { walls: [] }));
  const c = new GeneratorClient({ baseUrl: "https://g.example/", licence: "K", fetchImpl: f });
  await c.vectors({ world: "rock_of_bral_upper", bbox: [1, 2, 3, 4], width: 3000.4, height: 2000, zoom: 18.123, layers: layersParam({ walls: true, doors: false, lights: true, tiles: true }) });
  const u = new URL(f.calls[0]);
  assert.equal(u.origin + u.pathname, "https://g.example/vectors/rock_of_bral_upper");
  assert.equal(u.searchParams.get("bbox"), "[1.0000000,2.0000000,3.0000000,4.0000000]");
  assert.equal(u.searchParams.get("width"), "3000");
  assert.equal(u.searchParams.get("layers"), "edges,walls,lights,trees");
  assert.equal(u.searchParams.get("key"), "K");
  assert.equal(bboxParam([0.1, 0.2, 0.3, 0.4]), "[0.1000000,0.2000000,0.3000000,0.4000000]");
});

test("generator: errors are classified", async () => {
  assert.equal(classify(403), "licence");
  assert.equal(classify(413), "too_big");
  assert.equal(classify(503), "upstream");
  assert.equal(classify(500), "server");
  const cases = [
    [() => json(403, { error: "licence_required", detail: "needs a key" }), "licence"],
    [() => json(404, { error: "unknown_world", detail: "no" }), "not_found"],
    [() => json(413, { error: "too_big", detail: "big" }), "too_big"],
    [() => json(503, { error: "upstream_busy", detail: "busy" }), "upstream"],
    [() => { throw new TypeError("Failed to fetch"); }, "down"]
  ];
  for (const [h, code] of cases) {
    const c = new GeneratorClient({ baseUrl: "https://dead.example", fetchImpl: fakeFetch(h) });
    await assert.rejects(c.vectors({ world: "w", bbox: [0, 0, 1, 1], width: 10, height: 10 }), (e) => e instanceof GeneratorError && e.code === code);
  }
  const slow = new GeneratorClient({ fetchImpl: (u, { signal }) => new Promise((_, rej) => signal.addEventListener("abort", () => rej(new Error("aborted")))), timeoutMs: 20 });
  await assert.rejects(slow.health({ timeoutMs: 20 }), (e) => e.code === "timeout");
});

test("generator: search replies", () => {
  const n = parseNominatim([{ name: "Bologna", display_name: "Bologna, Emilia-Romagna, Italia", lat: "44.49", lon: "11.34", boundingbox: ["44.42", "44.55", "11.22", "11.43"], type: "city" }, { lat: "x" }]);
  assert.equal(n.length, 1);
  assert.deepEqual(n[0].bbox, [11.22, 44.42, 11.43, 44.55]);
  const w = parseWorldSearch({ results: [{ name: "Waterdeep", layer: "cities", kind: "city", lon: -76.7, lat: 43.6 }, { name: "", lon: 1, lat: 1 }] });
  assert.equal(w.length, 1); assert.equal(w[0].label, "Waterdeep · city · cities");
});

/* ---------------------------------------------------------------- styles */

test("styles: worlds, real maps, dates", () => {
  assert.equal(styleFor("toril"), "https://static.fantasymaps.org/toril/map.json");
  assert.match(styleFor("osm"), /openfreemap/);
  assert.match(styleFor("osm", { maptilerKey: "abc" }), /maptiler.*key=abc/);
  assert.match(styleFor("ohm"), /openhistoricalmap/);
  const t = timedTransform(1300);
  assert.equal(t("https://static.fantasymaps.org/w/l/1/2/3.pbf").url, "https://static.fantasymaps.org/w/l/1/2/3.pbf?atDate=1300");
  assert.equal(t("https://static.fantasymaps.org/w/map.json").url, "https://static.fantasymaps.org/w/map.json");
  assert.equal(timedTransform(null)("https://static.fantasymaps.org/a.pbf").url, "https://static.fantasymaps.org/a.pbf");
  assert.equal(isLegacyFilter(["==", "class", "x"]), true);
  assert.equal(isLegacyFilter(["==", ["get", "class"], "x"]), false);
  assert.equal(isLegacyFilter(["all", ["==", "a", 1], ["has", "b"]]), true);
  const legacy = ohmDateFilter(["==", "class", "x"], 1500);
  assert.equal(legacy[0], "all"); assert.ok(isLegacyFilter(legacy));
  const expr = ohmDateFilter(["==", ["get", "class"], "x"], 1500);
  assert.equal(JSON.stringify(expr).includes('["get","start_decdate"]'), true);
  const cam = cameraFor([0, -1, 2, 1], 512);
  close(cam.zoom, Math.log2(512 * 360 / (2 * 512)), 1e-9); close(cam.center[1], 0, 1e-9);
});
