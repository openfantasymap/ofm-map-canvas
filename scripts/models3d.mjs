// The models a 3D scene shows, copied from the game's site into the Foundry data folder as one
// self-contained GLB each (ofm-scenes/<game>/<path on the site, .glb>): a .gltf's .bin and the
// textures a model uses are packed into it, since Foundry uploads .glb but not .bin. A model
// already there is used as it is (read back only for its size). Foundry's FilePicker and fetch
// are passed in: the tests run it with fakes.

import { glbPath, gltfBounds, gltfDependencies, modelTarget, packGlb, readGltf } from "./canvas3d.mjs";

export const MAX_MODEL_BYTES = 40_000_000;

export class ModelError extends Error {
  constructor(code, message, detail = "") {
    super(message);
    this.name = "ModelError";
    this.code = code;
    this.detail = detail;
  }
}

/**
 * Copies the models (readThree's) into the data folder.
 * @returns Map src → { path (in the data folder), bounds (gltfBounds) }, with `failed`: the
 *          models that could not be copied, and why.
 */
export async function ensureModels(three, game, { fp, fetchImpl = globalThis.fetch?.bind(globalThis), source = "data", onProgress = () => {}, concurrency = 4 } = {}) {
  const listings = new Map(); // folder → Set of file names, or null when it is not there
  const out = new Map();
  const failed = [];

  async function listing(dir) {
    if (!listings.has(dir)) {
      listings.set(dir, (async () => {
        try {
          const res = await fp.browse(source, dir);
          return new Set((res?.files ?? []).map((f) => decodeName(String(f).split("/").pop())));
        } catch (_) { return null; }
      })());
    }
    return listings.get(dir);
  }

  const making = new Map();
  function mkdirs(dir) {
    const parts = dir.split("/");
    let chain = Promise.resolve();
    for (let i = 1; i <= parts.length; i++) {
      const d = parts.slice(0, i).join("/");
      if (!making.has(d)) {
        const prevStep = chain;
        making.set(d, prevStep.then(async () => {
          if ((await listing(d)) !== null) return;
          try { await fp.createDirectory(source, d, {}); } catch (_) { /* there already */ }
          listings.set(d, Promise.resolve(new Set()));
        }));
      }
      chain = making.get(d);
    }
    return chain;
  }

  async function download(url) {
    let res;
    try { res = await fetchImpl(url); } catch (err) { throw new ModelError("fetch", `could not fetch ${url}`, String(err?.message ?? err)); }
    if (!res?.ok) throw new ModelError("fetch", `${url} answered ${res?.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > MAX_MODEL_BYTES) throw new ModelError("too_big", `${url} is too big`);
    return buf;
  }

  async function one(m) {
    const target = modelTarget(game, glbPath(m.src));
    const dir = target.slice(0, target.lastIndexOf("/"));
    const name = target.slice(target.lastIndexOf("/") + 1);
    if ((await listing(dir))?.has(name)) {
      // there already: read it back from Foundry for its size
      const g = readGltf(await download(target));
      return { path: target, bounds: g ? gltfBounds(g.json) : null };
    }
    const g = readGltf(await download(m.url));
    if (!g) throw new ModelError("not_gltf", `${m.url} is not a glTF model`);
    const files = new Map();
    for (const d of gltfDependencies(g.json)) files.set(d, await download(new URL(d, m.url).href));
    const bytes = packGlb(g, files);
    await mkdirs(dir);
    const res = await fp.upload(source, dir, new File([bytes], name, { type: "model/gltf-binary" }), {}, { notify: false });
    if (res === false || res?.status === "error") throw new ModelError("upload", `could not upload ${target}`, res?.message ?? "");
    (await listing(dir))?.add(name);
    return { path: res?.path ?? target, bounds: gltfBounds(g.json) };
  }

  const srcs = [...new Map(three.models.map((m) => [m.src, m])).values()];
  const queue = [...srcs];
  let n = 0;
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length) {
      const m = queue.shift();
      try { out.set(m.src, await one(m)); } catch (err) { failed.push({ src: m.src, code: err?.code ?? "error", message: String(err?.message ?? err) }); }
      onProgress(++n, srcs.length);
    }
  });
  await Promise.all(workers);
  out.failed = failed;
  return out;
}

function decodeName(s) {
  try { return decodeURIComponent(s); } catch (_) { return s; }
}
