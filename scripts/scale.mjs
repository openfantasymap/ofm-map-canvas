// Scale maths for the frame: squares, pixels, metres. Pure functions (unit-tested).
//
// The worlds are drawn on a sphere the size of the Earth (lon/lat degrees), so a frame's real
// size comes from its span in degrees and its latitude. The map shows Web Mercator; over a
// scene-sized frame Mercator and the generator's linear lon/lat mapping agree.

export const M_PER_DEG_LAT = 110574;
export const M_PER_DEG_LON_EQ = 111320;
/** MapLibre's 512-px tiles: metres per pixel at zoom 0 on the equator. */
export const MPP_Z0 = 78271.51696;

export const UNITS = {
  ft: { metres: 0.3048, label: "ft" },
  m: { metres: 1, label: "m" },
  yd: { metres: 0.9144, label: "yd" },
  km: { metres: 1000, label: "km" },
  mi: { metres: 1609.344, label: "mi" }
};

/** Frame presets: squares across and down, and how much one square is. */
export const PRESETS = {
  encounter: { cols: 30, rows: 20, distance: { ft: 5, m: 1.5 } },
  building: { cols: 40, rows: 30, distance: { ft: 5, m: 1.5 } },
  town: { cols: 40, rows: 30, distance: { ft: 25, m: 10 } },
  region: { cols: 40, rows: 30, distance: { ft: 1, m: 2 }, units: { ft: "mi", m: "km" } }
};

export const LIMITS = { maxSide: 16384, minGridPx: 50, maxSquares: 400 };

export function unitMetres(units) {
  return UNITS[units]?.metres ?? 1;
}

/** Metres per screen pixel on the map at this latitude and zoom. */
export function mapMetresPerPixel(lat, zoom) {
  return MPP_Z0 * Math.cos((lat * Math.PI) / 180) / 2 ** zoom;
}

/** Metres covered by a degree of longitude at a latitude. */
export function metresPerDegLon(lat) {
  return M_PER_DEG_LON_EQ * Math.max(Math.cos((lat * Math.PI) / 180), 1e-6);
}

/** A preset turned into a frame spec in the given units system ("ft" or "m"). */
export function presetSpec(name, system = "ft") {
  const p = PRESETS[name] ?? PRESETS.encounter;
  const sys = system === "m" ? "m" : "ft";
  return {
    preset: name in PRESETS ? name : "encounter",
    cols: p.cols,
    rows: p.rows,
    distance: p.distance[sys],
    units: p.units?.[sys] ?? sys
  };
}

/** The real size (metres) of a frame of cols×rows squares of `distance` `units` each. */
export function frameMetres({ cols, rows, distance, units }) {
  const m = distance * unitMetres(units);
  return { width: cols * m, height: rows * m };
}

/** bbox [w,s,e,n] of a frame centred on (lng, lat). */
export function bboxAround(center, spec) {
  const { width, height } = frameMetres(spec);
  const dlon = width / metresPerDegLon(center.lat) / 2;
  const dlat = height / M_PER_DEG_LAT / 2;
  return [center.lng - dlon, center.lat - dlat, center.lng + dlon, center.lat + dlat];
}

/** The real size (metres) of a bbox. */
export function bboxMetres(bbox) {
  const [w, s, e, n] = bbox;
  const lat = (s + n) / 2;
  return { width: (e - w) * metresPerDegLon(lat), height: (n - s) * M_PER_DEG_LAT };
}

export function bboxCenter(bbox) {
  return { lng: (bbox[0] + bbox[2]) / 2, lat: (bbox[1] + bbox[3]) / 2 };
}

/**
 * A bbox resized by the GM (dragging a corner) snapped to whole squares, keeping the anchor
 * corner fixed. Returns the new spec (cols, rows) and the snapped bbox.
 */
export function snapBbox(bbox, spec, anchor = "nw") {
  const m = spec.distance * unitMetres(spec.units);
  const size = bboxMetres(bbox);
  const cols = clamp(Math.round(size.width / m), 1, LIMITS.maxSquares);
  const rows = clamp(Math.round(size.height / m), 1, LIMITS.maxSquares);
  const lat = (bbox[1] + bbox[3]) / 2;
  const dlon = (cols * m) / metresPerDegLon(lat);
  const dlat = (rows * m) / M_PER_DEG_LAT;
  let [w, s, e, n] = bbox;
  if (anchor.includes("w")) e = w + dlon; else w = e - dlon;
  if (anchor.includes("n")) s = n - dlat; else n = s + dlat;
  return { spec: { ...spec, cols, rows }, bbox: [w, s, e, n] };
}

/**
 * Scene size in pixels for a spec and a grid size, shrinking the grid (down to minGridPx) when
 * the scene would pass the side limit. `ok` is false when even that is too big.
 */
export function scenePixels(spec, gridPx = 100, limits = LIMITS) {
  let grid = Math.round(gridPx);
  const maxSquares = Math.max(spec.cols, spec.rows);
  if (maxSquares * grid > limits.maxSide) grid = Math.floor(limits.maxSide / maxSquares);
  const ok = grid >= limits.minGridPx;
  grid = Math.max(grid, limits.minGridPx);
  return { width: spec.cols * grid, height: spec.rows * grid, gridPx: grid, ok, shrunk: grid !== Math.round(gridPx) };
}

/** Metres per scene pixel. */
export function sceneMetresPerPixel(spec, gridPx) {
  return (spec.distance * unitMetres(spec.units)) / gridPx;
}

/** A metres value in the scene's units (for light radii and the like). */
export function metresToUnits(metres, units) {
  return metres / unitMetres(units);
}

/** A short human summary: numbers only (the caller localises the words). */
export function describeFrame(spec, gridPx) {
  const px = scenePixels(spec, gridPx);
  const size = frameMetres(spec);
  return {
    cols: spec.cols, rows: spec.rows, width: px.width, height: px.height, gridPx: px.gridPx,
    metresW: size.width, metresH: size.height, distance: spec.distance, units: spec.units,
    ok: px.ok, shrunk: px.shrunk
  };
}

/** "45.7 m", "1.2 km" */
export function formatMetres(m) {
  if (m >= 10000) return `${(m / 1000).toFixed(0)} km`;
  if (m >= 1000) return `${(m / 1000).toFixed(1)} km`;
  if (m >= 100) return `${m.toFixed(0)} m`;
  return `${m.toFixed(1)} m`;
}

/** The zoom at which a frame of `metresWide` fills `screenPx` pixels of map. */
export function zoomToFit(metresWide, lat, screenPx) {
  const mpp = metresWide / Math.max(screenPx, 1);
  return Math.log2((MPP_Z0 * Math.cos((lat * Math.PI) / 180)) / mpp);
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
