"use strict";

(() => {
  const fs = require("node:fs");
  const path = require("node:path");

  const RESOURCE = "dh-animagus";
  const CONFIG_PATH = path.join(__dirname, "..", "config.json");
  const STORE_PATH = path.resolve(process.cwd(), "data", "dh-animagus.json");

  const MIGRATIONS = [
    {
      version: 1,
      name: "create animagus registry table",
      statements: [
        `CREATE TABLE IF NOT EXISTS dh_animagus_registry (
          owner_key VARCHAR(96) NOT NULL PRIMARY KEY,
          species VARCHAR(48) NOT NULL,
          look VARCHAR(24) NOT NULL DEFAULT 'species',
          color VARCHAR(48) DEFAULT NULL,
          size DOUBLE NOT NULL DEFAULT 1.0,
          patronus VARCHAR(32) NOT NULL DEFAULT 'stag',
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      ]
    }
  ];

  const DEFAULT_CONFIG = {
    cooldownMs: 5000,
    patronusCooldownMs: 8000,
    disableDamageInForm: true,
    transformLeadMs: 480,
    revertClipDelayMs: 260,
    flightSpeedCmPerSec: 1150,
    defaultPatronus: "stag",
    sound: {
      banks: ["spells_animagus_akb", "ambientcreatures_animagus_akb"],
      transform: "wolf_animagus_spawn"
    },
    animations: {
      toAnimal: "/Game/Animation/Human/Hu_BM_Spell_Animagus_2Cat_anm.Hu_BM_Spell_Animagus_2Cat_anm",
      toHuman: "/Game/Animation/Human/Hu_BM_Spell_Animagus_fromCat_anm.Hu_BM_Spell_Animagus_fromCat_anm"
    },
    vfx: {
      transform: "/Game/VFX/Enemies/Dark_Wizards/VFX_P_CritFinisherEnemy_TransformSwirl.VFX_P_CritFinisherEnemy_TransformSwirl",
      transformBurst: "/Game/VFX/Potions/Polyjuice/VFX_NS_Polyjuice_Poof.VFX_NS_Polyjuice_Poof",
      transformRing: "/Game/VFX/Niagara/MechanicsFX/Transfiguration/VFX_NS_Swirl_Expand.VFX_NS_Swirl_Expand",
      transformFinish: "/Game/VFX/Particles/Magic/Apparition/P_Apparate.P_Apparate",
      patronusSpawn: "/Game/VFX/UI/Patronus/VFX_NS_Patronus_Spawn.VFX_NS_Patronus_Spawn",
      patronusGlow: "/Game/VFX/MasterMaterials/MaterialInstance/VFX_MI_CIN_Glow_Patronus.VFX_MI_CIN_Glow_Patronus"
    },
    aliases: {
      cat: { species: "Kneazle", look: "cat", size: 1.0 },
      wolf: { species: "AnimagusWolf", look: "species", size: 1.0 },
      owl: { species: "Owl", look: "species", size: 1.0 },
      eagle: { species: "GoldenEagle", look: "species", size: 1.0 },
      stag: { species: "Deer", look: "species", size: 1.0 },
      hippogriff: { species: "Hippogriff", look: "species", size: 0.9 },
      thestral: { species: "Thestral", look: "species", size: 0.9 },
      niffler: { species: "Niffler", look: "species", size: 1.0 }
    },
    patronus: {
      stag: {
        label: "Stag",
        mesh: "/Game/RiggedObjects/Characters/Creatures/Stag/SK_DeerStag.SK_DeerStag",
        animation: "/Game/Animation/Creatures/Deer/Deer_BM_Gallop_anm.Deer_BM_Gallop_anm",
        scale: 1.0,
        speed: 900,
        ttl: 3.5,
        yawOffset: -90
      }
    }
  };

  let config = DEFAULT_CONFIG;
  let dbReady = false;
  let patronusSeq = 0;

  const lastTransformAt = new Map();
  const lastPatronusAt = new Map();
  const pendingTimers = new Map();
  const flyingPlayers = new Set();
  const flewSinceTransform = new Set();
  const registryCache = new Map();
  let speciesInfoCache = null;

  function loadConfig() {
    try {
      if (!fs.existsSync(CONFIG_PATH)) return DEFAULT_CONFIG;
      const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
      return {
        ...DEFAULT_CONFIG,
        ...raw,
        sound: { ...DEFAULT_CONFIG.sound, ...(raw.sound || {}) },
        animations: { ...DEFAULT_CONFIG.animations, ...(raw.animations || {}) },
        vfx: { ...DEFAULT_CONFIG.vfx, ...(raw.vfx || {}) },
        aliases: { ...DEFAULT_CONFIG.aliases, ...(raw.aliases || {}) },
        patronus: raw.patronus && typeof raw.patronus === "object" ? raw.patronus : DEFAULT_CONFIG.patronus
      };
    } catch (err) {
      console.warn(`[${RESOURCE}] Failed to read config.json:`, err?.message || err);
      return DEFAULT_CONFIG;
    }
  }

  function safeImport(name) {
    try { return Imports.get(name); } catch (_) { return null; }
  }

  function getDb() {
    const db = safeImport("dh-mysql");
    if (!db || typeof db.query !== "function" || typeof db.update !== "function") return null;
    return db;
  }

  async function initDatabase() {
    const db = getDb();
    if (!db) return false;
    if (typeof db.ready === "function" && !(await db.ready())) return false;
    await db.migrate(RESOURCE, MIGRATIONS);
    const rows = await db.query("SELECT owner_key, species, look, color, size, patronus FROM dh_animagus_registry");
    registryCache.clear();
    for (const r of rows) {
      registryCache.set(r.owner_key, {
        species: String(r.species),
        look: String(r.look || "species"),
        color: r.color ? String(r.color) : undefined,
        size: Number(r.size) || 1.0,
        patronus: String(r.patronus || config.defaultPatronus)
      });
    }
    dbReady = true;
    return true;
  }

  function safeNotify(player, title, message, type) {
    if (!player?.connected) return;
    const notify = safeImport("dh-notify");
    if (notify && typeof notify.send === "function") {
      try {
        notify.send(player, title, message, type);
        return;
      } catch (_) {}
    }
    try { player.sendChat?.(`[Animagus] ${title}: ${message}`); } catch (_) {}
  }

  function getOwnerKey(player) {
    if (!player) return null;
    const core = safeImport("dh-core");
    try {
      const session = core?.sessions?.get?.(player);
      const charId = session?.character?.id;
      if (charId !== undefined && charId !== null && String(charId).trim() !== "") return `char:${charId}`;
      const accId = session?.account?.id;
      if (accId !== undefined && accId !== null && String(accId).trim() !== "") return `acc:${accId}`;
    } catch (_) {}
    const name = String(player.name || player.displayName || "").trim();
    if (name) return `name:${name.toLowerCase()}`;
    return `id:${player.id}`;
  }

  function getSpeciesCatalog() {
    if (speciesInfoCache !== null) return speciesInfoCache;
    speciesInfoCache = new Map();
    try {
      if (typeof Player !== "undefined" && typeof Player.animalForms === "function") {
        for (const entry of Player.animalForms()) {
          if (entry && entry.id) speciesInfoCache.set(String(entry.id).toLowerCase(), entry);
        }
      }
    } catch (_) {}
    return speciesInfoCache;
  }

  function resolveFormSpec(rawInput, rawSize, rawColor) {
    const token = String(rawInput || "").trim().toLowerCase();
    if (!token) return null;
    const alias = config.aliases?.[token];
    const speciesName = alias ? alias.species : String(rawInput).trim();
    const look = alias?.look || "species";
    const info = getSpeciesCatalog().get(speciesName.toLowerCase());
    if (!info) return null;

    const sizeNum = Number(rawSize);
    const size = Number.isFinite(sizeNum) && sizeNum > 0
      ? Math.max(0.25, Math.min(3.0, sizeNum))
      : (Number(alias?.size) || 1.0);

    const spec = { species: info.id, look, size, canFly: Boolean(info.canFly) };
    if (rawColor) {
      const wanted = String(rawColor).trim();
      const valid = Array.isArray(info.colors) ? info.colors.find((c) => c && c.id === wanted) : null;
      if (valid) spec.color = valid.id;
    }
    return spec;
  }

  let fxSeq = 0;

  function playFxAtPlayer(player, fxPath, ttl, zOffset) {
    if (!player?.connected || !fxPath || typeof Fx === "undefined" || typeof Fx.create !== "function") return;
    const loc = typeof player.location === "function" ? player.location() : player.position;
    if (!loc) return;
    try {
      const fx = Fx.create(`dh_animagus_${++fxSeq}_${player.id}`, fxPath, {
        x: Number(loc.x) || 0,
        y: Number(loc.y) || 0,
        z: (Number(loc.z) || 0) + (Number.isFinite(zOffset) ? zOffset : 90),
        scale: 1,
        ttl: ttl || 3,
        streamRange: 25000
      });
      if (fx && typeof fx.setVirtualWorld === "function") {
        fx.setVirtualWorld(Number(player.virtualWorld) || 0, String(loc.areaId || "Overland"));
      }
    } catch (_) {}
  }

  function playTransformSound(player) {
    const ev = config.sound?.transform;
    if (!player?.connected || !ev || typeof Audio === "undefined" || typeof Audio.playSoundAt !== "function") return;
    const loc = typeof player.location === "function" ? player.location() : player.position;
    if (!loc) return;
    try {
      Audio.playSoundAt(ev, Number(loc.x) || 0, Number(loc.y) || 0, Number(loc.z) || 0, {
        range: 3500,
        virtualWorld: Number(player.virtualWorld) || 0,
        map: String(loc.areaId || "Overland")
      });
    } catch (_) {}
  }

  function setFlight(player, on) {
    if (!player) return;
    const pid = Number(player.id);
    if (on) {
      flyingPlayers.add(pid);
      flewSinceTransform.add(pid);
    } else {
      flyingPlayers.delete(pid);
    }
    if (player.connected) {
      player.emit("dh-animagus:fly", JSON.stringify({ on: Boolean(on), speed: Number(config.flightSpeedCmPerSec) || 1150 }));
    }
  }

  function clearPending(pid) {
    const t = pendingTimers.get(pid);
    if (t) {
      clearTimeout(t);
      pendingTimers.delete(pid);
    }
  }

  function playTransformVfxCombo(player, stage) {
    if (!player?.connected) return;
    if (stage === "start") {
      playFxAtPlayer(player, config.vfx.transform, 2.6);
      playFxAtPlayer(player, config.vfx.transformRing, 2.2);
      playFxAtPlayer(player, config.vfx.transformBurst, 2.6);
    } else {
      playFxAtPlayer(player, config.vfx.transformFinish || config.vfx.transformBurst, 2.4);
    }
  }

  function revertPlayer(player, silent) {
    if (!player?.connected) return false;
    const pid = Number(player.id);
    clearPending(pid);
    const active = typeof player.getAnimalForm === "function" ? player.getAnimalForm() : null;
    if (!active) {
      if (flyingPlayers.has(pid)) setFlight(player, false);
      return false;
    }

    if (flyingPlayers.has(pid)) setFlight(player, false);

    playTransformVfxCombo(player, "start");
    playTransformSound(player);

    const finalizeRevert = () => {
      if (!player.connected) return;
      const hadFlight = flyingPlayers.has(pid) || flewSinceTransform.has(pid);
      const loc = typeof player.location === "function" ? player.location() : player.position;
      try { player.setAnimalForm(null); } catch (_) {}
      try { player.setDamageGivenMultiplier?.(1); } catch (_) {}
      flyingPlayers.delete(pid);
      flewSinceTransform.delete(pid);
      player.emit("dh-animagus:fly", JSON.stringify({ on: false }));
      if (hadFlight && loc && typeof player.teleport === "function") {
        try {
          player.teleport(Number(loc.x) || 0, Number(loc.y) || 0, (Number(loc.z) || 0) + 20, {
            yaw: Number.isFinite(Number(loc.yaw)) ? Number(loc.yaw) : undefined,
            snapToGround: true,
            groundSnapDistance: 20000
          });
        } catch (_) {}
      }
      playTransformVfxCombo(player, "finish");
      player.emit("dh-animagus:dodge", JSON.stringify({ enabled: true }));
      setTimeout(() => {
        if (player.connected && !flyingPlayers.has(pid)) {
          player.emit("dh-animagus:restore", "{}");
        }
      }, 300);
      const revertClip = config.animations.toHuman || config.animations.fromWolf;
      if (revertClip) {
        const revertDelayMs = Math.max(150, Number(config.revertClipDelayMs) || 260);
        setTimeout(() => {
          if (player.connected) {
            player.emit("dh-animagus:clip", JSON.stringify({ path: revertClip }));
          }
        }, revertDelayMs);
      }
      if (!silent) safeNotify(player, "Animagus", "You returned to your human form.", "info");
    };

    if (silent) {
      finalizeRevert();
    } else {
      const leadMs = Math.max(180, Number(config.transformLeadMs) || 480);
      pendingTimers.set(pid, setTimeout(() => {
        pendingTimers.delete(pid);
        finalizeRevert();
      }, leadMs));
    }
    return true;
  }

  function setAnimagusForm(player, spec, opts = {}) {
    if (!player?.connected || typeof player.setAnimalForm !== "function") {
      return { ok: false, error: "Animal forms are unavailable on this server build." };
    }
    const pid = Number(player.id);
    if (!opts.skipCooldown) {
      const wait = config.cooldownMs - (Date.now() - (lastTransformAt.get(pid) || 0));
      if (wait > 0) return { ok: false, error: `Please wait ${Math.ceil(wait / 1000)}s before transforming again.` };
    }

    clearPending(pid);
    if (flyingPlayers.has(pid)) setFlight(player, false);

    const clip = config.animations.toAnimal || config.animations.toCat || "";
    if (clip) player.emit("dh-animagus:clip", JSON.stringify({ path: clip }));
    playTransformVfxCombo(player, "start");
    playTransformSound(player);

    if (!opts.skipCooldown) lastTransformAt.set(pid, Date.now());

    const leadMs = clip ? Math.max(0, Number(config.transformLeadMs) || 480) : 220;
    pendingTimers.set(pid, setTimeout(() => {
      pendingTimers.delete(pid);
      if (!player.connected) return;
      try {
        if (!spec.canFly) {
          flyingPlayers.delete(pid);
          player.emit("dh-animagus:fly", JSON.stringify({ on: false }));
        }
        const formOpts = { species: spec.species, look: spec.look || "species", size: spec.size || 1.0 };
        if (spec.color) formOpts.color = spec.color;
        player.setAnimalForm(formOpts);
        playTransformVfxCombo(player, "finish");
        if (config.disableDamageInForm && typeof player.setDamageGivenMultiplier === "function") {
          player.setDamageGivenMultiplier(0);
        }
        player.emit("dh-animagus:dodge", JSON.stringify({ enabled: false }));
        const flyHint = spec.canFly ? " Use Take Flight to soar." : "";
        safeNotify(player, "Animagus", `Transformed into ${spec.species}.${flyHint}`, "success");
      } catch (err) {
        safeNotify(player, "Animagus", `Transform failed: ${err?.message || err}`, "error");
      }
    }, leadMs));

    return { ok: true, species: spec.species, canFly: Boolean(spec.canFly) };
  }

  function summonPatronus(player, rawKey, opts = {}) {
    if (!player?.connected) return { ok: false, error: "Player disconnected." };
    const pid = Number(player.id);
    if (!opts.skipCooldown) {
      const wait = config.patronusCooldownMs - (Date.now() - (lastPatronusAt.get(pid) || 0));
      if (wait > 0) return { ok: false, error: `Patronus cooling down (${Math.ceil(wait / 1000)}s).` };
    }
    const key = String(rawKey || config.defaultPatronus || "stag").trim().toLowerCase();
    const pSpec = config.patronus?.[key] || config.patronus?.[config.defaultPatronus] || DEFAULT_CONFIG.patronus.stag;
    if (!pSpec?.mesh || typeof WorldObject === "undefined") {
      return { ok: false, error: "Patronus assets unavailable." };
    }
    const loc = typeof player.location === "function" ? player.location() : player.position;
    if (!loc) return { ok: false, error: "Player position is not ready." };

    if (!opts.skipCooldown) lastPatronusAt.set(pid, Date.now());

    const heading = Number(loc.yaw) || 0;
    const rad = heading * (Math.PI / 180);
    const spawnOpts = {
      x: Number(loc.x) + Math.cos(rad) * 110,
      y: Number(loc.y) + Math.sin(rad) * 110,
      z: Number(loc.z),
      pitch: 0,
      yaw: heading + (Number(pSpec.yawOffset) || -90),
      roll: 0,
      scale: Number(pSpec.scale) || 1.0,
      collision: false,
      material: config.vfx.patronusGlow,
      motion: { speed: Number(pSpec.speed) || 900, heading, followGround: true },
      ttl: Number(pSpec.ttl) || 3.5,
      shrinkOut: 0.45,
      startFx: config.vfx.patronusSpawn,
      endFx: config.vfx.patronusSpawn
    };
    if (pSpec.animation) spawnOpts.animation = pSpec.animation;

    try {
      const obj = WorldObject.create(`dh_patronus_${++patronusSeq}`, pSpec.mesh, spawnOpts);
      if (obj && typeof obj.setVirtualWorld === "function") {
        obj.setVirtualWorld(Number(player.virtualWorld) || 0, String(loc.areaId || "Overland"));
      }
      safeNotify(player, "Expecto Patronum!", `Summoned a ${pSpec.label || key} Patronus.`, "info");
      return { ok: true, patronus: key };
    } catch (err) {
      return { ok: false, error: `Could not summon Patronus: ${err?.message || err}` };
    }
  }

  function loadJsonStore() {
    try {
      if (!fs.existsSync(STORE_PATH)) return;
      const raw = JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
      if (raw && typeof raw === "object") {
        for (const [k, v] of Object.entries(raw)) {
          if (v && typeof v === "object" && v.species) registryCache.set(k, v);
        }
      }
    } catch (err) {
      console.warn(`[${RESOURCE}] Failed to read local JSON store:`, err?.message || err);
    }
  }

  function saveJsonStore() {
    try {
      fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
      fs.writeFileSync(STORE_PATH, JSON.stringify(Object.fromEntries(registryCache), null, 2), "utf8");
    } catch (err) {
      console.warn(`[${RESOURCE}] Failed to save local JSON store:`, err?.message || err);
    }
  }

  async function saveRegistry(ownerKey, entry) {
    registryCache.set(ownerKey, entry);
    const db = getDb();
    if (!db || !dbReady) {
      saveJsonStore();
      return;
    }
    try {
      await db.update(
        `INSERT INTO dh_animagus_registry (owner_key, species, look, color, size, patronus)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE species = VALUES(species), look = VALUES(look), color = VALUES(color), size = VALUES(size), patronus = VALUES(patronus)`,
        [ownerKey, entry.species, entry.look || "species", entry.color || null, entry.size || 1.0, entry.patronus || config.defaultPatronus]
      );
    } catch (err) {
      console.warn(`[${RESOURCE}] Failed to save registry:`, err?.message || err);
    }
  }

  function buildUiPayload(player, notice, noticeKind) {
    const ownerKey = getOwnerKey(player);
    const catalog = getSpeciesCatalog();
    const active = typeof player?.getAnimalForm === "function" ? player.getAnimalForm() : null;
    const activeInfo = active ? catalog.get(String(active.species).toLowerCase()) : null;
    const registered = registryCache.get(ownerKey) || null;

    const forms = Object.entries(config.aliases || {}).map(([key, alias]) => {
      const info = catalog.get(String(alias.species).toLowerCase());
      const label = key.charAt(0).toUpperCase() + key.slice(1);
      return {
        key,
        label,
        species: info ? info.id : alias.species,
        look: alias.look || "species",
        size: Number(alias.size) || 1.0,
        canFly: Boolean(info?.canFly),
        icon: String(alias.icon || "")
      };
    });

    const patronusList = Object.entries(config.patronus || {}).map(([id, spec]) => ({
      id,
      label: String(spec.label || id)
    }));

    return {
      forms,
      patronusList,
      activeForm: active ? { species: active.species, size: active.size } : null,
      activeCanFly: Boolean(activeInfo?.canFly),
      flying: flyingPlayers.has(Number(player?.id)),
      registered,
      boundPatronus: registered?.patronus || config.defaultPatronus,
      notice: notice || "",
      noticeKind: noticeKind || ""
    };
  }

  function pushUi(player, open, notice, noticeKind) {
    if (!player?.connected) return;
    player.emit(open ? "dh-animagus:open" : "dh-animagus:sync", JSON.stringify(buildUiPayload(player, notice, noticeKind)));
  }

  function handleCommand(player, message, command, args) {
    if (!player?.connected) return;
    const cmd = String(command || "").toLowerCase();
    const list = Array.isArray(args) ? args.map(String) : [];

    if (cmd === "animagustest") {
      const sub = (list[0] || "cat").toLowerCase();
      if (sub === "off" || sub === "human" || sub === "revert") {
        revertPlayer(player, false);
        return;
      }
      const spec = resolveFormSpec(list[0] || "cat", list[1], list[2]);
      if (!spec) {
        safeNotify(player, "Animagus Test", `Unknown form '${list[0]}'. Try: ${Object.keys(config.aliases).join(", ")}`, "error");
        return;
      }
      const res = setAnimagusForm(player, spec, { skipCooldown: true });
      if (!res.ok) safeNotify(player, "Animagus Test", res.error, "error");
      return;
    }

    if (cmd === "patronustest") {
      const res = summonPatronus(player, list[0] || config.defaultPatronus, { skipCooldown: true });
      if (!res.ok) safeNotify(player, "Patronus Test", res.error, "error");
      return;
    }

    if (cmd === "patronus") {
      const ownerKey = getOwnerKey(player);
      const saved = registryCache.get(ownerKey);
      const res = summonPatronus(player, list[0] || saved?.patronus || config.defaultPatronus);
      if (!res.ok) safeNotify(player, "Patronus", res.error, "error");
      return;
    }

    if (cmd !== "animagus") return;

    const sub = (list[0] || "").toLowerCase();
    if (sub === "list") {
      player.sendChat?.(`[Animagus] Quick aliases: ${Object.keys(config.aliases).join(", ")}`);
      player.sendChat?.("[Animagus] Test: /animagustest <form|off> [size] | Register: /animagus set <form> [size] | Fly: /animagus fly");
      return;
    }

    if (sub === "fly") {
      const active = typeof player.getAnimalForm === "function" ? player.getAnimalForm() : null;
      if (!active) {
        safeNotify(player, "Animagus", "Transform into a winged form first (e.g. /animagustest owl).", "error");
        return;
      }
      const info = getSpeciesCatalog().get(String(active.species).toLowerCase());
      if (!info?.canFly) {
        safeNotify(player, "Animagus", `${active.species} cannot fly.`, "error");
        return;
      }
      const nextFly = !flyingPlayers.has(Number(player.id));
      setFlight(player, nextFly);
      safeNotify(player, "Animagus Flight", nextFly ? "Flight enabled (WASD + Space/Ctrl)." : "Landed.", "info");
      return;
    }

    if (sub === "set") {
      const spec = resolveFormSpec(list[1], list[2], list[3]);
      if (!spec) {
        safeNotify(player, "Animagus", `Unknown form. Use /animagus list.`, "error");
        return;
      }
      const ownerKey = getOwnerKey(player);
      const prev = registryCache.get(ownerKey);
      void saveRegistry(ownerKey, {
        species: spec.species,
        look: spec.look,
        color: spec.color,
        size: spec.size,
        patronus: prev?.patronus || config.defaultPatronus
      });
      safeNotify(player, "Animagus Registry", `Registered your Animagus form as ${spec.species}. Use /animagus to transform.`, "success");
      return;
    }

    if (sub === "off" || sub === "revert") {
      revertPlayer(player, false);
      return;
    }

    if (list.length === 0) {
      pushUi(player, true);
      return;
    }

    const active = typeof player.getAnimalForm === "function" ? player.getAnimalForm() : null;
    if (active) {
      revertPlayer(player, false);
      return;
    }

    const ownerKey = getOwnerKey(player);
    const saved = registryCache.get(ownerKey);
    if (!saved) {
      pushUi(player, true, "Pick an animal form below to register it.", "ok");
      return;
    }
    const spec = resolveFormSpec(saved.species, saved.size, saved.color);
    if (!spec) {
      safeNotify(player, "Animagus", `Registered form '${saved.species}' is invalid.`, "error");
      return;
    }
    spec.look = saved.look || spec.look;
    const res = setAnimagusForm(player, spec);
    if (!res.ok) safeNotify(player, "Animagus", res.error, "error");
  }

  Events.onClient("dh-animagus:request", (player) => {
    if (player?.connected) pushUi(player, false);
  });

  Events.onClient("dh-animagus:transform", (player, raw) => {
    if (!player?.connected) return;
    let d = {};
    try { d = typeof raw === "string" ? JSON.parse(raw) : (raw || {}); } catch (_) {}
    const spec = resolveFormSpec(d.form, d.size, d.color);
    if (!spec) {
      player.emit("dh-animagus:error", JSON.stringify({ error: "Selected form is unavailable." }));
      return;
    }
    const res = setAnimagusForm(player, spec, { skipCooldown: true });
    if (!res.ok) {
      player.emit("dh-animagus:error", JSON.stringify({ error: res.error }));
      return;
    }
    setTimeout(() => {
      if (player.connected) pushUi(player, false, `Transformed into ${spec.species}.`, "ok");
    }, (Number(config.transformLeadMs) || 380) + 120);
  });

  Events.onClient("dh-animagus:register", (player, raw) => {
    if (!player?.connected) return;
    let d = {};
    try { d = typeof raw === "string" ? JSON.parse(raw) : (raw || {}); } catch (_) {}
    const spec = resolveFormSpec(d.form, d.size, d.color);
    if (!spec) {
      player.emit("dh-animagus:error", JSON.stringify({ error: "Selected form is unavailable." }));
      return;
    }
    const ownerKey = getOwnerKey(player);
    const prev = registryCache.get(ownerKey);
    void saveRegistry(ownerKey, {
      species: spec.species,
      look: spec.look,
      color: spec.color,
      size: spec.size,
      patronus: prev?.patronus || config.defaultPatronus
    });
    pushUi(player, false, `Registered ${spec.species} (${spec.size.toFixed(2)}x).`, "ok");
  });

  Events.onClient("dh-animagus:revert", (player) => {
    if (!player?.connected) return;
    revertPlayer(player, false);
    const delay = Math.max(200, Number(config.transformLeadMs) || 480) + 120;
    setTimeout(() => {
      if (player.connected) pushUi(player, false, "Returned to human form.", "ok");
    }, delay);
  });

  Events.onClient("dh-animagus:toggleFly", (player) => {
    if (!player?.connected) return;
    const active = typeof player.getAnimalForm === "function" ? player.getAnimalForm() : null;
    if (!active) {
      player.emit("dh-animagus:error", JSON.stringify({ error: "Transform into a winged form first." }));
      return;
    }
    const info = getSpeciesCatalog().get(String(active.species).toLowerCase());
    if (!info?.canFly) {
      player.emit("dh-animagus:error", JSON.stringify({ error: `${active.species} cannot fly.` }));
      return;
    }
    const nextFly = !flyingPlayers.has(Number(player.id));
    setFlight(player, nextFly);
    if (!nextFly) {
      pushUi(player, false, "Landed safely.", "ok");
    } else {
      safeNotify(player, "Animagus Flight", "Flight active. Steer with WASD, Space to ascend, Ctrl to descend.", "info");
    }
  });

  Events.onClient("dh-animagus:setPatronus", (player, raw) => {
    if (!player?.connected) return;
    let d = {};
    try { d = typeof raw === "string" ? JSON.parse(raw) : (raw || {}); } catch (_) {}
    const key = String(d.key || "").trim().toLowerCase();
    if (!config.patronus?.[key]) {
      player.emit("dh-animagus:error", JSON.stringify({ error: "Unknown Patronus preset." }));
      return;
    }
    const ownerKey = getOwnerKey(player);
    const prev = registryCache.get(ownerKey) || { species: "Owl", look: "species", size: 1.0 };
    void saveRegistry(ownerKey, { ...prev, patronus: key });
    pushUi(player, false, `Bound ${config.patronus[key].label || key} as your Patronus.`, "ok");
  });

  Events.onClient("dh-animagus:patronus", (player, raw) => {
    if (!player?.connected) return;
    let d = {};
    try { d = typeof raw === "string" ? JSON.parse(raw) : (raw || {}); } catch (_) {}
    const res = summonPatronus(player, d.key || config.defaultPatronus, { skipCooldown: true });
    if (!res.ok) {
      player.emit("dh-animagus:error", JSON.stringify({ error: res.error }));
      return;
    }
    pushUi(player, false, `Summoned ${res.patronus} Patronus.`, "ok");
  });

  Events.on("chatCommand", handleCommand);

  Events.on("playerDeath", (player) => {
    if (player) revertPlayer(player, true);
  });

  Events.on("playerDisconnect", (player) => {
    if (!player) return;
    const pid = Number(player.id);
    clearPending(pid);
    flyingPlayers.delete(pid);
    flewSinceTransform.delete(pid);
    lastTransformAt.delete(pid);
    lastPatronusAt.delete(pid);
  });

  Events.on("resourceStop", (name) => {
    if (name && name !== RESOURCE) return;
    for (const t of pendingTimers.values()) clearTimeout(t);
    pendingTimers.clear();
    for (const p of PlayerManager.getAll()) {
      if (p?.connected) revertPlayer(p, true);
    }
    flyingPlayers.clear();
    flewSinceTransform.clear();
    lastTransformAt.clear();
    lastPatronusAt.clear();
  });

  if (typeof Exports !== "undefined" && typeof Exports.register === "function") {
    Exports.register("setAnimagusForm", (player, form, opts) => {
      const spec = resolveFormSpec(form?.species || form, form?.size, form?.color);
      if (!spec) return { ok: false, error: "Invalid Animagus form." };
      return setAnimagusForm(player, spec, opts || {});
    });
    Exports.register("getAnimagusForm", (player) => (player?.getAnimalForm?.() || null));
    Exports.register("revertPlayer", (player) => revertPlayer(player, false));
    Exports.register("summonPatronus", (player, key, opts) => summonPatronus(player, key, opts || {}));
  }

  Events.on("resourceStart", (name) => {
    if (name && name !== RESOURCE) return;
    config = loadConfig();
    if (typeof Audio !== "undefined" && typeof Audio.loadBank === "function" && Array.isArray(config.sound?.banks)) {
      for (const bank of config.sound.banks) {
        try { Audio.loadBank(bank); } catch (_) {}
      }
    }
    void initDatabase().then((ok) => {
      if (!ok) loadJsonStore();
      const count = getSpeciesCatalog().size;
      console.log(`[${RESOURCE}] ready (storage: ${ok ? "MySQL" : "standalone JSON"}, forms: ${count})`);
    });
  });
})();
