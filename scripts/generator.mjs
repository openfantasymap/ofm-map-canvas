// The scene generator's client (vectors.fantasymaps.org) and the place search.
// No Foundry here: errors carry a code that the UI turns into words.

export const DEFAULT_GENERATOR = "https://vectors.fantasymaps.org";
export const NOMINATIM = "https://nominatim.openstreetmap.org";
export const OHM_NOMINATIM = "https://nominatim.openhistoricalmap.org";

/**
 * codes: down (no answer), timeout, licence, not_found, too_big, bad_request, upstream (the
 * generator's own sources are down or busy), server (anything else).
 */
export class GeneratorError extends Error {
  constructor(code, message, { status = null, detail = "", url = "", serverCode = "" } = {}) {
    super(message);
    this.name = "GeneratorError";
    this.code = code;
    this.status = status;
    this.detail = detail;
    this.url = url;
    this.serverCode = serverCode;
  }
}

export function classify(status, serverCode = "") {
  if (status === 403 || /^licence/.test(serverCode)) return "licence";
  if (status === 404) return "not_found";
  if (status === 413 || serverCode === "too_big") return "too_big";
  if (status === 400 || status === 422) return "bad_request";
  if (status === 502 || status === 503 || status === 504) return "upstream";
  return "server";
}

export function bboxParam(bbox) {
  return `[${bbox.map((v) => Number(v).toFixed(7)).join(",")}]`;
}

export class GeneratorClient {
  constructor({ baseUrl = DEFAULT_GENERATOR, licence = "", fetchImpl = globalThis.fetch?.bind(globalThis), timeoutMs = 180000 } = {}) {
    this.base = String(baseUrl || DEFAULT_GENERATOR).trim().replace(/\/+$/, "");
    this.licence = String(licence || "").trim();
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  url(path, params = {}) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === "") continue;
      q.set(k, String(v));
    }
    if (this.licence) q.set("key", this.licence);
    const qs = q.toString();
    return `${this.base}${path}${qs ? `?${qs}` : ""}`;
  }

  async _get(url, { as = "json", timeoutMs = this.timeoutMs, signal } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort("timeout"), timeoutMs);
    const onAbort = () => ctrl.abort("cancelled");
    signal?.addEventListener?.("abort", onAbort);
    let res;
    try {
      res = await this.fetch(url, { signal: ctrl.signal, headers: { accept: as === "json" ? "application/json" : "image/*" } });
    } catch (err) {
      const reason = ctrl.signal.reason;
      if (reason === "timeout") throw new GeneratorError("timeout", "The scene generator took too long.", { url });
      if (reason === "cancelled") throw new GeneratorError("cancelled", "Cancelled.", { url });
      throw new GeneratorError("down", `The scene generator does not answer (${err?.message ?? err}).`, { url, detail: String(err?.message ?? err) });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", onAbort);
    }
    if (!res.ok) {
      let body = null;
      try { body = await res.json(); } catch (_) { /* not JSON */ }
      const serverCode = body?.error ?? "";
      const detail = body?.detail ?? res.statusText ?? "";
      throw new GeneratorError(classify(res.status, serverCode), detail || `HTTP ${res.status}`, { status: res.status, detail, url, serverCode });
    }
    if (as === "blob") return { blob: await res.blob(), notes: res.headers?.get?.("X-Scenegen-Notes") ?? "" };
    try {
      return await res.json();
    } catch (err) {
      throw new GeneratorError("server", "The scene generator sent a reply that is not JSON.", { url, status: res.status });
    }
  }

  health(opts) {
    return this._get(this.url("/health"), { timeoutMs: 15000, ...opts });
  }

  capabilities(world, opts) {
    return this._get(this.url(`/capabilities/${encodeURIComponent(world)}`), { timeoutMs: 30000, ...opts });
  }

  search(world, q, opts) {
    return this._get(this.url(`/search/${encodeURIComponent(world)}`, { q, limit: 10 }), { timeoutMs: 30000, ...opts });
  }

  vectors({ world, bbox, width, height, zoom, layers, atDate }, opts) {
    return this._get(this.url(`/vectors/${encodeURIComponent(world)}`, {
      bbox: bboxParam(bbox), width: Math.round(width), height: Math.round(height),
      zoom: zoom != null ? Number(zoom).toFixed(2) : undefined, layers, atDate
    }), opts);
  }

  /** A scene from one of our games: POST /scene/{game} with { scene | shareCode | url, gridPx, … }. */
  async scene(game, body, { timeoutMs = this.timeoutMs, signal } = {}) {
    const url = this.url(`/scene/${encodeURIComponent(game)}`);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort("timeout"), timeoutMs);
    const onAbort = () => ctrl.abort("cancelled");
    signal?.addEventListener?.("abort", onAbort);
    let res;
    try {
      res = await this.fetch(url, { method: "POST", signal: ctrl.signal, headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
    } catch (err) {
      const reason = ctrl.signal.reason;
      if (reason === "timeout") throw new GeneratorError("timeout", "The scene generator took too long.", { url });
      if (reason === "cancelled") throw new GeneratorError("cancelled", "Cancelled.", { url });
      throw new GeneratorError("down", `The scene generator does not answer (${err?.message ?? err}).`, { url, detail: String(err?.message ?? err) });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", onAbort);
    }
    let reply = null;
    try { reply = await res.json(); } catch (_) { /* not JSON */ }
    if (!res.ok) {
      const serverCode = reply?.error ?? "";
      const detail = reply?.detail ?? res.statusText ?? "";
      const code = ["game_save", "wrong_source", "bad_code", "bad_url", "bad_scene", "unknown_source"].includes(serverCode) ? serverCode : classify(res.status, serverCode);
      throw new GeneratorError(code, detail || `HTTP ${res.status}`, { status: res.status, detail, url, serverCode });
    }
    if (!reply) throw new GeneratorError("server", "The scene generator sent a reply that is not JSON.", { url, status: res.status });
    return reply;
  }

  render({ world, bbox, width, height, zoom, mode, atDate }, opts) {
    return this._get(this.url(`/render/${encodeURIComponent(world)}.jpeg`, {
      bbox: bboxParam(bbox), width: Math.round(width), height: Math.round(height),
      zoom: zoom != null ? Number(zoom).toFixed(2) : undefined, mode, atDate
    }), { as: "blob", ...opts });
  }
}

/** The `layers` parameter from the picker's switches. */
export function layersParam({ walls, doors, lights, tiles }) {
  const out = ["edges"];
  if (walls) out.push("walls");
  if (doors) out.push("doors");
  if (lights) out.push("lights");
  if (tiles) out.push("trees");
  return out.join(",");
}

/**
 * Place search on the real-world maps, with Nominatim (OSM) or OHM's Nominatim. The usage
 * policy: one request per search the GM asks for (no search-as-you-type), results attributed.
 * Browsers do not let a page set User-Agent; Nominatim identifies web apps by their Referer.
 */
export async function geocode(q, { endpoint = NOMINATIM, language = "en", fetchImpl = globalThis.fetch?.bind(globalThis), limit = 8 } = {}) {
  const url = `${endpoint}/search?${new URLSearchParams({ q, format: "jsonv2", limit: String(limit), "accept-language": language })}`;
  let res;
  try {
    res = await fetchImpl(url, { headers: { accept: "application/json" } });
  } catch (err) {
    throw new GeneratorError("down", "The place search does not answer.", { url, detail: String(err?.message ?? err) });
  }
  if (!res.ok) throw new GeneratorError(res.status === 429 ? "upstream" : "server", `Place search: HTTP ${res.status}`, { status: res.status, url });
  return parseNominatim(await res.json());
}

export function parseNominatim(list) {
  return (Array.isArray(list) ? list : []).map((r) => {
    const bb = (r.boundingbox ?? []).map(Number); // [south, north, west, east]
    return {
      name: r.name || String(r.display_name ?? "").split(",")[0],
      label: r.display_name ?? r.name ?? "",
      kind: r.type ?? r.category ?? null,
      lon: Number(r.lon),
      lat: Number(r.lat),
      bbox: bb.length === 4 ? [bb[2], bb[0], bb[3], bb[1]] : null
    };
  }).filter((r) => Number.isFinite(r.lon) && Number.isFinite(r.lat));
}

/** Search results from the generator, in the same shape. */
export function parseWorldSearch(reply) {
  return (reply?.results ?? []).map((r) => ({
    name: String(r.name ?? ""), label: [r.name, r.kind, r.layer].filter(Boolean).join(" · "),
    kind: r.kind ?? r.layer ?? null, lon: Number(r.lon), lat: Number(r.lat),
    bbox: Array.isArray(r.bbox) ? r.bbox.map(Number) : null
  })).filter((r) => r.name && Number.isFinite(r.lon) && Number.isFinite(r.lat));
}
