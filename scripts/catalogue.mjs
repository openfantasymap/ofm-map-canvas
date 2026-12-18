// The world catalogue: FantasyMaps' timelines.json, turned into the picker's list.
// Pure functions (no Foundry, no DOM) so they can be unit-tested with `node --test`.

export const CATALOGUE_URL = "https://static.fantasymaps.org/timelines.json";
export const STATIC_BASE = "https://static.fantasymaps.org";

const SCIFI_TAGS = [
  "scifi", "sci-fi", "science fiction", "star trek", "star trek adventures", "sta", "starfleet",
  "sw", "star wars", "coriolis", "alien", "dune", "arrakis", "blade runner", "cyberpunk",
  "cyberpunk 2077", "wh", "warhammer", "spelljammer", "fallout", "space"
];

/** The real-world maps the picker always offers, next to the catalogue's worlds. */
export const REAL_WORLDS = [
  {
    slug: "osm", name: "OpenStreetMap", group: "real", real: true, timed: false, tags: ["real", "osm"],
    base: { lng: 11.3426, lat: 44.4938, zoom: 16 },
    description: "The real world today, from OpenStreetMap.",
    copyright: "© OpenStreetMap contributors"
  },
  {
    slug: "ohm", name: "OpenHistoricalMap", group: "real", real: true, timed: true, tags: ["real", "history", "ohm"],
    date: 1500, base: { lng: 11.3426, lat: 44.4938, zoom: 14 },
    description: "The real world in the past, from OpenHistoricalMap. Pick a year.",
    copyright: "OpenHistoricalMap contributors"
  }
];

function slugOf(entry) {
  const raw = String(entry?.url ?? entry?.slug ?? entry?.id ?? "").trim();
  let s = raw.replace(/^https?:\/\/[^/]+/, "").replace(/^\/+/, "").replace(/\/+$/, "");
  try { s = decodeURIComponent(s); } catch (_) { /* keep it */ }
  return s;
}

function lower(list) {
  return (Array.isArray(list) ? list : []).map((t) => String(t).toLowerCase());
}

/** fantasy | scifi | space (star systems: overview only) */
export function groupOf(entry) {
  if (entry.mode === "orbitals") return "space";
  const tags = lower(entry.tags);
  const name = String(entry.name ?? "").toLowerCase();
  if (tags.some((t) => SCIFI_TAGS.includes(t))) return "scifi";
  if (/(star trek|starfleet|coriolis|alien|dune|star wars|warhammer|cyberpunk|blade runner|fallout|spelljammer)/.test(name)) return "scifi";
  return "fantasy";
}

function score(e) {
  // a duplicate slug keeps the richest entry
  return (Array.isArray(e.tags) ? e.tags.length * 2 : 0) + Object.keys(e).length
    + (e.mode ? 3 : 0) + (e.description ? 2 : 0);
}

/**
 * Parse the catalogue (an array, or an object of entries) into sorted, de-duplicated worlds.
 * Hidden worlds (`visible: false`) and entries without a slug or a name are dropped.
 */
export function parseCatalogue(json) {
  const list = Array.isArray(json) ? json : (json && typeof json === "object" ? Object.values(json) : []);
  const bySlug = new Map();
  for (const e of list) {
    if (!e || typeof e !== "object") continue;
    const slug = slugOf(e);
    if (!slug || !e.name || e.visible === false) continue;
    if (/^\d{10,}$/.test(slug) && !e.tags) continue; // unnamed generated test worlds
    const prev = bySlug.get(slug);
    if (prev && score(prev.raw) >= score(e)) continue;
    const base = e.base && Number.isFinite(Number(e.base.lat)) && Number.isFinite(Number(e.base.lng))
      ? { lat: Number(e.base.lat), lng: Number(e.base.lng), zoom: Number(e.base.zoom ?? 10) }
      : { lat: 0, lng: 0, zoom: 10 };
    bySlug.set(slug, {
      slug,
      name: String(e.name),
      group: groupOf(e),
      mode: e.mode ?? null,
      tags: Array.isArray(e.tags) ? e.tags.map(String) : [],
      base,
      date: Number.isFinite(Number(e.date)) ? Number(e.date) : null,
      description: e.description ? String(e.description) : "",
      copyright: e.copyright ? String(e.copyright) : "",
      color: e.color ? String(e.color) : null,
      owner: e.owner ?? null,
      real: false,
      overviewOnly: e.mode === "orbitals",
      raw: e
    });
  }
  const worlds = [...bySlug.values()].map(({ raw, ...w }) => w);
  worlds.sort((a, b) => a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug));
  return worlds;
}

/** The picker's groups, in order, with the real-world maps last. */
export function groupWorlds(worlds, { includeSpace = false } = {}) {
  const order = ["fantasy", "scifi", "space", "real"];
  const groups = new Map(order.map((g) => [g, []]));
  for (const w of [...worlds, ...REAL_WORLDS]) {
    if (w.group === "space" && !includeSpace) continue;
    groups.get(w.group)?.push(w);
  }
  return order.filter((g) => groups.get(g).length).map((g) => ({ id: g, worlds: groups.get(g) }));
}

/** Case- and accent-insensitive filter on name, slug and tags. */
export function filterWorlds(worlds, query) {
  const fold = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const q = fold(query ?? "").trim();
  if (!q) return worlds;
  return worlds.filter((w) => fold(w.name).includes(q) || fold(w.slug).includes(q)
    || w.tags.some((t) => fold(t).includes(q)));
}

/** A world's MapLibre style URL (null for the real-world maps: see styleFor in map-styles). */
export function styleUrl(slug, base = STATIC_BASE) {
  return `${base.replace(/\/+$/, "")}/${encodeURIComponent(slug)}/map.json`;
}

/** Does this world's style filter by date (map.json metadata.ofm.timed)? */
export function isTimedStyle(style) {
  const timed = style?.metadata?.ofm?.timed;
  return Array.isArray(timed) ? timed.length > 0 : Boolean(timed);
}
