// From the generator's reply to Foundry documents. Pure functions: Foundry's constants are passed
// in, so they run (and are unit-tested) outside Foundry.

import { metresToUnits } from "./scale.mjs";

export const MODULE_ID = "ofm-map-canvas";
export const FLAG_VERSION = 2;

/** Foundry v11+ values, used when CONST is not around (tests). */
export const DEFAULT_CONSTS = {
  WALL_SENSE_TYPES: { NONE: 0, LIMITED: 10, NORMAL: 20 },
  WALL_MOVEMENT_TYPES: { NONE: 0, NORMAL: 20 },
  WALL_DOOR_TYPES: { NONE: 0, DOOR: 1 },
  OCCLUSION_MODES: { NONE: 0, FADE: 1 }
};

function wallKind(w) {
  if (w.kind) return w.kind;
  if (w.door) return "door";
  return "wall";
}

/**
 * Wall documents. `include` picks the kinds (walls = edge/wall/window/fence, doors = door);
 * `offset` moves them by the scene's padding.
 */
export function wallDocs(walls, { offset = { x: 0, y: 0 }, include = { walls: true, doors: true }, consts = DEFAULT_CONSTS } = {}) {
  const S = consts.WALL_SENSE_TYPES, M = consts.WALL_MOVEMENT_TYPES, D = consts.WALL_DOOR_TYPES;
  const kinds = {
    edge: { move: M.NORMAL, sight: S.NORMAL, light: S.NORMAL, sound: S.NORMAL, door: D.NONE },
    wall: { move: M.NORMAL, sight: S.NORMAL, light: S.NORMAL, sound: S.NORMAL, door: D.NONE },
    door: { move: M.NORMAL, sight: S.NORMAL, light: S.NORMAL, sound: S.NORMAL, door: D.DOOR },
    window: { move: M.NORMAL, sight: S.NONE, light: S.NONE, sound: S.LIMITED, door: D.NONE },
    fence: { move: M.NORMAL, sight: S.LIMITED, light: S.LIMITED, sound: S.NONE, door: D.NONE },
    // water's edge (scenes from our games): stops feet, not eyes or light
    water: { move: M.NORMAL, sight: S.NONE, light: S.NONE, sound: S.NONE, door: D.NONE }
  };
  const out = [];
  for (const w of walls ?? []) {
    const c = w?.c;
    if (!Array.isArray(c) || c.length !== 4 || !c.every(Number.isFinite)) continue;
    const kind = wallKind(w);
    if (kind === "door" ? !include.doors : !include.walls) continue;
    if (c[0] === c[2] && c[1] === c[3]) continue;
    const base = kinds[kind] ?? kinds.wall;
    out.push({
      c: [c[0] + offset.x, c[1] + offset.y, c[2] + offset.x, c[3] + offset.y],
      ...base,
      flags: { [MODULE_ID]: { generated: true, kind } }
    });
  }
  return out;
}

/** Light documents, their radii (metres from the generator) in the scene's units. */
export function lightDocs(lights, { offset = { x: 0, y: 0 }, units = "ft" } = {}) {
  const out = [];
  for (const l of lights ?? []) {
    if (!Number.isFinite(l?.x) || !Number.isFinite(l?.y)) continue;
    let bright, dim;
    if (Number.isFinite(l.bright_m) || Number.isFinite(l.radius_m)) {
      const b = Number.isFinite(l.bright_m) ? l.bright_m : l.radius_m;
      const d = Number.isFinite(l.dim_m) ? l.dim_m : 2 * b;
      bright = round1(metresToUnits(b, units));
      dim = round1(metresToUnits(d, units));
    } else {
      bright = Number(l.config?.bright ?? 10);
      dim = Number(l.config?.dim ?? 20);
    }
    const config = { bright, dim, alpha: 0.35, animation: { type: "torch", speed: 2, intensity: 2 } };
    if (l.color && /^#?[0-9a-f]{6}$/i.test(l.color)) config.color = l.color.startsWith("#") ? l.color : `#${l.color}`;
    out.push({ x: l.x + offset.x, y: l.y + offset.y, walls: true, config, flags: { [MODULE_ID]: { generated: true } } });
  }
  return out;
}

/** Overhead tree tiles, when the GM asked for tiles and there is an image for them. */
export function treeTileDocs(trees, { offset = { x: 0, y: 0 }, img, elevation = 20, consts = DEFAULT_CONSTS, minPx = 8 } = {}) {
  if (!img) return [];
  const out = [];
  for (const t of trees ?? []) {
    const s = Number(t?.size_px);
    if (!Number.isFinite(t?.x) || !Number.isFinite(t?.y) || !(s >= minPx)) continue;
    out.push({
      texture: { src: img },
      x: Math.round(t.x - s / 2 + offset.x),
      y: Math.round(t.y - s / 2 + offset.y),
      width: Math.round(s),
      height: Math.round(s),
      elevation,
      occlusion: { mode: consts.OCCLUSION_MODES.FADE, alpha: 0.25 },
      flags: { [MODULE_ID]: { generated: true, kind: "tree" } }
    });
  }
  return out;
}

/**
 * What a generated scene remembers: where it came from and how it was made. No licence keys.
 * `flags.ofm` is kept for ofm-shared-world and ofm-items (they read world and bbox there).
 */
export function sceneFlags(p) {
  const record = {
    version: FLAG_VERSION,
    world: p.world,
    worldName: p.worldName ?? p.world,
    place: p.place ?? null,
    bbox: p.bbox.map(Number),
    center: p.center ?? null,
    zoom: p.zoom ?? null,
    preset: p.spec.preset ?? "custom",
    cols: p.spec.cols,
    rows: p.spec.rows,
    distance: p.spec.distance,
    units: p.spec.units,
    gridPx: p.gridPx,
    width: p.width,
    height: p.height,
    metresPerPixel: p.metresPerPixel,
    renderMode: p.renderMode,
    layers: { ...p.layers },
    atDate: p.atDate ?? null,
    generator: p.generator ?? null,
    generatedAt: p.generatedAt ?? new Date().toISOString(),
    counts: p.counts ?? null,
    notes: p.notes ?? []
  };
  return {
    [MODULE_ID]: record,
    ofm: { world: record.world, bbox: record.bbox, atDate: record.atDate }
  };
}

/** The scene's own fields. */
export function sceneBaseData({ name, width, height, gridPx, spec, padding = 0.1, background, flags, gridType = 1, backgroundColor = "#000000" }) {
  const data = {
    width,
    height,
    padding,
    backgroundColor,
    grid: { type: gridType, size: gridPx, distance: spec.distance, units: spec.units, color: "#000000", alpha: 0.2 },
    tokenVision: true,
    flags
  };
  if (name) data.name = name;
  if (background) data.background = { src: background };
  return data;
}

/** Read a scene's record (v2 flags, or what the old module left). */
export function readSceneRecord(flags) {
  const f = flags ?? {};
  const rec = f[MODULE_ID];
  if (rec?.world && Array.isArray(rec.bbox)) return { ...rec, legacy: false };
  const old = f.ofm ?? {};
  const world = old.world ?? f.ofmWorld ?? null;
  const bbox = old.bbox ?? f.ofmBbox ?? null;
  if (!world || !Array.isArray(bbox)) return null;
  const args = old.renderArgs ?? f.renderArgs ?? [];
  return {
    version: 1, legacy: true, world, worldName: world, bbox: bbox.map(Number),
    width: args[3] ?? null, height: args[4] ?? null, zoom: args[6] ?? null,
    renderMode: args[8] ?? "draw", layers: { walls: true, doors: true, lights: true, tiles: false }
  };
}

/** Split an array in chunks (createEmbeddedDocuments with thousands of walls). */
export function chunks(list, size = 500) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** A file-name-safe slug for the background image. */
export function fileSlug(name) {
  const s = String(name ?? "scene").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return s || "scene";
}

function round1(v) {
  return Math.round(v * 10) / 10;
}
