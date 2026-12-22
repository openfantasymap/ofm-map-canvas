// Settings. The licence and MapTiler keys are client settings: they stay in the GM's browser
// and never reach players (world settings are sent to every client).

import { DEFAULT_GENERATOR } from "./generator.mjs";

export const MODULE_ID = "ofm-map-canvas";

export function setting(key) {
  try { return game.settings.get(MODULE_ID, key); } catch (_) { return undefined; }
}

export function registerSettings() {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, {
    name: `OFMMC.Settings.${key}.Name`, hint: `OFMMC.Settings.${key}.Hint`, config: true, ...data
  });

  reg("LICENCE_KEY", { scope: "client", type: String, default: "" });
  reg("GENERATOR_URL", { scope: "world", type: String, default: DEFAULT_GENERATOR });
  reg("MAPTILER_KEY", { scope: "client", type: String, default: "" });
  reg("UNITS", {
    scope: "world", type: String, default: "ft",
    choices: { ft: "OFMMC.Settings.UNITS.ft", m: "OFMMC.Settings.UNITS.m" }
  });
  reg("PRESET", {
    scope: "world", type: String, default: "encounter",
    choices: {
      encounter: "OFMMC.Preset.encounter", building: "OFMMC.Preset.building",
      town: "OFMMC.Preset.town", region: "OFMMC.Preset.region"
    }
  });
  reg("GRID_PX", { scope: "world", type: Number, default: 100, range: { min: 50, max: 300, step: 10 } });
  reg("PADDING", { scope: "world", type: Number, default: 0.1, range: { min: 0, max: 0.5, step: 0.05 } });
  reg("SCENE_FOLDER", { scope: "world", type: String, default: "FantasyMaps" });
  reg("TREE_IMAGE", { scope: "world", type: String, default: "", filePicker: "image" });
  reg("TABULA_LOCATION", { scope: "world", type: Boolean, default: true });
  // Scenes from our games in theripper93's 3D Canvas, when it is installed and on.
  reg("USE_3D_CANVAS", { scope: "world", type: Boolean, default: true });

  // Where the picker was last: reopens there.
  game.settings.register(MODULE_ID, "LAST_VIEW", { scope: "client", config: false, type: Object, default: {} });

  // 1.x settings, read once to migrate (hidden).
  for (const key of ["LICENSE", "DEFAULT_SCENE", "WORLD_TO_LOAD", "RENDER_MODE", "WIDTH", "HEIGHT"]) {
    game.settings.register(MODULE_ID, key, { scope: "world", config: false, type: key === "WIDTH" || key === "HEIGHT" ? Number : String, default: key === "WIDTH" || key === "HEIGHT" ? 0 : "" });
  }
}

/**
 * 1.x kept the licence key in a world setting (every player could read it). Move it to this GM's
 * browser and clear the world copy.
 */
export async function migrateLegacy() {
  if (!game.user.isGM) return;
  const old = setting("LICENSE");
  if (!old) return;
  if (!setting("LICENCE_KEY")) await game.settings.set(MODULE_ID, "LICENCE_KEY", old);
  await game.settings.set(MODULE_ID, "LICENSE", "");
  ui.notifications.info(game.i18n.localize("OFMMC.Note.licenceMoved"), { permanent: true });
}
