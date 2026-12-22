// A fake Foundry, enough for buildGameScene (scripts/game-builder.mjs) to run in Node: globals for
// game, CONST, Hooks, Scene, Folder, JournalEntry, FilePicker and ui, and a log of every call that
// would touch the world. Not Foundry: it checks what we send, not what Foundry does with it.

export function installFakeFoundry({ modules = {}, settings = {}, files = {} } = {}) {
  const log = [];
  const uploaded = new Map(Object.entries(files)); // path → bytes (Uint8Array)
  let n = 0;
  const id = (p) => `${p}${String(++n).padStart(4, "0")}`;

  const embedded = () => ({ docs: [], filter(f) { return this.docs.filter(f); } });
  const makeScene = (data) => {
    const s = {
      id: id("Scene"), ...structuredClone(data), isView: false,
      walls: embedded(), lights: embedded(), tiles: embedded(), notes: embedded(),
      getDimensions: () => ({ sceneX: Math.round((data.padding ?? 0) * data.width), sceneY: Math.round((data.padding ?? 0) * data.height) }),
      async update(d) { log.push(["Scene.update", structuredClone(d)]); Object.assign(s, structuredClone(d)); return s; },
      async setFlag(scope, key, v) { log.push(["Scene.setFlag", scope, key, structuredClone(v)]); s.flags ??= {}; (s.flags[scope] ??= {})[key] = v; },
      getFlag(scope, key) { return s.flags?.[scope]?.[key]; },
      async createEmbeddedDocuments(type, docs) {
        log.push([`create.${type}`, structuredClone(docs)]);
        const coll = { Wall: s.walls, AmbientLight: s.lights, Tile: s.tiles, Note: s.notes }[type];
        const made = docs.map((d) => ({ id: id(type), ...structuredClone(d), getFlag(scope, key) { return this.flags?.[scope]?.[key]; } }));
        coll?.docs.push(...made);
        return made;
      },
      async deleteEmbeddedDocuments(type, ids) {
        log.push([`delete.${type}`, [...ids]]);
        const coll = { Wall: s.walls, AmbientLight: s.lights, Tile: s.tiles, Note: s.notes }[type];
        if (coll) coll.docs = coll.docs.filter((d) => !ids.includes(d.id));
      },
      async createThumbnail() { return { thumb: "thumb.webp" }; }
    };
    return s;
  };

  const journals = [];
  const folders = [];
  globalThis.game = {
    user: { isGM: true },
    modules: new Map(Object.entries(modules).map(([k, v]) => [k, { id: k, active: true, ...v }])),
    settings: {
      get(mod, key) {
        const k = `${mod}.${key}`;
        if (!(k in settings)) throw new Error(`setting ${k} is not registered`);
        return settings[k];
      }
    },
    i18n: { has: () => false, localize: (k) => k, format: (k, d) => `${k} ${JSON.stringify(d ?? {})}`, lang: "en" },
    folders: { find: (f) => folders.find(f) },
    journal: { get: (jid) => journals.find((j) => j.id === jid) ?? null, find: (f) => journals.find(f) }
  };
  globalThis.CONST = {
    GRID_TYPES: { GRIDLESS: 0, SQUARE: 1, HEXODDR: 2, HEXEVENR: 3, HEXODDQ: 4, HEXEVENQ: 5 },
    WALL_SENSE_TYPES: { NONE: 0, LIMITED: 10, NORMAL: 20 },
    WALL_MOVEMENT_TYPES: { NONE: 0, NORMAL: 20 },
    WALL_DOOR_TYPES: { NONE: 0, DOOR: 1 }
  };
  const hooks = [];
  globalThis.Hooks = {
    once: () => 1, off: () => {}, callAll: (name, ...args) => { hooks.push(name); log.push(["hook", name]); }
  };
  globalThis.Folder = { implementation: { async create(d) { const f = { id: id("Folder"), ...d }; folders.push(f); log.push(["Folder.create", structuredClone(d)]); return f; } } };
  globalThis.Scene = { implementation: { async create(d) { log.push(["Scene.create", structuredClone(d)]); return makeScene(d); } } };
  globalThis.JournalEntry = {
    implementation: {
      async create(d) {
        log.push(["JournalEntry.create", structuredClone(d)]);
        const j = {
          id: id("JournalEntry"), ...structuredClone(d),
          async update(u) { log.push(["JournalEntry.update", structuredClone(u)]); Object.assign(j, structuredClone(u)); return j; },
          pages: { contents: [] }
        };
        journals.push(j);
        return j;
      }
    }
  };
  const FilePicker = {
    async createDirectory(source, path) { log.push(["FilePicker.createDirectory", source, path]); return path; },
    async upload(source, dir, file) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const path = `${dir}/${file.name}`;
      uploaded.set(path, bytes);
      log.push(["FilePicker.upload", source, dir, file.name, file.type, bytes.length]);
      return { status: "success", path };
    },
    async browse(source, dir) {
      log.push(["FilePicker.browse", source, dir]);
      const files = [...uploaded.keys()].filter((p) => p.slice(0, p.lastIndexOf("/")) === dir);
      const dirs = [...new Set([...uploaded.keys()].filter((p) => p.startsWith(dir + "/")).map((p) => p.slice(dir.length + 1).split("/")).filter((s) => s.length > 1).map((s) => `${dir}/${s[0]}`))];
      if (!files.length && !dirs.length && ![...uploaded.keys()].some((p) => p.startsWith(dir + "/"))) throw new Error(`no folder ${dir}`);
      return { target: dir, files, dirs };
    }
  };
  globalThis.FilePicker = FilePicker;
  globalThis.foundry = { applications: { apps: { FilePicker: { implementation: FilePicker } } } };
  globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };
  return { log, uploaded, journals, folders, hooks };
}

/** A generator client that answers with a fixed reply (and remembers the request). */
export function fakeClient(reply) {
  const calls = [];
  return {
    base: "https://g.example",
    calls,
    async scene(game, body) { calls.push({ game, body: structuredClone(body) }); return structuredClone(reply); }
  };
}

/** The reply POST /scene/{game} gives for a description (scenes.to_vectors, in JS, edges on). */
export function generatorReply(desc, gridPx = 100, { background = true } = {}) {
  const k = gridPx;
  const [cols, rows] = desc.size;
  const width = Math.max(16, Math.round(cols * k)), height = Math.max(16, Math.round(rows * k));
  const r1 = (v) => Math.round(v * 10) / 10;
  const kinds = { edge: [20, 20, 20, 20, 0], wall: [20, 20, 20, 20, 0], door: [20, 20, 20, 20, 1], window: [20, 0, 0, 10, 0], fence: [20, 10, 10, 0, 0], water: [20, 0, 0, 0, 0] };
  const wall = (c, kind) => {
    const [move, sight, light, sound, door] = kinds[kind];
    const w = { c: c.map(r1), kind, move, sight, light, sound };
    if (door) w.door = door;
    return w;
  };
  const walls = [[0, 0, width, 0], [width, 0, width, height], [width, height, 0, height], [0, height, 0, 0]].map((c) => wall(c, "edge"));
  for (const w of desc.walls ?? []) walls.push(wall(w.c.map((v) => v * k), w.kind ?? "wall"));
  const lights = (desc.lights ?? []).map((l) => ({
    x: r1(l.x * k), y: r1(l.y * k), radius_m: l.bright_m, bright_m: l.bright_m, dim_m: l.dim_m, color: l.color ?? null, kind: l.kind ?? null,
    config: { bright: r1(l.bright_m * 3.281), dim: r1(l.dim_m * 3.281) }
  }));
  const { background: _bg, ...scene } = desc;
  return {
    walls, lights, trees: [], tiles: [], tokens: [],
    notes: (desc.notes ?? []).map((n) => ({ x: r1(n.x * k), y: r1(n.y * k), text: n.text })),
    meta: {
      version: "test", source: desc.source, title: desc.title, width, height,
      grid: { type: desc.grid.type, size: gridPx, distance: desc.grid.distance, units: desc.grid.units, cols, rows },
      metres_per_pixel: 1.524 / gridPx, counts: { walls: walls.length, lights: lights.length, doors: walls.filter((w) => w.kind === "door").length, props: 0, notes: 0 },
      notes: [], backgroundMode: "draw", hasGamePicture: false
    },
    scene, code: "ofm1.TESTCODE",
    background: background ? "data:image/jpeg;base64,/9j/AA==" : null
  };
}
