// The map picker: choose a world, find a place, frame the scene, pick layers and a look, and
// make (or remake) the scene. ApplicationV2 (Foundry v12 and v13).

import { buildScene, STEPS } from "./builder.mjs";
import { CATALOGUE_URL, REAL_WORLDS, filterWorlds, groupWorlds, isTimedStyle, parseCatalogue } from "./catalogue.mjs";
import { GeneratorClient, GeneratorError, NOMINATIM, OHM_NOMINATIM, geocode, parseWorldSearch } from "./generator.mjs";
import { applyOhmDate, renderStyleImage, styleFor, timedTransform } from "./map-styles.mjs";
import {
  bboxAround, bboxCenter, describeFrame, formatMetres, presetSpec, scenePixels, snapBbox, unitMetres
} from "./scale.mjs";
import { MODULE_ID, readSceneRecord } from "./scene-data.mjs";
import { setting } from "./settings.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const L = (k, d) => (d ? game.i18n.format(`OFMMC.${k}`, d) : game.i18n.localize(`OFMMC.${k}`));

let catalogueCache = { at: 0, worlds: null, error: null };

/** The live catalogue, cached for ten minutes. Falls back to the real-world maps only. */
export async function loadCatalogue({ force = false } = {}) {
  if (!force && catalogueCache.worlds && Date.now() - catalogueCache.at < 600000) return catalogueCache;
  try {
    const res = await fetch(CATALOGUE_URL, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    catalogueCache = { at: Date.now(), worlds: parseCatalogue(await res.json()), error: null };
  } catch (err) {
    console.warn(`${MODULE_ID} | catalogue`, err);
    catalogueCache = { at: 0, worlds: catalogueCache.worlds ?? [], error: String(err?.message ?? err) };
  }
  return catalogueCache;
}

export function generatorClient(baseUrl) {
  return new GeneratorClient({ baseUrl: baseUrl ?? setting("GENERATOR_URL"), licence: setting("LICENCE_KEY") });
}

/** What Tabula knows about where the party is (the GM writer's client only). */
export function tabulaLocation() {
  if (!setting("TABULA_LOCATION")) return { available: false };
  const mod = game.modules.get("tabula-foundry");
  if (!mod?.active) return { available: false };
  const loc = mod.api?.writer?.st?.location ?? null;
  return { available: true, location: loc && loc.world ? loc : null };
}

function renderModesFor(world, caps) {
  if (world.slug === "osm") return ["photo", "streets", "map"];
  if (world.slug === "ohm") return ["map"];
  const server = caps?.render ?? ["draw", "flat"];
  return [...server.filter((m) => m === "draw" || m === "flat"), "map"];
}

export class MapPicker extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "ofm-map-picker-{id}",
    classes: ["ofmmc", "ofmmc-app"],
    tag: "div",
    window: { title: "OFMMC.Picker.Title", icon: "fas fa-map-location-dot", resizable: true },
    position: { width: 1220, height: 800 },
    actions: {
      pickWorld: MapPicker.#onPickWorld,
      toggleWorlds: MapPicker.#onToggleWorlds,
      search: MapPicker.#onSearch,
      pickResult: MapPicker.#onPickResult,
      partyPlace: MapPicker.#onPartyPlace,
      preset: MapPicker.#onPreset,
      frameView: MapPicker.#onFrameView,
      preview: MapPicker.#onPreview,
      generate: MapPicker.#onGenerate,
      cancel: MapPicker.#onCancel,
      viewScene: MapPicker.#onViewScene,
      configureScene: MapPicker.#onConfigureScene,
      again: MapPicker.#onAgain,
      openSettings: MapPicker.#onOpenSettings
    }
  };

  static PARTS = { main: { template: `modules/${MODULE_ID}/templates/picker.hbs` } };

  /**
   * @param {object} opts  name (from the Create Scene dialog), folder, world, center, bbox, spec,
   *                       scene (regenerate this one), place, atDate
   */
  constructor(opts = {}, appOptions = {}) {
    super(appOptions);
    const last = setting("LAST_VIEW") ?? {};
    const units = setting("UNITS") || "ft";
    this.opts = opts;
    this.regenerate = Boolean(opts.scene);
    const record = opts.scene ? readSceneRecord(opts.scene.flags) : null;
    this.record = record;
    const spec = record?.cols
      ? { preset: record.preset ?? "custom", cols: record.cols, rows: record.rows, distance: record.distance, units: record.units }
      : opts.spec ?? last.spec ?? presetSpec(setting("PRESET") || "encounter", units);
    this.pick = {
      worldSlug: record?.world ?? opts.world ?? last.world ?? "toril",
      spec,
      bbox: record?.bbox ?? opts.bbox ?? null,
      center: opts.center ?? (record?.bbox ? bboxCenter(record.bbox) : last.center ?? null),
      zoom: last.zoom ?? null,
      gridPx: record?.gridPx ?? setting("GRID_PX") ?? 100,
      layers: { walls: true, doors: true, lights: true, tiles: false, ...(record?.layers ?? {}) },
      renderMode: record?.renderMode ?? null,
      atDate: record?.atDate ?? opts.atDate ?? null,
      place: record?.place ?? opts.place ?? "",
      name: opts.name ?? "",
      nameTouched: Boolean(opts.name),
      caps: null,
      timed: false,
      busy: false
    };
    this.ohmFilters = new Map();
    this.abort = null;
    this.previewAbort = null;
  }

  get title() {
    return this.regenerate
      ? L("Picker.TitleRegenerate", { name: this.opts.scene.name })
      : L("Picker.Title");
  }

  get world() {
    return this.worlds?.find((w) => w.slug === this.pick.worldSlug)
      ?? REAL_WORLDS.find((w) => w.slug === this.pick.worldSlug)
      ?? { slug: this.pick.worldSlug, name: this.record?.worldName ?? this.pick.worldSlug, group: "fantasy", base: { lat: 0, lng: 0, zoom: 12 }, tags: [] };
  }

  async _prepareContext(options) {
    const cat = await loadCatalogue();
    this.worlds = cat.worlds ?? [];
    const groups = groupWorlds(this.worlds).map((g) => ({
      id: g.id, label: L(`Group.${g.id}`),
      worlds: g.worlds.map((w) => ({ ...w, tagsText: (w.tags ?? []).slice(0, 4).join(", "), selected: w.slug === this.pick.worldSlug }))
    }));
    const tabula = tabulaLocation();
    return {
      groups,
      catalogueError: cat.error,
      regenerate: this.regenerate,
      sceneName: this.opts.scene?.name ?? "",
      name: this.pick.name,
      units: ["ft", "m", "yd", "km", "mi"].map((u) => ({ id: u, label: u, selected: u === this.pick.spec.units })),
      presets: ["encounter", "building", "town", "region"].map((p) => ({ id: p, label: L(`Preset.${p}`) })),
      spec: this.pick.spec,
      gridPx: this.pick.gridPx,
      layers: this.pick.layers,
      tabula: tabula.available,
      tabulaHasPlace: Boolean(tabula.location),
      generateLabel: this.regenerate ? L("Picker.Regenerate") : L("Picker.Create"),
      steps: STEPS.map((s) => ({ id: s, label: L(`Step.${s}`) }))
    };
  }

  /* ------------------------------------------------------------------ rendering */

  _onRender(context, options) {
    super._onRender?.(context, options);
    const root = this.element;
    this.$ = (sel) => root.querySelector(sel);
    this.$$ = (sel) => [...root.querySelectorAll(sel)];
    if (this.map) return;
    this.#wireInputs();
    this.#initMap();
  }

  async close(options) {
    this.abort?.abort();
    this.previewAbort?.abort();
    try {
      const c = this.map?.getCenter();
      if (c) await game.settings.set(MODULE_ID, "LAST_VIEW", { world: this.pick.worldSlug, center: { lng: c.lng, lat: c.lat }, zoom: this.map.getZoom(), spec: this.pick.spec });
    } catch (_) { /* ignore */ }
    this.resizeObserver?.disconnect();
    try { this.map?.remove(); } catch (_) { /* gone */ }
    this.map = null;
    return super.close(options);
  }

  #wireInputs() {
    const filter = this.$("[name=worldFilter]");
    filter?.addEventListener("input", () => this.#filterWorlds(filter.value));
    const search = this.$("[name=placeQuery]");
    search?.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); this.#search(); }
    });
    for (const key of ["cols", "rows", "distance"]) {
      this.$(`[name=${key}]`)?.addEventListener("change", (ev) => {
        const v = Number(ev.target.value);
        if (!(v > 0)) return;
        this.pick.spec = { ...this.pick.spec, [key]: key === "distance" ? v : Math.round(v), preset: "custom" };
        this.#reframe({ fit: true });
      });
    }
    this.$("[name=units]")?.addEventListener("change", (ev) => {
      this.pick.spec = { ...this.pick.spec, units: ev.target.value, preset: "custom" };
      this.#reframe({ fit: true });
    });
    this.$("[name=gridPx]")?.addEventListener("change", (ev) => {
      const v = Math.round(Number(ev.target.value));
      if (v >= 20) this.pick.gridPx = v;
      this.#updateSummary();
    });
    for (const key of ["walls", "doors", "lights", "tiles"]) {
      this.$(`[name=layer-${key}]`)?.addEventListener("change", (ev) => { this.pick.layers[key] = ev.target.checked; });
    }
    this.$("[name=atDate]")?.addEventListener("change", (ev) => {
      const v = ev.target.value.trim();
      this.pick.atDate = v === "" ? null : Number(v);
      this.#applyDate();
      this.#schedulePreview();
    });
    this.$("[name=sceneName]")?.addEventListener("input", (ev) => {
      this.pick.name = ev.target.value;
      this.pick.nameTouched = true;
    });
    this.$(".ofmmc-modes")?.addEventListener("change", (ev) => {
      if (ev.target.name !== "renderMode") return;
      this.pick.renderMode = ev.target.value;
      this.#preview();
    });
  }

  #filterWorlds(q) {
    const keep = new Set(filterWorlds([...this.worlds, ...REAL_WORLDS], q).map((w) => w.slug));
    for (const el of this.$$("[data-action=pickWorld]")) el.hidden = !keep.has(el.dataset.world);
    for (const g of this.$$(".ofmmc-group")) g.hidden = !g.querySelector("[data-action=pickWorld]:not([hidden])");
    this.$(".ofmmc-worlds")?.classList.add("open");
  }

  /* ------------------------------------------------------------------ the map */

  #initMap() {
    const maplibregl = globalThis.maplibregl;
    const container = this.$(".ofmmc-map");
    if (!maplibregl || !container) {
      this.#showError(new GeneratorError("server", L("Error.noMapLibre")));
      return;
    }
    const world = this.world;
    const center = this.pick.center ?? { lng: world.base.lng, lat: world.base.lat };
    this.map = new maplibregl.Map({
      container,
      style: styleFor(world.slug, { maptilerKey: setting("MAPTILER_KEY") }),
      center: [center.lng, center.lat],
      zoom: this.pick.zoom ?? world.base.zoom ?? 12,
      attributionControl: { compact: true },
      transformRequest: (url) => this.#transform(url),
      dragRotate: false,
      pitchWithRotate: false
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    this.scaleControl = new maplibregl.ScaleControl({ unit: this.#imperial() ? "imperial" : "metric" });
    this.map.addControl(this.scaleControl, "bottom-left");
    // the window lays out after the map is made: follow the container's size
    this.resizeObserver = new ResizeObserver(() => this.map?.resize());
    this.resizeObserver.observe(container);
    this.map.on("style.load", () => this.#onStyleLoad());
    this.map.on("contextmenu", (ev) => this.#moveFrameTo(ev.lngLat));
    this.map.on("error", (ev) => this.#onMapError(ev));
    if (!this.pick.bbox) this.pick.bbox = bboxAround(center, this.pick.spec);
    this.#makeHandles();
    this.#selectWorld(world.slug, { initial: true });
  }

  #imperial() {
    return ["ft", "yd", "mi"].includes(this.pick.spec.units);
  }

  #transform(url) {
    const w = this.pick.worldSlug;
    if (w !== "osm" && w !== "ohm" && this.pick.timed && this.pick.atDate != null) return timedTransform(this.pick.atDate)(url);
    return { url };
  }

  #onMapError(ev) {
    const url = String(ev?.error?.url ?? "");
    if (/map\.json|style/i.test(url) || /style/i.test(String(ev?.error?.message ?? ""))) {
      this.#setStatus(L("Error.style", { world: this.world.name }), "error");
    }
  }

  #onStyleLoad() {
    this.#drawFrame();
    const style = this.map.getStyle();
    this.pick.timed = this.pick.worldSlug === "ohm" || isTimedStyle(style) || Boolean(this.pick.caps?.timed);
    this.#updateDateRow();
    this.ohmFilters = new Map();
    this.#applyDate();
  }

  #applyDate() {
    if (this.pick.worldSlug === "ohm" && this.map?.isStyleLoaded()) {
      applyOhmDate(this.map, this.pick.atDate, this.ohmFilters);
    } else if (this.pick.timed && this.map) {
      // tile URLs carry atDate: reload the vector sources
      for (const [id, src] of Object.entries(this.map.getStyle()?.sources ?? {})) {
        if (src.type === "vector" || src.type === "geojson") {
          try { this.map.getSource(id)?.reload?.(); } catch (_) { /* fine */ }
        }
      }
    }
  }

  #frameGeoJSON() {
    const [w, s, e, n] = this.pick.bbox;
    const ring = [[w, n], [e, n], [e, s], [w, s], [w, n]];
    const features = [{ type: "Feature", properties: { kind: "frame" }, geometry: { type: "Polygon", coordinates: [ring] } }];
    const { cols, rows } = this.pick.spec;
    if (cols * rows <= 6400) {
      const lines = [];
      for (let i = 1; i < cols; i++) { const x = w + ((e - w) * i) / cols; lines.push([[x, s], [x, n]]); }
      for (let j = 1; j < rows; j++) { const y = s + ((n - s) * j) / rows; lines.push([[w, y], [e, y]]); }
      features.push({ type: "Feature", properties: { kind: "grid" }, geometry: { type: "MultiLineString", coordinates: lines } });
    }
    return { type: "FeatureCollection", features };
  }

  #drawFrame() {
    if (!this.map || !this.map.isStyleLoaded?.() && !this.map.getStyle()) return;
    const data = this.#frameGeoJSON();
    const src = this.map.getSource("ofmmc-frame");
    if (src) src.setData(data);
    else {
      try {
        this.map.addSource("ofmmc-frame", { type: "geojson", data });
        this.map.addLayer({ id: "ofmmc-frame-fill", type: "fill", source: "ofmmc-frame", filter: ["==", ["get", "kind"], "frame"], paint: { "fill-color": "#f0c419", "fill-opacity": 0.12 } });
        this.map.addLayer({ id: "ofmmc-frame-grid", type: "line", source: "ofmmc-frame", filter: ["==", ["get", "kind"], "grid"], paint: { "line-color": "#1b1b1b", "line-opacity": 0.35, "line-width": 0.6 } });
        this.map.addLayer({ id: "ofmmc-frame-line", type: "line", source: "ofmmc-frame", filter: ["==", ["get", "kind"], "frame"], paint: { "line-color": "#f0c419", "line-width": 3 } });
      } catch (err) {
        console.warn(`${MODULE_ID} | frame layer`, err);
      }
    }
    this.#placeHandles();
    this.#updateSummary();
  }

  #makeHandles() {
    const maplibregl = globalThis.maplibregl;
    this.handles = {};
    for (const corner of ["nw", "ne", "se", "sw"]) {
      const el = document.createElement("div");
      el.className = `ofmmc-handle ofmmc-handle-${corner}`;
      el.title = L("Picker.Resize");
      const m = new maplibregl.Marker({ element: el, draggable: true });
      m.on("drag", () => this.#onCornerDrag(corner, m.getLngLat(), false));
      m.on("dragend", () => this.#onCornerDrag(corner, m.getLngLat(), true));
      this.handles[corner] = m;
    }
    const mv = document.createElement("div");
    mv.className = "ofmmc-move";
    mv.title = L("Picker.Move");
    mv.innerHTML = '<i class="fas fa-up-down-left-right"></i>';
    const move = new maplibregl.Marker({ element: mv, draggable: true });
    move.on("dragstart", () => { this.dragFrom = { bbox: [...this.pick.bbox], at: move.getLngLat() }; });
    move.on("drag", () => this.#onMoveDrag(move.getLngLat()));
    move.on("dragend", () => { this.#onMoveDrag(move.getLngLat()); this.dragFrom = null; this.#schedulePreview(); });
    this.handles.move = move;
    for (const m of Object.values(this.handles)) m.setLngLat([0, 0]).addTo(this.map);
    this.#placeHandles();
  }

  #placeHandles() {
    if (!this.handles || !this.pick.bbox) return;
    const [w, s, e, n] = this.pick.bbox;
    this.handles.nw.setLngLat([w, n]);
    this.handles.ne.setLngLat([e, n]);
    this.handles.se.setLngLat([e, s]);
    this.handles.sw.setLngLat([w, s]);
    if (!this.dragFrom) this.handles.move.setLngLat([(w + e) / 2, (s + n) / 2]);
  }

  #onCornerDrag(corner, ll, end) {
    let [w, s, e, n] = this.pick.bbox;
    const eps = 1e-7;
    if (corner.includes("w")) w = Math.min(ll.lng, e - eps); else e = Math.max(ll.lng, w + eps);
    if (corner.includes("n")) n = Math.max(ll.lat, s + eps); else s = Math.min(ll.lat, n - eps);
    const anchor = (corner.includes("n") ? "s" : "n") + (corner.includes("w") ? "e" : "w");
    const snapped = snapBbox([w, s, e, n], this.pick.spec, anchor);
    this.pick.spec = { ...snapped.spec, preset: "custom" };
    this.pick.bbox = end ? snapped.bbox : [w, s, e, n];
    this.#syncSpecInputs();
    this.#drawFrame();
    if (end) this.#schedulePreview();
  }

  #onMoveDrag(ll) {
    if (!this.dragFrom) return;
    const dx = ll.lng - this.dragFrom.at.lng, dy = ll.lat - this.dragFrom.at.lat;
    const [w, s, e, n] = this.dragFrom.bbox;
    this.pick.bbox = [w + dx, s + dy, e + dx, n + dy];
    this.#drawFrame();
  }

  #moveFrameTo(ll) {
    this.pick.bbox = bboxAround({ lng: ll.lng, lat: ll.lat }, this.pick.spec);
    this.#drawFrame();
    this.#schedulePreview();
  }

  #reframe({ fit = false } = {}) {
    const c = bboxCenter(this.pick.bbox ?? [0, 0, 0, 0]);
    this.pick.bbox = bboxAround(c, this.pick.spec);
    this.#syncSpecInputs();
    this.#drawFrame();
    if (fit) this.#fitFrame();
    this.#schedulePreview();
  }

  #fitFrame(animate = true) {
    const [w, s, e, n] = this.pick.bbox;
    this.map?.fitBounds([[w, s], [e, n]], { padding: 80, animate, maxZoom: 21 });
  }

  #syncSpecInputs() {
    const { cols, rows, distance, units } = this.pick.spec;
    const set = (name, v) => { const el = this.$(`[name=${name}]`); if (el && document.activeElement !== el) el.value = v; };
    set("cols", cols); set("rows", rows); set("distance", distance); set("units", units);
    for (const b of this.$$("[data-action=preset]")) b.classList.toggle("active", b.dataset.preset === this.pick.spec.preset);
    if (this.scaleControl) this.scaleControl.setUnit(this.#imperial() ? "imperial" : "metric");
  }

  #updateSummary() {
    const d = describeFrame(this.pick.spec, this.pick.gridPx);
    const el = this.$(".ofmmc-summary");
    if (!el) return;
    const m = unitMetres(d.units);
    el.innerHTML = `
      <div><strong>${d.cols} × ${d.rows}</strong> ${L("Summary.squares")} · ${d.distance} ${d.units} ${L("Summary.each")}</div>
      <div><strong>${d.width} × ${d.height}</strong> px · ${d.gridPx} px ${L("Summary.perSquare")}</div>
      <div><strong>${formatMetres(d.metresW)} × ${formatMetres(d.metresH)}</strong>${m !== 1 ? ` · ${(d.cols * d.distance).toLocaleString()} × ${(d.rows * d.distance).toLocaleString()} ${d.units}` : ""}</div>
      ${d.shrunk && d.ok ? `<div class="ofmmc-warn">${L("Note.gridShrunk", { px: d.gridPx })}</div>` : ""}
      ${d.ok ? "" : `<div class="ofmmc-bad">${L("Error.too_big")}</div>`}`;
    const gen = this.$("[data-action=generate]");
    if (gen) gen.disabled = !d.ok || this.pick.busy;
  }

  /* ------------------------------------------------------------------ worlds */

  async #selectWorld(slug, { initial = false } = {}) {
    this.pick.worldSlug = slug;
    const world = this.world;
    for (const el of this.$$("[data-action=pickWorld]")) el.classList.toggle("selected", el.dataset.world === slug);
    const cur = this.$(".ofmmc-world-current");
    if (cur) cur.innerHTML = `<strong>${foundry.utils.escapeHTML?.(world.name) ?? world.name}</strong>${world.description ? `<small>${foundry.utils.escapeHTML?.(world.description) ?? world.description}</small>` : ""}${world.copyright ? `<small class="ofmmc-muted">${foundry.utils.escapeHTML?.(world.copyright) ?? world.copyright}</small>` : ""}`;
    this.$(".ofmmc-worlds")?.classList.remove("open");
    if (!this.pick.nameTouched) this.#suggestName();
    if (!initial) {
      this.pick.bbox = bboxAround({ lng: world.base.lng, lat: world.base.lat }, this.pick.spec);
      this.pick.place = "";
      this.pick.atDate = world.timed ? world.date ?? null : null;
      this.map.setStyle(styleFor(slug, { maptilerKey: setting("MAPTILER_KEY") }));
      this.map.jumpTo({ center: [world.base.lng, world.base.lat], zoom: world.base.zoom ?? 12 });
      this.$(".ofmmc-results")?.replaceChildren();
    } else if (this.pick.bbox) {
      this.map.once("load", () => this.#fitFrame(false));
    }
    if (world.slug === "ohm" && this.pick.atDate == null) this.pick.atDate = world.date ?? 1500;
    this.#updateDateRow();
    this.#setStatus(world.overviewOnly ? L("Note.overviewOnly") : "", world.overviewOnly ? "warn" : "");
    await this.#loadCapabilities();
  }

  async #loadCapabilities() {
    const slug = this.pick.worldSlug;
    this.pick.caps = null;
    let caps = null;
    try {
      caps = await generatorClient().capabilities(slug);
    } catch (err) {
      if (err.code === "down" || err.code === "timeout") this.#setStatus(L("Error.downShort", { url: setting("GENERATOR_URL") }), "warn");
      else if (err.code === "not_found") this.#setStatus(L("Note.noGeneratorData"), "warn");
    }
    if (slug !== this.pick.worldSlug) return; // the GM moved on
    this.pick.caps = caps;
    const modes = renderModesFor(this.world, caps ?? (this.world.real ? null : { render: ["draw", "flat"] }));
    if (caps && !caps.render?.length && !this.world.real) modes.splice(0, modes.length, "map");
    if (!modes.includes(this.pick.renderMode)) this.pick.renderMode = modes[0];
    const box = this.$(".ofmmc-modes");
    if (box) {
      box.innerHTML = modes.map((m) => `
        <label class="ofmmc-mode"><input type="radio" name="renderMode" value="${m}" ${m === this.pick.renderMode ? "checked" : ""}>
        <span><strong>${L(`Mode.${m}`)}</strong><small>${L(`Mode.${m}Hint`)}</small></span></label>`).join("");
    }
    const avail = {
      walls: this.world.slug !== "ohm" && (caps ? caps.walls : true),
      doors: this.world.slug !== "ohm" && (caps ? caps.walls : true),
      lights: this.world.slug !== "ohm" && (caps ? caps.lights : true),
      tiles: this.world.slug !== "ohm" && (caps ? caps.trees : true)
    };
    for (const [k, ok] of Object.entries(avail)) {
      const input = this.$(`[name=layer-${k}]`);
      if (!input) continue;
      input.disabled = !ok;
      input.closest("label")?.classList.toggle("ofmmc-off", !ok);
      input.closest("label")?.setAttribute("title", ok ? "" : L("Note.layerMissing"));
    }
    if (caps?.timed) { this.pick.timed = true; this.#updateDateRow(); }
    this.#preview();
  }

  #updateDateRow() {
    const row = this.$(".ofmmc-date");
    if (!row) return;
    row.hidden = !this.pick.timed;
    const input = this.$("[name=atDate]");
    if (input && document.activeElement !== input) input.value = this.pick.atDate ?? "";
  }

  #suggestName() {
    const input = this.$("[name=sceneName]");
    const name = this.pick.place ? `${this.pick.place} (${this.world.name})` : this.world.name;
    this.pick.name = name;
    if (input) input.value = name;
  }

  /* ------------------------------------------------------------------ search */

  async #search() {
    const q = this.$("[name=placeQuery]")?.value?.trim();
    const list = this.$(".ofmmc-results");
    if (!q || !list) return;
    list.innerHTML = `<li class="ofmmc-muted"><i class="fas fa-spinner fa-spin"></i> ${L("Picker.Searching")}</li>`;
    try {
      let results;
      const slug = this.pick.worldSlug;
      if (slug === "osm" || slug === "ohm") {
        results = await geocode(q, { endpoint: slug === "osm" ? NOMINATIM : OHM_NOMINATIM, language: game.i18n.lang });
      } else {
        results = parseWorldSearch(await generatorClient().search(slug, q));
      }
      this.results = results;
      if (!results.length) {
        list.innerHTML = `<li class="ofmmc-muted">${L("Picker.NoResults")}</li>`;
        return;
      }
      const esc = (s) => foundry.utils.escapeHTML?.(String(s)) ?? String(s);
      list.innerHTML = results.map((r, i) => `<li><button type="button" data-action="pickResult" data-index="${i}">
        <strong>${esc(r.name)}</strong><small>${esc(r.label && r.label !== r.name ? r.label : r.kind ?? "")}</small></button></li>`).join("")
        + (slug === "osm" || slug === "ohm" ? `<li class="ofmmc-attrib">${L(slug === "osm" ? "Picker.NominatimCredit" : "Picker.OhmCredit")}</li>` : "");
    } catch (err) {
      list.innerHTML = `<li class="ofmmc-bad">${foundry.utils.escapeHTML?.(this.#errorText(err)) ?? this.#errorText(err)}</li>`;
    }
  }

  #goTo(r) {
    this.pick.place = r.name;
    this.pick.bbox = bboxAround({ lng: r.lon, lat: r.lat }, this.pick.spec);
    this.#drawFrame();
    this.#fitFrame();
    if (!this.pick.nameTouched) this.#suggestName();
    this.#schedulePreview();
  }

  /* ------------------------------------------------------------------ preview */

  #schedulePreview() {
    clearTimeout(this.previewTimer);
    this.previewTimer = setTimeout(() => this.#preview(), 1200);
  }

  async #preview() {
    const img = this.$(".ofmmc-preview img");
    const note = this.$(".ofmmc-preview small");
    if (!img || !this.pick.bbox || !this.pick.renderMode) return;
    this.previewAbort?.abort();
    const ctrl = new AbortController();
    this.previewAbort = ctrl;
    const { cols, rows } = this.pick.spec;
    const w = 360, h = Math.max(40, Math.round((360 * rows) / cols));
    // the server draws textures at the scene's scale: ask for the real size, scaled down
    const px = scenePixels(this.pick.spec, this.pick.gridPx);
    note.textContent = L("Picker.PreviewLoading");
    img.classList.add("loading");
    try {
      let blob;
      if (this.pick.renderMode === "map") {
        const out = await renderStyleImage({
          maplibregl: globalThis.maplibregl, style: styleFor(this.pick.worldSlug, { maptilerKey: setting("MAPTILER_KEY") }),
          bbox: this.pick.bbox, width: w * 2, height: h * 2, maxSide: 900,
          transformRequest: (url) => this.#transform(url), atDateOhm: this.pick.worldSlug === "ohm" ? this.pick.atDate : null, timeoutMs: 45000
        });
        blob = out.blob;
      } else {
        const scale = Math.min(1, 720 / Math.max(px.width, px.height));
        const out = await generatorClient().render({
          world: this.pick.worldSlug, bbox: this.pick.bbox, width: Math.max(16, Math.round(px.width * scale)),
          height: Math.max(16, Math.round(px.height * scale)), mode: this.pick.renderMode, atDate: this.pick.atDate
        }, { signal: ctrl.signal, timeoutMs: 60000 });
        blob = out.blob;
      }
      if (ctrl.signal.aborted) return;
      if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
      this.previewUrl = URL.createObjectURL(blob);
      img.src = this.previewUrl;
      note.textContent = L(`Mode.${this.pick.renderMode}`);
    } catch (err) {
      if (err?.code === "cancelled" || ctrl.signal.aborted) return;
      note.textContent = this.#errorText(err);
    } finally {
      img.classList.remove("loading");
    }
  }

  /* ------------------------------------------------------------------ generate */

  async #generate() {
    if (this.pick.busy) return;
    const px = scenePixels(this.pick.spec, this.pick.gridPx);
    if (!px.ok) return this.#showError(new GeneratorError("too_big", L("Error.too_big")));
    if (this.regenerate) {
      const ok = await confirmDialog(L("Picker.RegenerateConfirmTitle"), L("Picker.RegenerateConfirm", { name: this.opts.scene.name }));
      if (!ok) return;
    }
    this.pick.busy = true;
    this.abort = new AbortController();
    this.#showProgress(true);
    this.#hideError();
    const notes = [];
    try {
      const c = this.map.getCenter();
      const result = await buildScene({
        world: this.world, bbox: this.pick.bbox, zoom: this.map.getZoom(), spec: this.pick.spec,
        gridPx: this.pick.gridPx, padding: setting("PADDING") ?? 0.1, layers: { ...this.pick.layers },
        renderMode: this.pick.renderMode, atDate: this.pick.timed ? this.pick.atDate : null,
        place: this.pick.place || null, name: this.pick.name || null, scene: this.opts.scene ?? null,
        folder: this.opts.folder ?? null, client: generatorClient(), maplibregl: globalThis.maplibregl,
        center: { lng: c.lng, lat: c.lat }
      }, {
        signal: this.abort.signal,
        onStep: (s) => this.#step(s),
        onNote: (n) => notes.push(n)
      });
      this.lastScene = result.scene;
      this.#done(result, notes);
      ui.notifications.info(L("Done.notification", { name: result.scene.name }));
    } catch (err) {
      console.error(`${MODULE_ID} | generate`, err);
      this.#showProgress(false);
      this.#showError(err);
    } finally {
      this.pick.busy = false;
      this.#updateSummary();
    }
  }

  #showProgress(on) {
    const box = this.$(".ofmmc-progress");
    if (!box) return;
    box.hidden = !on;
    box.querySelector(".ofmmc-done")?.setAttribute("hidden", "");
    box.querySelector(".ofmmc-steps")?.removeAttribute("hidden");
    for (const li of box.querySelectorAll("[data-step]")) li.className = "";
    const gen = this.$("[data-action=generate]");
    if (gen) gen.disabled = on;
  }

  #step(step) {
    let seen = false;
    for (const li of this.$$(".ofmmc-progress [data-step]")) {
      if (li.dataset.step === step) { li.className = "active"; seen = true; }
      else li.className = seen ? "" : "done";
    }
  }

  #done(result, notes) {
    for (const li of this.$$(".ofmmc-progress [data-step]")) li.className = "done";
    const box = this.$(".ofmmc-progress .ofmmc-done");
    if (!box) return;
    const c = result.counts;
    const esc = (s) => foundry.utils.escapeHTML?.(String(s)) ?? String(s);
    box.querySelector(".ofmmc-done-title").textContent = L("Done.title", { name: result.scene.name });
    box.querySelector(".ofmmc-done-counts").textContent = L("Done.counts", c);
    box.querySelector(".ofmmc-done-notes").innerHTML = notes.map((n) => `<li>${esc(n)}</li>`).join("");
    box.removeAttribute("hidden");
    this.$(".ofmmc-progress .ofmmc-steps")?.setAttribute("hidden", "");
  }

  #errorText(err) {
    if (err instanceof GeneratorError || err?.code) {
      const key = `Error.${err.code}`;
      if (game.i18n.has(`OFMMC.${key}`)) return L(key, { url: setting("GENERATOR_URL"), detail: err.detail || err.message || "" });
    }
    return String(err?.message ?? err);
  }

  #showError(err) {
    const box = this.$(".ofmmc-error");
    if (!box) return ui.notifications.error(this.#errorText(err));
    const code = err?.code ?? "server";
    const esc = (s) => foundry.utils.escapeHTML?.(String(s)) ?? String(s);
    const title = game.i18n.has(`OFMMC.ErrorTitle.${code}`) ? L(`ErrorTitle.${code}`) : L("ErrorTitle.server");
    const extra = code === "licence" || code === "down" || code === "timeout"
      ? `<button type="button" data-action="openSettings"><i class="fas fa-gears"></i> ${L("Picker.OpenSettings")}</button>` : "";
    box.innerHTML = `<i class="fas fa-triangle-exclamation"></i><div><strong>${esc(title)}</strong>
      <p>${esc(this.#errorText(err))}</p>${err?.url ? `<details><summary>${L("Picker.Details")}</summary><code>${esc(String(err.url).replace(/([?&]key=)[^&]+/, "$1…"))}</code>${err.status ? ` · HTTP ${err.status}` : ""}</details>` : ""}
      <div class="ofmmc-error-buttons"><button type="button" data-action="generate"><i class="fas fa-rotate-right"></i> ${L("Picker.Retry")}</button>${extra}</div></div>`;
    box.hidden = false;
  }

  #hideError() {
    const box = this.$(".ofmmc-error");
    if (box) { box.hidden = true; box.innerHTML = ""; }
  }

  #setStatus(text, kind = "") {
    const el = this.$(".ofmmc-status");
    if (!el) return;
    el.textContent = text ?? "";
    el.dataset.kind = kind;
  }

  /* ------------------------------------------------------------------ actions */

  static #onPickWorld(event, target) { this.#selectWorld(target.dataset.world); }
  static #onToggleWorlds() { this.$(".ofmmc-worlds")?.classList.toggle("open"); this.$("[name=worldFilter]")?.focus(); }
  static #onSearch() { this.#search(); }
  static #onPickResult(event, target) { const r = this.results?.[Number(target.dataset.index)]; if (r) this.#goTo(r); }
  static #onPreset(event, target) {
    const units = ["ft", "yd", "mi"].includes(this.pick.spec.units) ? "ft" : "m";
    this.pick.spec = presetSpec(target.dataset.preset, units);
    this.#reframe({ fit: true });
  }
  static #onFrameView() {
    const c = this.map.getCenter();
    this.#moveFrameTo(c);
  }
  static #onPreview() { this.#preview(); }
  static #onGenerate() { this.#generate(); }
  static #onCancel() {
    if (this.pick.busy) { this.abort?.abort(); return; }
    this.close();
  }
  static #onViewScene() { this.lastScene?.view(); this.close(); }
  static #onConfigureScene() { this.lastScene?.sheet?.render(true); }
  static #onAgain() {
    this.$(".ofmmc-progress").hidden = true;
    if (this.regenerate) this.close();
  }
  static #onOpenSettings() {
    // eslint-disable-next-line no-undef
    const SC = foundry.applications?.settings?.SettingsConfig ?? (typeof SettingsConfig !== "undefined" ? SettingsConfig : null);
    new SC().render(true);
  }
  static async #onPartyPlace() {
    const { location } = tabulaLocation();
    if (!location) return ui.notifications.warn(L("Tabula.noPlace"));
    if (location.world && location.world !== this.pick.worldSlug) await this.#selectWorld(location.world);
    if (location.atDate != null) { this.pick.atDate = Number(location.atDate); this.#updateDateRow(); this.#applyDate(); }
    if (Number.isFinite(Number(location.lon)) && Number.isFinite(Number(location.lat))) {
      this.#goTo({ name: location.place || this.world.name, lon: Number(location.lon), lat: Number(location.lat) });
      return;
    }
    if (location.place) {
      const input = this.$("[name=placeQuery]");
      if (input) input.value = location.place;
      await this.#search();
      if (this.results?.length) this.#goTo(this.results[0]);
    }
  }
}

export async function confirmDialog(title, content) {
  const D2 = foundry.applications?.api?.DialogV2;
  if (D2) {
    try {
      return await D2.confirm({ window: { title }, content: `<p>${content}</p>`, rejectClose: false, modal: true });
    } catch (_) { return false; }
  }
  return Dialog.confirm({ title, content: `<p>${content}</p>` });
}

export function openPicker(opts = {}) {
  const app = new MapPicker(opts);
  app.render(true);
  return app;
}
