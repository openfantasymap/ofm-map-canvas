// Scenes from our games in theripper93's 3D Canvas (module id "levels-3d-preview"): the `3d` block
// of an ofm-scene/1 description (docs/ofm-scene.md) turned into the flags 3D Canvas reads
// (docs/3d-canvas.md): model tiles, wall heights, light and level elevations, a camera.
// Pure: no Foundry here (what Foundry gives is passed in), so it runs and is tested outside it.
// Untested against the real module: built from its documentation and source, see the docs.

import { MODULE_ID } from "./scene-data.mjs";

export const CANVAS3D = "levels-3d-preview";
export const WALL_HEIGHT = "wall-height";
/** 3D Canvas's own see-through placeholder for model tiles (shipped with the module). */
export const BLANK = "modules/levels-3d-preview/assets/blank.webp";
/** Where models go in the Foundry data folder: ofm-scenes/<game>/<their path on the game's site>. */
export const MODEL_ROOT = "ofm-scenes";
export const MAX_MODELS = 20000;
const FACTOR = 1000; // 3D Canvas: one three.js unit is 1000 canvas pixels

/** Is 3D Canvas installed and on? */
export function canvas3dActive(game) {
  return Boolean(game?.modules?.get?.(CANVAS3D)?.active);
}

/** Whether this import goes 3D: the module is on, the setting allows it and the scene has a `3d` block. */
export function wants3d({ game, setting = true, desc }) {
  return setting !== false && canvas3dActive(game) && isThreeBlock(desc?.["3d"]);
}

export const isThreeBlock = (b) => Boolean(b) && typeof b === "object" && !Array.isArray(b);

// ---------------------------------------------------------------------------------- licences

/**
 * A model's licence, as one of the two we accept: "CC0-1.0" or "CC-BY-<version>", else null.
 * Share-alike, non-commercial and no-derivatives licences, bought art and anything unmarked are
 * refused.
 */
export function openLicence(raw) {
  const s = String(raw ?? "").trim().toUpperCase().replace(/[\s_]+/g, "-");
  if (/^CC-?(0|ZERO)(-1(\.0)?)?$/.test(s)) return "CC0-1.0";
  const by = /^CC-?BY(?:-(\d)(?:\.(\d))?)?$/.exec(s);
  if (by) return by[1] ? `CC-BY-${by[1]}.${by[2] ?? "0"}` : "CC-BY";
  return null;
}

/** What a model is licensed under, and its credit line: its own, or its `credit`'s in `credits`. */
export function modelLicence(m, credits = {}) {
  const c = typeof m?.credit === "string" ? credits?.[m.credit] : (m?.credit && typeof m.credit === "object" ? m.credit : null);
  const licence = openLicence(m?.licence ?? c?.licence);
  const text = clean(m?.creditText ?? c?.text ?? (typeof m?.credit === "string" && !credits?.[m.credit] ? m.credit : null), 400);
  return { licence, text, key: typeof m?.credit === "string" && credits?.[m.credit] ? m.credit : text };
}

// ---------------------------------------------------------------------------------- the block

const num = (v, d = 0) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : d);
const clean = (v, n = 200) => (v == null ? null : String(v).replace(/[\x00-\x1f\x7f]/g, " ").trim().slice(0, n) || null);

/** A model's path on the game's site: relative, no going up, plain characters. */
export function safeModelPath(src) {
  const s = String(src ?? "").trim().replace(/\\/g, "/").replace(/^\.\//, "");
  if (!s || /^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith("/") || s.length > 300) return null;
  const parts = s.split("/");
  if (parts.some((p) => !p || p === "." || p === ".." || !/^[A-Za-z0-9 _().,+-]+$/.test(p))) return null;
  if (!/\.(glb|gltf)$/i.test(s)) return null;
  return parts.join("/");
}

/**
 * The `3d` block, checked: { base, models, refused, credits (used ones), walls, levels, level,
 * camera }. Models without an open licence (or a credit line, for CC BY), outside the game's
 * site or not glTF are refused, with the reason.
 */
export function readThree(desc) {
  const b = desc?.["3d"];
  if (!isThreeBlock(b)) return null;
  let base = null;
  try {
    const u = new URL(String(b.base ?? ""));
    if (u.protocol === "https:") base = u.href.endsWith("/") ? u.href : `${u.href}/`;
  } catch (_) { /* no base: no models */ }
  const credits = isThreeBlock(b.credits) ? b.credits : {};
  const models = [];
  const refused = [];
  const used = new Map();
  for (const m of (Array.isArray(b.models) ? b.models : []).slice(0, MAX_MODELS)) {
    const path = safeModelPath(m?.src);
    const lic = modelLicence(m, credits);
    let why = null;
    if (!path) why = "path";
    else if (!base) why = "base";
    else if (!lic.licence) why = "licence";
    else if (lic.licence.startsWith("CC-BY") && !lic.text) why = "credit";
    else if (!Number.isFinite(Number(m.x)) || !Number.isFinite(Number(m.y))) why = "position";
    if (why) { refused.push({ src: String(m?.src ?? ""), why }); continue; }
    const scale = Array.isArray(m.scale) ? m.scale.slice(0, 3).map((v) => num(v, 1)) : [num(m.scale, 1), num(m.scale, 1), num(m.scale, 1)];
    while (scale.length < 3) scale.push(scale[0] ?? 1);
    const size = Array.isArray(m.size) && m.size.length === 3 && m.size.every((v) => Number(v) > 0) ? m.size.map(Number) : null;
    models.push({
      src: path, url: new URL(path, base).href, x: num(m.x), y: num(m.y), z: num(m.z), rot: num(m.rot), scale, size,
      level: Number.isInteger(m.level) ? m.level : null, name: clean(m.name ?? m.kind, 80), licence: lic.licence, credit: lic.text
    });
    if (!used.has(lic.key)) used.set(lic.key, { licence: lic.licence, text: lic.text, models: 0 });
    used.get(lic.key).models++;
  }
  const levels = (Array.isArray(b.levels) ? b.levels : []).filter((l) => Number.isInteger(l?.id)).map((l) => ({
    id: l.id, name: clean(l.name, 80), floor: num(l.floor), ceiling: l.ceiling == null ? null : num(l.ceiling), roof: l.roof == null ? null : num(l.roof)
  }));
  const walls = {};
  for (const [k, v] of Object.entries(isThreeBlock(b.walls) ? b.walls : {})) {
    if (Array.isArray(v) && v.length === 2 && v.every((x) => Number.isFinite(Number(x)))) walls[k] = [Number(v[0]), Number(v[1])];
    else if (Number.isFinite(Number(v)) && v !== null) walls[k] = [0, Number(v)];
  }
  const cam = b.camera;
  const camera = cam && Number.isFinite(Number(cam.x)) && Number.isFinite(Number(cam.y)) ? {
    x: num(cam.x), y: num(cam.y), z: num(cam.z, 5),
    target: Array.isArray(cam.target) ? [num(cam.target[0]), num(cam.target[1]), num(cam.target[2])] : null
  } : null;
  return {
    base, models, refused, credits: [...used.values()], walls, levels,
    level: Number.isInteger(b.level) ? b.level : null, camera
  };
}

/** A level's floor (grid units), or 0. */
export function floorOf(three, level) {
  if (level == null) level = three?.level;
  return three?.levels?.find((l) => l.id === level)?.floor ?? 0;
}

// ---------------------------------------------------------------------------------- units

/**
 * How lengths in grid units become Foundry's: canvas pixels (x, y, a tile's depth) and the
 * scene's distance units (elevation, wall heights), from the grid's pixels and distance.
 */
export function units({ gridPx, distance }) {
  return { px: (g) => g * gridPx, elev: (g) => round2(g * distance) };
}

const round2 = (v) => Math.round(v * 100) / 100;
const round1 = (v) => Math.round(v * 10) / 10;

// ---------------------------------------------------------------------------------- tiles

/**
 * The model's size in its own units, from its glTF (accessor bounds through the node tree), as
 * three.js's Box3.setFromObject finds it: [x, y (up), z], or null when it cannot be read.
 */
export function gltfBounds(json) {
  if (!json || !Array.isArray(json.nodes)) return null;
  const acc = json.accessors ?? [];
  const meshes = json.meshes ?? [];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const sceneIdx = json.scene ?? 0;
  const roots = json.scenes?.[sceneIdx]?.nodes ?? json.nodes.map((_, i) => i);
  const visit = (i, parent, depth) => {
    const n = json.nodes[i];
    if (!n || depth > 64) return;
    const m = mul(parent, nodeMatrix(n));
    if (Number.isInteger(n.mesh)) {
      for (const p of meshes[n.mesh]?.primitives ?? []) {
        const a = acc[p.attributes?.POSITION];
        if (!a?.min || !a?.max) continue;
        for (let c = 0; c < 8; c++) {
          const v = [c & 1 ? a.max[0] : a.min[0], c & 2 ? a.max[1] : a.min[1], c & 4 ? a.max[2] : a.min[2]];
          const w = apply(m, v);
          for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], w[k]); max[k] = Math.max(max[k], w[k]); }
        }
      }
    }
    for (const ch of n.children ?? []) visit(ch, m, depth + 1);
  };
  for (const r of roots) visit(r, IDENTITY, 0);
  if (!Number.isFinite(min[0])) return null;
  return { size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]], min, max };
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function nodeMatrix(n) {
  if (Array.isArray(n.matrix) && n.matrix.length === 16) return n.matrix.map(Number);
  const [tx, ty, tz] = n.translation ?? [0, 0, 0];
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale ?? [1, 1, 1];
  // column-major, as glTF
  return [
    (1 - 2 * (y * y + z * z)) * sx, (2 * (x * y + z * w)) * sx, (2 * (x * z - y * w)) * sx, 0,
    (2 * (x * y - z * w)) * sy, (1 - 2 * (x * x + z * z)) * sy, (2 * (y * z + x * w)) * sy, 0,
    (2 * (x * z + y * w)) * sz, (2 * (y * z - x * w)) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1
  ];
}
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function apply(m, [x, y, z]) {
  return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
}

/**
 * Tile documents showing the models. Each tile is centred where the model's origin stands, its
 * width and height the model's footprint (x and z) and its `depth` flag its height, so 3D Canvas
 * ("stretch", no auto-centre or auto-ground) draws the model at its own proportions, its origin
 * at the tile's centre, on the floor; `rotation` turns it clockwise seen from above.
 * @param models   readThree's models
 * @param paths    src → { path (in the data folder), bounds (gltfBounds) }
 */
export function modelTileDocs(models, paths, { gridPx, distance, offset = { x: 0, y: 0 }, three = null, levelsModule = false }) {
  const u = units({ gridPx, distance });
  const out = [];
  for (const m of models) {
    const file = paths.get(m.src);
    if (!file?.path) continue;
    const size = m.size ?? (file.bounds ? file.bounds.size.map((v, i) => v * m.scale[i]) : null);
    // flat models (a rug, a floor plate) have no height: they still get a pixel of it
    if (!size || !size.every((v) => Number.isFinite(v) && v >= 0) || !size.some((v) => v > 0)) continue;
    const w = Math.max(1, round1(u.px(size[0])));
    const h = Math.max(1, round1(u.px(size[2])));
    const cx = u.px(m.x) + offset.x, cy = u.px(m.y) + offset.y;
    const floor = floorOf(three, m.level);
    const doc = {
      texture: { src: BLANK },
      x: round1(cx - w / 2), y: round1(cy - h / 2), width: w, height: h,
      rotation: ((m.rot % 360) + 360) % 360,
      elevation: u.elev(floor + m.z),
      flags: {
        [CANVAS3D]: {
          model3d: file.path, depth: Math.max(1, round1(u.px(size[1]))), fillType: "stretch",
          autoCenter: false, autoGround: false, castShadow: true, collision: true, sight: true, enableAnim: false
        },
        [MODULE_ID]: { generated: true, kind: "model", src: m.src, licence: m.licence, credit: m.credit ?? null }
      }
    };
    if (levelsModule) {
      const top = ceilingOf(three, m.level);
      if (top != null) doc.flags.levels = { rangeTop: u.elev(top) };
    }
    out.push(doc);
  }
  return out;
}

function ceilingOf(three, level) {
  if (level == null) level = three?.level;
  const l = three?.levels?.find((x) => x.id === level);
  return l ? (l.roof ?? l.ceiling ?? null) : null;
}

// ---------------------------------------------------------------------------------- walls, lights

const k1 = (v) => Math.round(v * 10) / 10;
const ckey = (c) => c.map((v) => k1(v)).join(",");

/**
 * Wall heights (the Wall Height module's flags, which 3D Canvas for Foundry v12-v13 reads) for the
 * wall documents made from the generator's walls. Each document is matched to the description's
 * wall at the same place (in order, so walls of two levels on one line keep theirs); a wall's own
 * `bottom`/`top` win over its kind's in the block, then the level's ceiling, then 2 grid spaces.
 * Returns new documents; the ones passed in are left as they were.
 */
export function wallHeightDocs(docs, desc, three, { gridPx, distance, offset = { x: 0, y: 0 } }) {
  const u = units({ gridPx, distance });
  const queue = new Map();
  for (const w of desc?.walls ?? []) {
    if (!Array.isArray(w?.c) || w.c.length !== 4) continue;
    const key = ckey(w.c.map((v) => v * gridPx));
    if (!queue.has(key)) queue.set(key, []);
    queue.get(key).push(w);
  }
  return docs.map((d) => {
    const c = [d.c[0] - offset.x, d.c[1] - offset.y, d.c[2] - offset.x, d.c[3] - offset.y];
    const w = queue.get(ckey(c))?.shift() ?? null;
    const kind = d.flags?.[MODULE_ID]?.kind ?? "wall";
    const level = Number.isInteger(w?.level) ? w.level : three.level;
    const lv = three.levels.find((l) => l.id === level);
    const floor = lv?.floor ?? 0;
    const room = lv?.ceiling != null ? lv.ceiling - floor : null;
    const [kb, kt] = three.walls[kind] ?? three.walls.wall ?? [0, room ?? 2];
    const bottom = floor + (Number.isFinite(w?.bottom) ? w.bottom : kb);
    const top = floor + (Number.isFinite(w?.top) ? w.top : kt);
    return { ...d, flags: { ...d.flags, [WALL_HEIGHT]: { bottom: u.elev(bottom), top: u.elev(Math.max(top, bottom)) } } };
  });
}

/** Light documents raised to their height: `z` (grid units above the level's floor), else 1.5 m. */
export function lightElevationDocs(docs, desc, three, { gridPx, distance, metresPerUnit }) {
  const u = units({ gridPx, distance });
  const lights = desc?.lights ?? [];
  return docs.map((d, i) => {
    const l = lights[i];
    const level = Number.isInteger(l?.level) ? l.level : three.level;
    const z = Number.isFinite(l?.z) ? l.z : 1.5 / (metresPerUnit || 1.524);
    return { ...d, elevation: u.elev(floorOf(three, level) + z) };
  });
}

// ---------------------------------------------------------------------------------- the scene

/**
 * 3D Canvas's scene flags: open in 3D, the background as the ground, and where the camera starts
 * (three.js units: x = px / 1000, z = py / 1000, height = elevation in pixels / 1000).
 */
export function sceneFlags3d(three, { gridPx, width, height, offset = { x: 0, y: 0 } }) {
  const P = (g) => (g * gridPx) / FACTOR;
  const cols = width / gridPx, rows = height / gridPx;
  const cam = three.camera ?? { x: cols / 2, y: rows * 1.25, z: Math.max(cols, rows) * 0.7, target: [cols / 2, rows / 2, 0] };
  const t = cam.target ?? [cols / 2, rows / 2, 0];
  const floor = floorOf(three, three.level);
  const ox = offset.x / FACTOR, oy = offset.y / FACTOR;
  return {
    auto3d: true,
    renderBackground: true,
    initialPosition: {
      position: { x: round4(P(cam.x) + ox), y: round4(P(floor + cam.z)), z: round4(P(cam.y) + oy) },
      target: { x: round4(P(t[0]) + ox), y: round4(P(floor + t[2])), z: round4(P(t[1]) + oy) },
      firstPersonMode: false
    }
  };
}
const round4 = (v) => Math.round(v * 10000) / 10000;

/** The credits journal's page: who made the models, under which licence. */
export function creditsHtml(three, { title, game, esc = escHtml } = {}) {
  const lines = three.credits.map((c) => `<li>${esc(c.text ?? c.licence)} <em>(${esc(c.licence)}, ${c.models} ${c.models === 1 ? "model" : "models"})</em></li>`);
  const refused = three.refused.length
    ? `<p>${three.refused.length} ${three.refused.length === 1 ? "model was" : "models were"} left out: not under CC0 or CC BY, unmarked, or not on the game's site.</p>` : "";
  return `<h2>${esc(title ?? "Scene")}: 3D models</h2>`
    + `<p>The 3D models in this scene come from ${esc(game ?? "the game")} (${esc(three.base ?? "")}) and are used under these licences:</p>`
    + `<ul>${lines.join("")}</ul>${refused}`;
}

export function escHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// ---------------------------------------------------------------------------------- files

/** Where a model (or a file it uses) goes in the data folder. */
export function modelTarget(game, path) {
  const g = String(game ?? "game").toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "game";
  return `${MODEL_ROOT}/${g}/${path}`;
}

/**
 * Bytes as a Uint8Array over exactly their own range, whatever came in: a Uint8Array or Node
 * Buffer (which may sit at an offset in a shared, pooled ArrayBuffer), another typed array or
 * DataView, or an ArrayBuffer. Never copies, never reads past the bytes it was given.
 */
export function bytesView(x) {
  if (x instanceof Uint8Array) return x;
  if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  if (x instanceof ArrayBuffer || (typeof SharedArrayBuffer !== "undefined" && x instanceof SharedArrayBuffer)) return new Uint8Array(x);
  throw new TypeError("not bytes");
}

/** A glTF's JSON: from a .gltf's text or a .glb's first chunk; null when it is neither. */
export function gltfJson(bytes) {
  try {
    const b = bytesView(bytes);
    if (b.length >= 20 && b[0] === 0x67 && b[1] === 0x6c && b[2] === 0x54 && b[3] === 0x46) {
      const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
      const len = dv.getUint32(12, true);
      if (dv.getUint32(16, true) !== 0x4e4f534a || 20 + len > b.length) return null; // "JSON"
      return JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + len)));
    }
    return JSON.parse(new TextDecoder().decode(b));
  } catch (_) {
    return null;
  }
}

/** The files a glTF needs beside it (buffers, images), as paths relative to it; data: URIs skipped. */
export function gltfDependencies(json) {
  const out = [];
  for (const x of [...(json?.buffers ?? []), ...(json?.images ?? [])]) {
    const uri = x?.uri;
    if (typeof uri !== "string" || uri.startsWith("data:")) continue;
    let p;
    try { p = decodeURIComponent(uri); } catch (_) { p = uri; }
    if (/^[a-z][a-z0-9+.-]*:/i.test(p) || p.startsWith("/") || p.split("/").some((s) => s === ".." || s === "")) continue;
    if (!out.includes(p)) out.push(p);
  }
  return out;
}

/** A GLB's JSON and binary chunk, or a .gltf's JSON (bin null); null when it is neither. */
export function readGltf(bytes) {
  let b;
  try { b = bytesView(bytes); } catch (_) { return null; }
  const json = gltfJson(b);
  if (!json) return null;
  let bin = null;
  if (b.length >= 20 && b[0] === 0x67 && b[1] === 0x6c && b[2] === 0x54 && b[3] === 0x46) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const at = 20 + dv.getUint32(12, true);
    if (at + 8 <= b.length && dv.getUint32(at + 4, true) === 0x004e4942) bin = b.subarray(at + 8, at + 8 + dv.getUint32(at, true)); // "BIN"
  }
  return { json, bin };
}

const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", ktx2: "image/ktx2" };

/**
 * One self-contained GLB from a glTF and the files it uses (`files`: its relative URI → bytes):
 * every buffer and image goes into the binary chunk. Foundry uploads .glb but not .bin, and one
 * file per model is simpler to keep.
 */
export function packGlb({ json, bin }, files = new Map()) {
  const j = structuredClone(json);
  const parts = [];
  let length = 0;
  const push = (bytes) => {
    const at = length;
    parts.push(bytes);
    length += bytes.length;
    const pad = (4 - (length % 4)) % 4;
    if (pad) { parts.push(new Uint8Array(pad)); length += pad; }
    return at;
  };
  const bytesOf = (uri) => {
    if (uri.startsWith("data:")) {
      const comma = uri.indexOf(",");
      const raw = atob(uri.slice(comma + 1));
      const out = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
      return out;
    }
    let key = uri;
    try { key = decodeURIComponent(uri); } catch (_) { /* as is */ }
    const f = files.get(key) ?? files.get(uri);
    if (!f) throw new Error(`missing ${uri}`);
    return bytesView(f);
  };
  const base = (j.buffers ?? []).map((b) => push(b.uri == null ? (bin ? bytesView(bin) : new Uint8Array(b.byteLength ?? 0)) : bytesOf(b.uri)));
  for (const v of j.bufferViews ?? []) {
    v.byteOffset = (v.byteOffset ?? 0) + (base[v.buffer ?? 0] ?? 0);
    v.buffer = 0;
  }
  j.bufferViews ??= [];
  for (const img of j.images ?? []) {
    if (img.uri == null) continue;
    const data = bytesOf(img.uri);
    const type = img.uri.startsWith("data:") ? img.uri.slice(5, img.uri.indexOf(";")) : MIME[String(img.uri).split(".").pop().toLowerCase()] ?? "image/png";
    j.bufferViews.push({ buffer: 0, byteOffset: push(data), byteLength: data.length });
    img.bufferView = j.bufferViews.length - 1;
    img.mimeType = img.mimeType ?? type;
    delete img.uri;
  }
  j.buffers = length ? [{ byteLength: length }] : [];
  if (!j.bufferViews.length) delete j.bufferViews;
  let text = JSON.stringify(j);
  while (new TextEncoder().encode(text).length % 4) text += " ";
  const jb = new TextEncoder().encode(text);
  const total = 12 + 8 + jb.length + (length ? 8 + length : 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
  dv.setUint32(12, jb.length, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(jb, 20);
  if (length) {
    dv.setUint32(20 + jb.length, length, true); dv.setUint32(24 + jb.length, 0x004e4942, true);
    let at = 28 + jb.length;
    for (const p of parts) { out.set(p, at); at += p.length; }
  }
  return out;
}

/** Where a model's packed GLB goes: its path with .glb. */
export const glbPath = (path) => String(path).replace(/\.gltf$/i, ".glb");
