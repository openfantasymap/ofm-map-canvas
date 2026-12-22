// Scenes from our games (OpenDelve, OpenDorf, Argentiera, Cartiglio, OpenBastion): what the GM
// pastes or drops, read without Foundry. Each game's "Export to Foundry" gives a scene file (JSON,
// format "ofm-scene/1", maybe with the game's own picture) or a share code ("ofm1." + base64url of
// raw DEFLATE JSON); the generator's POST /scene/{game} turns either into walls, lights and a
// background. Pure: no Foundry here, so it runs (and is unit-tested) outside it.

import { MODULE_ID } from "./scene-data.mjs";

export const SCENE_FORMAT = "ofm-scene/1";
export const GAMES = [
  { id: "opendelve", name: "OpenDelve", url: "https://ingmmo.com/opendelve/" },
  { id: "opendorf", name: "OpenDorf", url: "https://ingmmo.com/opendorf/" },
  { id: "argentiera", name: "Argentiera", url: "https://ingmmo.com/argentiera/" },
  { id: "cartiglio", name: "Cartiglio", url: "https://www.openhistorymap.org/cartiglio/" },
  { id: "openbastion", name: "OpenBastion", url: "https://www.fantasymaps.org/openbastion/" },
  { id: "openinn", name: "OpenInn", url: "https://ingmmo.com/openinn/" }
];
export const gameName = (id) => GAMES.find((g) => g.id === id)?.name ?? id;
export const MODES = ["game", "draw", "flat"];
export const LIMIT_BYTES = 30_000_000;

export class GameInputError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "GameInputError";
    this.code = code;
  }
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export function fromBase64url(s) {
  const out = [];
  let buf = 0, bits = 0;
  for (const ch of String(s).replace(/[^A-Za-z0-9\-_]/g, "")) {
    buf = ((buf << 6) | B64.indexOf(ch)) & 0xffffff;
    bits += 6;
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
  }
  return new Uint8Array(out);
}

export function toBase64url(bytes) {
  let s = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    s += B64[n >> 18] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  if (i < bytes.length) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8);
    s += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : "");
  }
  return s;
}

/** A description's share code (without its picture), as the games make it. */
export async function encodeCode(desc) {
  const { background, ...rest } = desc ?? {};
  const bytes = new TextEncoder().encode(JSON.stringify(rest));
  if (typeof CompressionStream === "function") {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
      return "ofm1." + toBase64url(new Uint8Array(await new Response(stream).arrayBuffer()));
    } catch (_) { /* no deflate-raw here */ }
  }
  return "ofm1j." + toBase64url(bytes);
}

const CODE_RE = /(ofm1j?)\.([A-Za-z0-9\-_\s]{8,}=*)/;

/** Reads a share code (or a link ending in one) into its scene description. */
export async function readCode(code) {
  const m = CODE_RE.exec(String(code ?? ""));
  if (!m) throw new GameInputError("not_code", "not a scene code");
  let bytes = fromBase64url(m[2]);
  try {
    if (m[1] === "ofm1") {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    }
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (_) {
    throw new GameInputError("bad_code", "the code is cut short or mistyped");
  }
}

/** Which game a link points at, from its address (null when it does not say). */
export function gameFromUrl(url) {
  const s = String(url ?? "").toLowerCase();
  for (const g of GAMES) if (s.includes(g.id)) return g.id;
  if (s.includes("cartographer")) return "cartiglio";
  return null;
}

/**
 * What the GM gave: pasted text (a code, a link, a scene file's JSON) or a parsed file.
 * → { kind: "code" | "url" | "scene", code?, url?, scene? }
 */
export function parseInput(input) {
  if (input && typeof input === "object") {
    if (input.format === SCENE_FORMAT) return { kind: "scene", scene: input };
    throw new GameInputError(gameSaveName(input) ? "game_save" : "not_scene", gameSaveName(input) ?? "not a scene");
  }
  const text = String(input ?? "").trim();
  if (!text) throw new GameInputError("empty", "nothing pasted");
  if (text.startsWith("{")) {
    let obj;
    try { obj = JSON.parse(text); } catch (_) { throw new GameInputError("bad_json", "not a scene file"); }
    return parseInput(obj);
  }
  const code = CODE_RE.exec(text);
  if (code) return { kind: "code", code: `${code[1]}.${code[2].replace(/\s+/g, "")}` };
  if (/^https?:\/\//i.test(text)) return { kind: "url", url: text.split(/\s/)[0] };
  throw new GameInputError("unknown", "neither a scene code, a link nor a scene file");
}

/** The name of the game a raw save belongs to (exported scenes are not saves). */
export function gameSaveName(o) {
  if (!o || typeof o !== "object") return null;
  if (o.format === "openbastion-save/1" || String(o.format ?? "").startsWith("openbastion/")) return "OpenBastion";
  if (o.pieces && o.cells && "entrance" in o) return "OpenDelve";
  if (o.tiles && o.queue && o.charters) return "OpenDorf";
  if (o.cmds && o.scenario) return "Argentiera";
  return null;
}

/** What the picker shows of a scene before asking the generator. */
export function describeScene(scene) {
  const grid = scene?.grid ?? {};
  return {
    game: scene?.source ?? null,
    title: scene?.title ?? null,
    cols: Number(scene?.size?.[0]) || 0,
    rows: Number(scene?.size?.[1]) || 0,
    gridType: grid.type ?? "square",
    distance: Number(grid.distance) || 5,
    units: grid.units ?? "ft",
    hasPicture: typeof scene?.background === "string" && scene.background.startsWith("data:image/"),
    walls: (scene?.walls ?? []).filter((w) => w.kind !== "door").length,
    doors: (scene?.walls ?? []).filter((w) => w.kind === "door").length,
    lights: (scene?.lights ?? []).length,
    view: scene?.view ?? null
  };
}

/** The input with its scene read (codes decoded here, links left to the generator). */
export async function resolveInput(input) {
  const p = parseInput(input);
  if (p.kind === "code") return { ...p, scene: await readCode(p.code) };
  return p;
}

/** The generator's request body. */
export function requestBody(p, { gridPx = 100, layers = null, mode = "auto", background = true } = {}) {
  const body = { gridPx: Math.round(gridPx), mode, background };
  if (layers) body.layers = layers;
  if (p.kind === "scene") body.scene = p.scene;
  else if (p.kind === "code") body.shareCode = p.code;
  else if (p.kind === "url") body.url = p.url;
  return body;
}

/** Foundry's grid type for a scene's (CONST.GRID_TYPES passed in). */
export function gridTypeFor(type, T = { GRIDLESS: 0, SQUARE: 1, HEXODDR: 2, HEXEVENR: 3 }) {
  if (type === "hex-even-r") return T.HEXEVENR;
  if (type === "hex-odd-r") return T.HEXODDR;
  if (type === "gridless") return T.GRIDLESS;
  return T.SQUARE;
}

/**
 * The grid's distance and units: the game's, unless the GM set another scale. Lights keep their
 * size in metres either way; only what one square stands for changes.
 */
export function gridScale(meta, override = null) {
  const g = meta?.grid ?? {};
  const d = Number(override?.distance);
  if (override && d > 0 && override.units) return { distance: d, units: override.units };
  return { distance: Number(g.distance) || 5, units: g.units || "ft" };
}

/** What a scene made from a game remembers, for Regenerate (no picture: its path). */
export function gameSceneFlags(p) {
  return {
    [MODULE_ID]: {
      version: 2,
      kind: "game",
      game: p.game,
      title: p.title ?? null,
      code: p.code ?? null,
      url: p.url ?? null,
      gridPx: p.gridPx,
      gridType: p.gridType ?? "square",
      mode: p.mode ?? "auto",
      layers: { ...p.layers },
      scale: p.scale ?? null,
      background: p.background ?? null,
      // the game's own picture, kept for Regenerate even while the scene shows a drawn plan
      gamePicture: p.gamePicture ?? null,
      hasGamePicture: Boolean(p.hasGamePicture || p.gamePicture),
      width: p.width,
      height: p.height,
      metresPerPixel: p.metresPerPixel ?? null,
      counts: p.counts ?? null,
      notes: p.notes ?? [],
      generator: p.generator ?? null,
      generatedAt: p.generatedAt ?? new Date().toISOString()
    }
  };
}

/** A game scene's record, or null. */
export function readGameRecord(flags) {
  const rec = flags?.[MODULE_ID];
  return rec?.kind === "game" && rec.game ? rec : null;
}

/** What to send again on Regenerate: the code (or the link) the scene was made from. */
export function regenerateInput(rec) {
  if (rec?.code) return { kind: "code", code: rec.code };
  if (rec?.url) return { kind: "url", url: rec.url };
  return null;
}

/** The game's picture a scene already has (its path), or null. */
export const gamePictureOf = (rec) => rec?.gamePicture ?? (rec?.hasGamePicture && rec.mode !== "draw" && rec.mode !== "flat" ? rec.background : null);

/** The background to use: the generator's new picture, else (game picture, regenerating) the old one. */
export function backgroundPlan({ mode, hasGamePicture, previous, regenerating }) {
  if (regenerating && (mode === "game" || mode === "auto") && hasGamePicture && previous) return { reuse: previous, ask: false };
  return { reuse: null, ask: true };
}

export function dataUrlBytes(dataUrl) {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(String(dataUrl ?? ""));
  if (!m) return null;
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { type: m[1], bytes };
}
