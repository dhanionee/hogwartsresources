"use strict";

(function () {
  const fs = require("node:fs");
  const path = require("node:path");
  const RESOURCE = "dh-progressbar";
  const CONFIG_PATH = path.join(__dirname, "..", "config.json");
  const DEFAULT_CFG = {
    defaults: {
      clothingMs: 1100,
      potionMs: 1800,
      foodMs: 1800,
      spellScrollMs: 2000,
    },
    items: {},
  };
  let cfg = { defaults: { ...DEFAULT_CFG.defaults }, items: {} };
  const active = new Map(); // playerId -> { id, startedAt, durationMs, timer, onComplete, onCancel }

  function loadConfig() {
    try {
      if (!fs.existsSync(CONFIG_PATH)) return cfg;
      const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
      if (raw && typeof raw === "object") {
        cfg = {
          defaults: {
            clothingMs: Math.max(250, Number(raw.defaults?.clothingMs) || DEFAULT_CFG.defaults.clothingMs),
            potionMs: Math.max(250, Number(raw.defaults?.potionMs) || DEFAULT_CFG.defaults.potionMs),
            foodMs: Math.max(250, Number(raw.defaults?.foodMs) || DEFAULT_CFG.defaults.foodMs),
            spellScrollMs: Math.max(250, Number(raw.defaults?.spellScrollMs) || DEFAULT_CFG.defaults.spellScrollMs),
          },
          items: raw.items && typeof raw.items === "object" ? { ...raw.items } : {},
        };
      }
    } catch (err) {
      console.warn(`[${RESOURCE}] Failed to load config.json:`, err?.message || err);
    }
    return cfg;
  }

  function getDuration(itemId, category) {
    const cat = String(category || "").toLowerCase();
    // All clothing shares a single configured duration.
    if (cat === "clothing") return cfg.defaults.clothingMs;
    const key = String(itemId || "").trim();
    if (key && Number.isFinite(Number(cfg.items[key]))) {
      return Math.max(250, Math.min(60000, Math.trunc(Number(cfg.items[key]))));
    }
    if (cat === "potion") return cfg.defaults.potionMs;
    if (cat === "food") return cfg.defaults.foodMs;
    if (cat === "spell") return cfg.defaults.spellScrollMs;
    return 1800;
  }

  function finish(player, id, ok) {
    if (!player) return false;
    const entry = active.get(player.id);
    if (!entry) return false;
    if (id && entry.id !== id) return false;
    active.delete(player.id);
    clearTimeout(entry.timer);
    if (ok) {
      try { entry.onComplete?.(); } catch (err) { console.warn(`[${RESOURCE}] onComplete error:`, err?.message || err); }
    } else {
      try { entry.onCancel?.(); } catch (err) { console.warn(`[${RESOURCE}] onCancel error:`, err?.message || err); }
    }
    return true;
  }

  function start(player, options = {}) {
    if (!player?.connected) return false;
    if (active.has(player.id)) {
      finish(player, null, false);
    }
    const durationMs = Math.max(250, Math.min(60000, Math.trunc(Number(options.durationMs) || 2000)));
    const label = String(options.label || "").trim().slice(0, 64);
    const id = String(options.id || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`);
    const entry = {
      id,
      startedAt: Date.now(),
      durationMs,
      onComplete: typeof options.onComplete === "function" ? options.onComplete : null,
      onCancel: typeof options.onCancel === "function" ? options.onCancel : null,
      timer: setTimeout(() => finish(player, id, true), durationMs + 300),
    };
    active.set(player.id, entry);
    player.emit("dh-progressbar:start", JSON.stringify({ id, label, durationMs }));
    return true;
  }

  function stop(player) {
    if (!player?.connected) return false;
    finish(player, null, false);
    player.emit("dh-progressbar:stop", "{}");
    return true;
  }

  Events.onClient("dh-progressbar:completed", (player, raw) => {
    if (!player) return;
    let d = raw;
    if (typeof raw === "string") {
      try { d = JSON.parse(raw); } catch { d = {}; }
    }
    const entry = active.get(player.id);
    if (!entry) return;
    if (d?.id && entry.id !== d.id) return;
    if (Date.now() - entry.startedAt < entry.durationMs - 250) return;
    finish(player, entry.id, true);
  });

  Events.onClient("dh-progressbar:cancelled", (player, raw) => {
    if (!player) return;
    let d = raw;
    if (typeof raw === "string") {
      try { d = JSON.parse(raw); } catch { d = {}; }
    }
    finish(player, d?.id || null, false);
  });

  Events.on("playerDisconnect", (player) => {
    if (player) finish(player, null, false);
  });

  Events.on("resourceStop", (name) => {
    if (name !== RESOURCE) return;
    for (const [, entry] of active) clearTimeout(entry.timer);
    active.clear();
  });

  if (typeof Exports !== "undefined" && typeof Exports.register === "function") {
    Exports.register("start", start);
    Exports.register("stop", stop);
    Exports.register("getDuration", getDuration);
  }

  Events.on("resourceStart", (name) => {
    if (name !== RESOURCE) return;
    loadConfig();
    console.log(`[${RESOURCE}] ready (exports: start, stop, getDuration; X to cancel)`);
  });
})();
