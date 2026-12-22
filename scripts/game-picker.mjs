// "From one of our games": paste a share link or code, or drop a scene file, from OpenDelve, OpenDorf,
// Argentiera, Cartiglio or OpenBastion; preview it; choose the scale, the grid and the layers; make
// (or remake) the scene. ApplicationV2 (Foundry v12 and v13).

import { GAME_STEPS, GAME_STEPS_3D, buildGameScene, use3dCanvas } from "./game-builder.mjs";
import { GeneratorError } from "./generator.mjs";
import {
  GAMES, GameInputError, describeScene, gamePictureOf, gameFromUrl, gameName, gridScale, parseInput, readCode, readGameRecord, regenerateInput, requestBody
} from "./games.mjs";
import { generatorClient } from "./picker.mjs";
import { formatMetres, unitMetres } from "./scale.mjs";
import { MODULE_ID } from "./scene-data.mjs";
import { setting } from "./settings.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const L = (k, d) => (d ? game.i18n.format(`OFMMC.${k}`, d) : game.i18n.localize(`OFMMC.${k}`));
const esc = (s) => foundry.utils.escapeHTML?.(String(s ?? "")) ?? String(s ?? "");
const PREVIEW_PX = 24;

export class GamePicker extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "ofm-game-picker-{id}",
    classes: ["ofmmc", "ofmmc-app", "ofmmc-game-app"],
    tag: "div",
    window: { title: "OFMMC.Game.Title", icon: "fas fa-dice-d20", resizable: true },
    position: { width: 1040, height: 760 },
    actions: {
      chooseFile: GamePicker.#onChooseFile,
      readInput: GamePicker.#onRead,
      generate: GamePicker.#onGenerate,
      cancel: GamePicker.#onCancel,
      viewScene: GamePicker.#onViewScene,
      configureScene: GamePicker.#onConfigureScene,
      again: GamePicker.#onAgain
    }
  };

  static PARTS = { main: { template: `modules/${MODULE_ID}/templates/game-picker.hbs` } };

  /** @param {object} opts  name, folder (from Create Scene), scene (regenerate it), input (text) */
  constructor(opts = {}, appOptions = {}) {
    super(appOptions);
    this.opts = opts;
    this.regenerate = Boolean(opts.scene);
    this.record = opts.scene ? readGameRecord(opts.scene.flags) : null;
    const rec = this.record;
    this.pick = {
      input: null, game: rec?.game ?? null, desc: null,
      gridPx: rec?.gridPx ?? setting("GRID_PX") ?? 100,
      layers: { walls: true, doors: true, lights: true, ...(rec?.layers ?? {}) },
      mode: rec?.mode && rec.mode !== "auto" ? rec.mode : null,
      scale: rec?.scale ?? null,
      name: opts.name ?? "", nameTouched: Boolean(opts.name), busy: false
    };
    const again = regenerateInput(rec);
    this.initialText = opts.input ?? (again?.code ?? again?.url ?? "");
  }

  get title() {
    return this.regenerate ? L("Game.TitleRegenerate", { name: this.opts.scene.name }) : L("Game.Title");
  }

  async _prepareContext() {
    const units = this.pick.scale?.units ?? "ft";
    return {
      regenerate: this.regenerate,
      sceneName: this.opts.scene?.name ?? "",
      name: this.pick.name,
      input: this.initialText,
      games: GAMES,
      gridPx: this.pick.gridPx,
      scale: { distance: this.pick.scale?.distance ?? "" },
      units: ["ft", "m", "yd", "km", "mi"].map((u) => ({ id: u, label: u, selected: u === units })),
      layers: this.pick.layers,
      modes: ["game", "draw", "flat"].map((m) => ({ id: m, label: L(`Game.Mode.${m}`), hint: L(`Game.Mode.${m}Hint`), selected: m === (this.pick.mode ?? "draw") })),
      steps: (use3dCanvas() ? GAME_STEPS_3D : GAME_STEPS).map((s) => ({ id: s, label: L(`Step.${s}`) })),
      generateLabel: this.regenerate ? L("Picker.Regenerate") : L("Picker.Create")
    };
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    const root = this.element;
    this.$ = (sel) => root.querySelector(sel);
    this.$$ = (sel) => [...root.querySelectorAll(sel)];
    if (this.wired) return;
    this.wired = true;
    this.#wire();
    if (this.initialText) this.#read(this.initialText);
  }

  #wire() {
    const ta = this.$("[name=gameInput]");
    ta?.addEventListener("paste", () => setTimeout(() => this.#read(ta.value), 0));
    ta?.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); this.#read(ta.value); } });
    this.$("[name=gameFile]")?.addEventListener("change", (ev) => { const f = ev.target.files?.[0]; if (f) this.#readFile(f); ev.target.value = ""; });
    // a scene file dropped anywhere on the window
    this.element.addEventListener("dragover", (ev) => { ev.preventDefault(); this.element.classList.add("ofmmc-dragging"); });
    this.element.addEventListener("dragleave", (ev) => { if (!this.element.contains(ev.relatedTarget)) this.element.classList.remove("ofmmc-dragging"); });
    this.element.addEventListener("drop", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      this.element.classList.remove("ofmmc-dragging");
      const f = ev.dataTransfer?.files?.[0];
      if (f) this.#readFile(f);
      else { const t = ev.dataTransfer?.getData("text/plain"); if (t) { ta.value = t; this.#read(t); } }
    });
    this.$("[name=game]")?.addEventListener("change", (ev) => { this.pick.game = ev.target.value; this.#preview(); });
    for (const key of ["walls", "doors", "lights"]) {
      this.$(`[name=layer-${key}]`)?.addEventListener("change", (ev) => { this.pick.layers[key] = ev.target.checked; });
    }
    for (const r of this.$$("[name=gameMode]")) r.addEventListener("change", (ev) => { this.pick.mode = ev.target.value; this.#preview(); });
    this.$("[name=gridPx]")?.addEventListener("change", (ev) => { const v = Math.round(Number(ev.target.value)); if (v >= 20 && v <= 400) this.pick.gridPx = v; this.#scaleNote(); });
    const scaleChanged = () => {
      const d = Number(this.$("[name=distance]")?.value);
      const u = this.$("[name=units]")?.value;
      const g = this.pick.desc ? { distance: this.pick.desc.distance, units: this.pick.desc.units } : null;
      this.pick.scale = d > 0 && u && !(g && g.distance === d && g.units === u) ? { distance: d, units: u } : null;
      this.#scaleNote();
    };
    this.$("[name=distance]")?.addEventListener("change", scaleChanged);
    this.$("[name=units]")?.addEventListener("change", scaleChanged);
    this.$("[name=sceneName]")?.addEventListener("input", (ev) => { this.pick.name = ev.target.value; this.pick.nameTouched = true; });
  }

  async #readFile(file) {
    if (file.size > 30_000_000) return this.#setFound(null, L("Game.Error.tooBig"));
    const text = await file.text();
    const ta = this.$("[name=gameInput]");
    // a big file (it carries the game's picture) stays out of the box: show its name
    this.fileInput = text.length > 20000 ? { name: file.name, text } : null;
    if (ta) ta.value = this.fileInput ? file.name : text;
    this.#read(text, file.name);
  }

  async #read(text, fileName = null) {
    this.#hideError();
    let p;
    try {
      p = parseInput(text);
      if (p.kind === "code") p.scene = await readCode(p.code);
    } catch (err) {
      this.pick.input = null;
      return this.#setFound(null, this.#inputError(err));
    }
    this.pick.input = p;
    if (p.scene) {
      const d = describeScene(p.scene);
      this.pick.desc = d;
      this.pick.game = d.game;
      if (!this.pick.mode) this.pick.mode = d.hasPicture || (this.regenerate && gamePictureOf(this.record)) ? "game" : "draw";
      this.#setFound(d, null, fileName);
    } else {
      this.pick.desc = null;
      this.pick.game = gameFromUrl(p.url) ?? this.pick.game;
      if (!this.pick.mode) this.pick.mode = "game";
      this.#setFound({ game: this.pick.game, url: p.url }, null);
    }
    this.#syncInputs();
    this.#preview();
  }

  #inputError(err) {
    if (err instanceof GameInputError) {
      if (err.code === "game_save") return L("Game.Error.gameSave", { game: err.message });
      return game.i18n.has(`OFMMC.Game.Error.${err.code}`) ? L(`Game.Error.${err.code}`) : L("Game.Error.unknown");
    }
    return String(err?.message ?? err);
  }

  #setFound(d, error, fileName = null) {
    const box = this.$(".ofmmc-game-found");
    const which = this.$(".ofmmc-game-which");
    const gen = this.$("[data-action=generate]");
    if (!box) return;
    if (error) {
      box.innerHTML = `<p class="ofmmc-bad"><i class="fas fa-triangle-exclamation"></i> ${esc(error)}</p>`;
      if (gen) gen.disabled = true;
      return;
    }
    if (d?.url && !d.title) {
      box.innerHTML = `<p><i class="fas fa-link"></i> ${esc(L("Game.FoundLink", { game: d.game ? gameName(d.game) : "?" }))}</p>`;
      if (which) { which.hidden = Boolean(d.game); const s = which.querySelector("select"); if (s && d.game) s.value = d.game; if (s && !d.game) this.pick.game = s.value; }
    } else {
      if (which) which.hidden = true;
      const grid = d.gridType === "hex-even-r" ? L("Game.HexGrid") : L("Game.SquareGrid");
      box.innerHTML = `<p><strong>${esc(gameName(d.game))}</strong> · ${esc(d.title ?? "")}${fileName ? ` <span class="ofmmc-muted">(${esc(fileName)})</span>` : ""}</p>
        <p class="ofmmc-muted">${esc(L("Game.FoundText", { cols: Math.round(d.cols), rows: Math.round(d.rows), grid, distance: d.distance, units: d.units }))}${d.view === "section" ? ` · ${esc(L("Game.Section"))}` : ""}</p>
        <p class="ofmmc-muted">${esc(d.hasPicture ? L("Game.WithPicture") : L("Game.NoPicture"))}</p>`;
    }
    if (gen) gen.disabled = this.pick.busy || !this.pick.game;
    if (!this.pick.nameTouched && d?.title) {
      this.pick.name = d.title;
      const n = this.$("[name=sceneName]");
      if (n) n.value = d.title;
    }
  }

  #syncInputs() {
    const d = this.pick.desc;
    const s = gridScale(d ? { grid: { distance: d.distance, units: d.units } } : null, this.pick.scale);
    const dist = this.$("[name=distance]");
    const units = this.$("[name=units]");
    if (dist && (d || this.pick.scale)) dist.value = s.distance;
    if (units && (d || this.pick.scale)) units.value = s.units;
    const pic = this.$('[name=gameMode][value="game"]');
    const canGame = !d || d.hasPicture || Boolean(this.regenerate && gamePictureOf(this.record));
    if (pic) {
      pic.disabled = !canGame;
      pic.closest("label")?.classList.toggle("ofmmc-off", !canGame);
      if (!canGame && this.pick.mode === "game") this.pick.mode = "draw";
    }
    for (const r of this.$$("[name=gameMode]")) r.checked = r.value === this.pick.mode;
    this.#scaleNote();
  }

  #scaleNote() {
    const el = this.$(".ofmmc-game-scale");
    const d = this.pick.desc;
    if (!el || !d) { if (el) el.textContent = ""; return; }
    const s = gridScale({ grid: { distance: d.distance, units: d.units } }, this.pick.scale);
    const w = Math.round(d.cols * this.pick.gridPx), h = Math.round(d.rows * this.pick.gridPx);
    el.textContent = L("Game.ScaleNote", {
      w, h, metresW: formatMetres(d.cols * s.distance * unitMetres(s.units)), metresH: formatMetres(d.rows * s.distance * unitMetres(s.units))
    }) + (w > 16384 || h > 16384 ? ` ${L("Error.too_big")}` : "");
  }

  async #preview() {
    if (!this.pick.input || !this.pick.game) return;
    this.previewAbort?.abort();
    const ctrl = new AbortController();
    this.previewAbort = ctrl;
    const img = this.$(".ofmmc-game-preview img");
    const empty = this.$(".ofmmc-game-empty");
    const counts = this.$(".ofmmc-game-counts");
    this.#setStatus(L("Picker.PreviewLoading"));
    try {
      const kept = gamePictureOf(this.record);
      const mode = this.pick.mode === "game" && this.regenerate && !this.pick.desc?.hasPicture && kept ? "draw" : this.pick.mode;
      const reply = await generatorClient().scene(this.pick.game, requestBody(this.pick.input, { gridPx: PREVIEW_PX, mode: mode ?? "auto" }), { signal: ctrl.signal, timeoutMs: 90000 });
      if (ctrl.signal.aborted) return;
      // a regenerated scene keeps its game picture: show it
      img.src = mode !== this.pick.mode && kept ? kept : reply.background;
      img.hidden = false;
      if (empty) empty.hidden = true;
      const m = reply.meta;
      if (!this.pick.desc && reply.scene) {
        // a link: now we know what it holds
        this.pick.desc = describeScene({ ...reply.scene, background: m.hasGamePicture ? "data:image/" : null });
        this.pick.game = m.source;
        this.#setFound(this.pick.desc, null);
        this.#syncInputs();
      }
      if (counts) counts.textContent = L("Game.Counts", { walls: m.counts.walls - m.counts.doors, doors: m.counts.doors, lights: m.counts.lights, notes: m.counts.notes });
      this.#setStatus("");
    } catch (err) {
      if (err?.code === "cancelled" || ctrl.signal.aborted) return;
      this.#setStatus("");
      this.#showError(err);
    }
  }

  async #generate() {
    if (this.pick.busy || !this.pick.input || !this.pick.game) return;
    if (this.regenerate) {
      const D2 = foundry.applications?.api?.DialogV2;
      const ok = D2 ? await D2.confirm({ window: { title: L("Picker.RegenerateConfirmTitle") }, content: `<p>${esc(L("Picker.RegenerateConfirm", { name: this.opts.scene.name }))}</p>`, rejectClose: false, modal: true }).catch(() => false) : true;
      if (!ok) return;
    }
    this.pick.busy = true;
    this.abort = new AbortController();
    this.#progress(true);
    this.#hideError();
    const notes = [];
    try {
      const result = await buildGameScene({
        input: this.pick.input, game: this.pick.game, gridPx: this.pick.gridPx, layers: { ...this.pick.layers },
        mode: this.pick.mode ?? "auto", scale: this.pick.scale, name: this.pick.name || null,
        scene: this.opts.scene ?? null, folder: this.opts.folder ?? null, client: generatorClient(), padding: setting("PADDING") ?? 0.1
      }, { signal: this.abort.signal, onStep: (s) => this.#step(s), onNote: (n) => notes.push(n) });
      this.lastScene = result.scene;
      this.#done(result, notes);
      ui.notifications.info(L("Done.notification", { name: result.scene.name }));
    } catch (err) {
      console.error(`${MODULE_ID} | game scene`, err);
      this.#progress(false);
      this.#showError(err);
    } finally {
      this.pick.busy = false;
      const gen = this.$("[data-action=generate]");
      if (gen) gen.disabled = false;
    }
  }

  #progress(on) {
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
      if (li.dataset.step === step) { li.className = "active"; seen = true; } else li.className = seen ? "" : "done";
    }
  }

  #done(result, notes) {
    for (const li of this.$$(".ofmmc-progress [data-step]")) li.className = "done";
    const box = this.$(".ofmmc-progress .ofmmc-done");
    if (!box) return;
    box.querySelector(".ofmmc-done-title").textContent = L("Done.title", { name: result.scene.name });
    box.querySelector(".ofmmc-done-counts").textContent = L("Done.counts", result.counts);
    box.querySelector(".ofmmc-done-notes").innerHTML = notes.map((n) => `<li>${esc(n)}</li>`).join("");
    box.removeAttribute("hidden");
    this.$(".ofmmc-progress .ofmmc-steps")?.setAttribute("hidden", "");
  }

  #errorText(err) {
    const code = err?.code;
    if (code && game.i18n.has(`OFMMC.Game.Error.${code}`)) return L(`Game.Error.${code}`, { detail: err.detail || err.message || "", game: err.message });
    if (err instanceof GeneratorError || code) {
      if (game.i18n.has(`OFMMC.Error.${code}`)) return L(`Error.${code}`, { url: setting("GENERATOR_URL"), detail: err.detail || err.message || "" });
    }
    return String(err?.message ?? err);
  }

  #showError(err) {
    const box = this.$(".ofmmc-error");
    if (!box) return ui.notifications.error(this.#errorText(err));
    box.innerHTML = `<i class="fas fa-triangle-exclamation"></i><div><p>${esc(this.#errorText(err))}</p></div>`;
    box.hidden = false;
  }

  #hideError() {
    const box = this.$(".ofmmc-error");
    if (box) { box.hidden = true; box.innerHTML = ""; }
  }

  #setStatus(text) {
    const el = this.$(".ofmmc-status");
    if (el) el.textContent = text ?? "";
  }

  static #onChooseFile() { this.$("[name=gameFile]")?.click(); }
  static #onRead() {
    const v = this.$("[name=gameInput]")?.value ?? "";
    if (this.fileInput && v === this.fileInput.name) this.#read(this.fileInput.text, this.fileInput.name);
    else this.#read(v);
  }
  static #onGenerate() { this.#generate(); }
  static #onCancel() { if (this.pick.busy) { this.abort?.abort(); return; } this.close(); }
  static #onViewScene() { this.lastScene?.view(); this.close(); }
  static #onConfigureScene() { this.lastScene?.sheet?.render(true); }
  static #onAgain() { this.$(".ofmmc-progress").hidden = true; if (this.regenerate) this.close(); }
}

export function openGamePicker(opts = {}) {
  const app = new GamePicker(opts);
  app.render(true);
  return app;
}
