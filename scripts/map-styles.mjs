// Map styles for the picker, date filtering, and the browser-side "as on the map" render.

import { STATIC_BASE, styleUrl } from "./catalogue.mjs";

export const OSM_FREE_STYLE = "https://tiles.openfreemap.org/styles/liberty";
export const OHM_STYLE = "https://www.openhistoricalmap.org/map-styles/main/main.json";

/** The style to show a world with. A MapTiler key, if the GM set one, gives MapTiler's streets. */
export function styleFor(slug, { maptilerKey = "", staticBase = STATIC_BASE } = {}) {
  if (slug === "osm") {
    return maptilerKey
      ? `https://api.maptiler.com/maps/streets-v2/style.json?key=${encodeURIComponent(maptilerKey)}`
      : OSM_FREE_STYLE;
  }
  if (slug === "ohm") return OHM_STYLE;
  return styleUrl(slug, staticBase);
}

/** Adds ?atDate= to a timed FantasyMaps world's tile requests. */
export function timedTransform(atDate, staticBase = STATIC_BASE) {
  return (url) => {
    if (atDate == null || atDate === "" || !String(url).startsWith(staticBase)) return { url };
    if (!/\.(mvt|pbf|geojson)(\?|$)/.test(url)) return { url };
    const sep = url.includes("?") ? "&" : "?";
    return { url: `${url}${sep}atDate=${encodeURIComponent(atDate)}` };
  };
}

const LEGACY_CMP = new Set(["==", "!=", "<", "<=", ">", ">="]);
const LEGACY_SET = new Set(["in", "!in", "has", "!has"]);

/** Is this a pre-expression ("legacy") filter? */
export function isLegacyFilter(f) {
  if (!Array.isArray(f) || !f.length) return false;
  const op = f[0];
  if (op === "all" || op === "any" || op === "none") return f.length > 1 && f.slice(1).every(isLegacyFilter);
  if (LEGACY_CMP.has(op) || LEGACY_SET.has(op)) return typeof f[1] === "string";
  return false;
}

/** OHM's features carry start_decdate / end_decdate: keep those alive at `year`. */
export function ohmDateFilter(filter, year) {
  const d = Number(year) + 0.5;
  if (filter == null || isLegacyFilter(filter)) {
    const date = ["all",
      ["any", ["!has", "start_decdate"], ["<=", "start_decdate", d]],
      ["any", ["!has", "end_decdate"], [">", "end_decdate", d]]];
    return filter == null ? date : ["all", filter, date];
  }
  const date = ["all",
    ["any", ["!", ["has", "start_decdate"]], ["<=", ["to-number", ["get", "start_decdate"]], d]],
    ["any", ["!", ["has", "end_decdate"]], [">", ["to-number", ["get", "end_decdate"]], d]]];
  return ["all", filter, date];
}

/** Apply the date to every vector layer of an OHM style shown in `map`. Original filters are kept. */
export function applyOhmDate(map, year, originals) {
  const style = map.getStyle?.();
  if (!style?.layers) return;
  for (const layer of style.layers) {
    if (!layer.source || layer.source !== "ohm" || !layer["source-layer"]) continue;
    if (!originals.has(layer.id)) originals.set(layer.id, layer.filter ?? null);
    try {
      map.setFilter(layer.id, year == null || year === "" ? originals.get(layer.id) : ohmDateFilter(originals.get(layer.id), year), { validate: false });
    } catch (_) { /* a layer the filter does not suit: leave it */ }
  }
}

/** Mercator helpers for the client render. */
export function mercY(lat) {
  const r = (lat * Math.PI) / 180;
  return Math.log(Math.tan(Math.PI / 4 + r / 2));
}
export function invMercY(y) {
  return ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;
}

/** The camera that shows exactly `bbox` in a cssW-wide map (MapLibre: 512 px tiles). */
export function cameraFor(bbox, cssW) {
  const [w, s, e, n] = bbox;
  const zoom = Math.log2((cssW * 360) / ((e - w) * 512));
  const lat = invMercY((mercY(s) + mercY(n)) / 2);
  return { center: [(w + e) / 2, lat], zoom };
}

/**
 * Render `bbox` with a MapLibre style in an off-screen map, `width`×`height` pixels (capped at
 * `maxSide`; Foundry stretches the background). Resolves to a Blob (webp, or png as a fallback).
 */
export async function renderStyleImage({ maplibregl, style, bbox, width, height, maxSide = 4096, transformRequest, atDateOhm = null, timeoutMs = 90000 }) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const outW = Math.round(width * scale), outH = Math.round(height * scale);
  const ratio = Math.max(1, Math.min(4, outW / 1600));
  const cssW = Math.round(outW / ratio), cssH = Math.round(outH / ratio);
  const holder = document.createElement("div");
  Object.assign(holder.style, { position: "fixed", left: "-20000px", top: "0", width: `${cssW}px`, height: `${cssH}px`, visibility: "hidden", pointerEvents: "none" });
  document.body.appendChild(holder);
  const cam = cameraFor(bbox, cssW);
  const map = new maplibregl.Map({
    container: holder, style, center: cam.center, zoom: cam.zoom, interactive: false,
    attributionControl: false, fadeDuration: 0, pixelRatio: ratio, preserveDrawingBuffer: true,
    transformRequest
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("The map took too long to draw.")), timeoutMs);
      map.once("style.load", () => {
        if (atDateOhm != null) applyOhmDate(map, atDateOhm, new Map());
      });
      map.once("idle", () => { clearTimeout(timer); resolve(); });
      map.on("error", (e) => { if (e?.error?.status >= 400 && /style/i.test(String(e?.error?.url ?? ""))) { clearTimeout(timer); reject(e.error); } });
    });
    const canvas = map.getCanvas();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
    if (blob) return { blob, ext: blob.type === "image/webp" ? "webp" : "png" };
    const png = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    return { blob: png, ext: "png" };
  } finally {
    map.remove();
    holder.remove();
  }
}
