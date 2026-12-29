"use strict";

(function () {
  const fs = require("node:fs");
  const path = require("node:path");

  const RESOURCE = "dh-sortinghat";
  const BUNDLED_CONFIG_PATH = path.join(__dirname, "..", "config.json");
  const OVERRIDE_JS_CONFIG_PATH = path.join(process.cwd(), "data", "dh-sortinghat.js");
  const OVERRIDE_JSON_CONFIG_PATH = path.join(process.cwd(), "data", "dh-sortinghat-config.json");
  const STATE_PATH = path.join(process.cwd(), "data", "dh-sortinghat.json");
  const LEGACY_STATE_PATH = path.join(process.cwd(), "data", "dh-sortinghat-state.json");

  const VALID_HOUSES = ["Gryffindor", "Hufflepuff", "Ravenclaw", "Slytherin"];
  const HOUSE_COLORS_HEX = {
    Gryffindor: 0xc53030ff,
    Hufflepuff: 0xd69e2eff,
    Ravenclaw: 0x3182ceff,
    Slytherin: 0x2f855aff,
  };

  const DEFAULT_SORTING_HAT_MESH = "/Game/RiggedObjects/Props/SortingHat/SK_SortingHat.SK_SortingHat";
  const DEFAULT_SORTING_STOOL_MESH = "/Game/RiggedObjects/Props/SortingStool/SK_SortingStool.SK_SortingStool";
  const STOOL_SIT_CLIP = "/Game/Animation/Human/Stations/Sitting/Hu_Stn_Sit_Stool_Loop_anm.Hu_Stn_Sit_Stool_Loop_anm";
  const REVEAL_VFX = "/Game/VFX/Particles/Magic/LevelUp/VFX_NS_LevelUp_GroundLight.VFX_NS_LevelUp_GroundLight";

  const GREAT_HALL_STOOL_KEY = `${RESOURCE}:great_hall_stool`;
  const RESTING_HAT_KEY = `${RESOURCE}:resting_hat`;
  const HAT_COSMETIC_SLOT = "SortingHat";
  const HAT_PROP_KEY = "dh_sortinghat";

  const MIGRATIONS = [
    {
      version: 1,
      name: "create sortinghat registry table",
      statements: [
        `CREATE TABLE IF NOT EXISTS dh_sortinghat_registry (
          owner_key VARCHAR(96) NOT NULL PRIMARY KEY,
          house VARCHAR(24) NOT NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      ],
    },
  ];

  const DEFAULT_CFG = {
    enabled: true,
    allowPlayerResort: false,
    interactKey: "f",
    admins: [],
    seat: {
      x: 369101.5,
      y: -449263.31,
      z: -81852.1,
      yaw: -97.17,
      capsuleHalfHeight: 90,
      radius: 140,
      targetDistance: 200,
    },
    stool: {
      enabled: true,
      restingHat: true,
      model: DEFAULT_SORTING_STOOL_MESH,
      forward: 0,
      right: 0,
      offsetZ: 0,
      seatOffset: { x: 0, y: 26.25, z: -9.1, yaw: 90 },
      restingHatOffset: { x: 0, y: -3.75, z: 66.2, pitch: 0, yaw: 0, roll: 0 },
    },
    hat: {
      model: DEFAULT_SORTING_HAT_MESH,
      socket: "head",
      offset: { x: 13.8, y: 0.6, z: 0, pitch: -90, yaw: 0, roll: 0, scale: 1.04 },
    },
    camera: { distance: 148, heightOffset: 10, targetOffsetZ: 38 },
  };

  let cfg = JSON.parse(JSON.stringify(DEFAULT_CFG));
  let greatHallStoolObj = null;
  let restingHatObj = null;
  let hatOffset = { ...cfg.hat.offset };
  let stoolSeatOffset = { ...cfg.stool.seatOffset };
  let usingTargetResource = false;
  let dhMysqlReady = false;

  const ceremonySessions = new Map();
  const resortAllowed = new Set();
  const activeQuizzes = new Map();
  const sortedMap = new Map(); // ownerKey -> house

  const importCache = new Map();
  const importMissAt = new Map();
  let rawMysqlHandle = null;

  function numOr(v, fallback) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function mergeConfigLayer(base, raw) {
    if (!raw || typeof raw !== "object") return base;
    const rawSeat = raw.seat || {};
    const rawStool = raw.stool || {};
    const rawHat = raw.hat || {};
    return {
      enabled: raw.enabled !== undefined ? raw.enabled !== false : base.enabled,
      allowPlayerResort: raw.allowPlayerResort !== undefined ? Boolean(raw.allowPlayerResort) : base.allowPlayerResort,
      interactKey: String(raw.interactKey || base.interactKey || "f").toLowerCase(),
      admins: Array.isArray(raw.admins) ? raw.admins.map((a) => String(a).toLowerCase()) : base.admins,
      seat: {
        ...base.seat,
        ...rawSeat,
        x: numOr(rawSeat.x, base.seat.x),
        y: numOr(rawSeat.y, base.seat.y),
        z: numOr(rawSeat.z, base.seat.z),
        yaw: numOr(rawSeat.yaw, base.seat.yaw),
        capsuleHalfHeight: numOr(rawSeat.capsuleHalfHeight, base.seat.capsuleHalfHeight),
        radius: numOr(rawSeat.radius, base.seat.radius),
        targetDistance: numOr(rawSeat.targetDistance, base.seat.targetDistance),
      },
      stool: {
        ...base.stool,
        ...rawStool,
        enabled: rawStool.enabled !== undefined ? rawStool.enabled !== false : base.stool.enabled,
        restingHat: rawStool.restingHat !== undefined ? rawStool.restingHat !== false : base.stool.restingHat,
        model: String(rawStool.model || base.stool.model || DEFAULT_SORTING_STOOL_MESH),
        forward: numOr(rawStool.forward, base.stool.forward),
        right: numOr(rawStool.right, base.stool.right),
        offsetZ: numOr(rawStool.offsetZ, base.stool.offsetZ),
        seatOffset: {
          x: numOr(rawStool.seatOffset?.x, base.stool.seatOffset.x),
          y: numOr(rawStool.seatOffset?.y, base.stool.seatOffset.y),
          z: numOr(rawStool.seatOffset?.z, base.stool.seatOffset.z),
          yaw: numOr(rawStool.seatOffset?.yaw, base.stool.seatOffset.yaw),
        },
        restingHatOffset: {
          x: numOr(rawStool.restingHatOffset?.x, base.stool.restingHatOffset.x),
          y: numOr(rawStool.restingHatOffset?.y, base.stool.restingHatOffset.y),
          z: numOr(rawStool.restingHatOffset?.z, base.stool.restingHatOffset.z),
          pitch: numOr(rawStool.restingHatOffset?.pitch, base.stool.restingHatOffset.pitch),
          yaw: numOr(rawStool.restingHatOffset?.yaw, base.stool.restingHatOffset.yaw),
          roll: numOr(rawStool.restingHatOffset?.roll, base.stool.restingHatOffset.roll),
        },
      },
      hat: {
        model: String(rawHat.model || base.hat.model || DEFAULT_SORTING_HAT_MESH),
        socket: String(rawHat.socket || base.hat.socket || "head"),
        offset: {
          x: numOr(rawHat.offset?.x, base.hat.offset.x),
          y: numOr(rawHat.offset?.y, base.hat.offset.y),
          z: numOr(rawHat.offset?.z, base.hat.offset.z),
          pitch: numOr(rawHat.offset?.pitch, base.hat.offset.pitch),
          yaw: numOr(rawHat.offset?.yaw, base.hat.offset.yaw),
          roll: numOr(rawHat.offset?.roll, base.hat.offset.roll),
          scale: numOr(rawHat.offset?.scale, base.hat.offset.scale),
        },
      },
      camera: { ...base.camera, ...(raw.camera || {}) },
    };
  }

  function loadConfig() {
    let next = JSON.parse(JSON.stringify(DEFAULT_CFG));
    try {
      if (fs.existsSync(BUNDLED_CONFIG_PATH)) {
        const bundled = JSON.parse(fs.readFileSync(BUNDLED_CONFIG_PATH, "utf8"));
        next = mergeConfigLayer(next, bundled);
      }
    } catch (err) {
      console.warn(`[${RESOURCE}] Failed to parse bundled config.json:`, err?.message || err);
    }
    try {
      if (fs.existsSync(OVERRIDE_JSON_CONFIG_PATH)) {
        const overJson = JSON.parse(fs.readFileSync(OVERRIDE_JSON_CONFIG_PATH, "utf8"));
        next = mergeConfigLayer(next, overJson);
      }
    } catch {}
    try {
      if (fs.existsSync(OVERRIDE_JS_CONFIG_PATH)) {
        delete require.cache[require.resolve(OVERRIDE_JS_CONFIG_PATH)];
        const overJs = require(OVERRIDE_JS_CONFIG_PATH);
        next = mergeConfigLayer(next, overJs);
      }
    } catch (err) {
      console.warn(`[${RESOURCE}] Failed to load data/dh-sortinghat.js:`, err?.message || err);
    }
    cfg = next;
    hatOffset = { ...cfg.hat.offset };
    stoolSeatOffset = { ...cfg.stool.seatOffset };
  }

  function saveConfigToDisk() {
    const out = {
      enabled: cfg.enabled,
      allowPlayerResort: cfg.allowPlayerResort,
      interactKey: cfg.interactKey,
      admins: cfg.admins,
      seat: cfg.seat,
      stool: {
        ...cfg.stool,
        seatOffset: { ...stoolSeatOffset },
      },
      hat: {
        ...cfg.hat,
        offset: { ...hatOffset },
      },
      camera: cfg.camera,
    };
    try {
      if (fs.existsSync(OVERRIDE_JS_CONFIG_PATH)) {
        const content =
          "// Configuration for dh-sortinghat (Great Hall Sorting Hat ceremony).\n" +
          `module.exports = ${JSON.stringify({ resource: RESOURCE, ...out }, null, 2)};\n`;
        fs.writeFileSync(OVERRIDE_JS_CONFIG_PATH, content, "utf8");
        return true;
      }
      fs.writeFileSync(BUNDLED_CONFIG_PATH, `${JSON.stringify(out, null, 2)}\n`, "utf8");
      return true;
    } catch (err) {
      console.warn(`[${RESOURCE}] Failed to save config:`, err?.message || err);
      return false;
    }
  }

  function safeImport(name) {
    if (importCache.has(name)) return importCache.get(name);
    const missAt = importMissAt.get(name) || 0;
    if (missAt && Date.now() - missAt < 20000) return null;
    try {
      const mod = typeof Imports !== "undefined" ? Imports.get(name) || null : null;
      if (mod) {
        importCache.set(name, mod);
        importMissAt.delete(name);
      } else {
        importMissAt.set(name, Date.now());
      }
      return mod;
    } catch {
      importMissAt.set(name, Date.now());
      return null;
    }
  }

  function getCore() {
    return safeImport("dh-core") || safeImport("hmp-core") || null;
  }

  function getCoreCharacter(player) {
    if (!player) return null;
    const core = getCore();
    if (!core) return null;
    try {
      if (typeof core.characters?.active === "function") {
        const ch = core.characters.active(player);
        if (ch) return ch;
      }
      const sess = core.sessions?.get?.(player);
      if (sess?.character) return sess.character;
    } catch {}
    return null;
  }

  function getOwnerKey(player) {
    if (!player) return null;
    const ch = getCoreCharacter(player);
    if (ch && ch.id !== undefined && ch.id !== null && String(ch.id).trim() !== "") {
      return `char:${String(ch.id).trim()}`;
    }
    const core = getCore();
    try {
      const accId = core?.sessions?.get?.(player)?.account?.id ?? core?.accounts?.active?.(player)?.id;
      if (accId !== undefined && accId !== null && String(accId).trim() !== "") {
        return `acc:${String(accId).trim()}`;
      }
    } catch {}
    const nick = String(player.nickname || player.name || "").trim();
    if (nick) return `name:${nick.toLowerCase()}`;
    return `id:${player.id}`;
  }

  function getDisplayName(player) {
    const ch = getCoreCharacter(player);
    if (ch) {
      const full = String(ch.name || `${ch.first || ""} ${ch.last || ""}`.trim()).trim();
      if (full) return full;
    }
    try {
      const lkName = String(player?.getLook?.()?.name || "").trim();
      if (lkName) return lkName;
    } catch {}
    return String(player?.nickname || `Student #${player?.id ?? 0}`);
  }

  function getSavedHouseForPlayer(player) {
    const ch = getCoreCharacter(player);
    const ownerKey = getOwnerKey(player);
    if (ownerKey && sortedMap.has(ownerKey)) return sortedMap.get(ownerKey);
    // Backward-compat lookup for legacy bare numeric character keys
    if (ch && ch.id !== undefined && ch.id !== null && sortedMap.has(String(ch.id))) {
      return sortedMap.get(String(ch.id));
    }
    if (ch && VALID_HOUSES.includes(String(ch.house))) return String(ch.house);
    if (player && VALID_HOUSES.includes(String(player.house))) return String(player.house);
    return "Unaffiliated";
  }

  function isPlayerSorted(player) {
    return VALID_HOUSES.includes(getSavedHouseForPlayer(player));
  }

  function isAdmin(player) {
    if (!player) return false;
    if (player.isAdmin === true || player.admin === true) return true;
    const core = getCore();
    if (core?.accounts?.isAdmin?.(player)) return true;
    const nick = String(player.nickname || "").trim().toLowerCase();
    if (nick && cfg.admins.includes(nick)) return true;
    if (cfg.admins.includes(String(player.id))) return true;
    return false;
  }

  function notify(player, title, message, type) {
    if (!player?.connected) return;
    const n = safeImport("dh-notify");
    if (n && typeof n.send === "function") {
      try { n.send(player, title, message, type); return; } catch {}
    }
    if (typeof Chat !== "undefined" && typeof Chat.sendToPlayer === "function") {
      try { Chat.sendToPlayer(player, message, { author: title }); return; } catch {}
    }
    try { player.sendChat?.(`[${title}] ${message}`); } catch {}
  }

  function announceSorted(displayName, house) {
    const text = `${displayName} has been sorted into ${house}!`;
    let sentCustom = false;
    if (safeImport("dh-chat") && typeof Events !== "undefined" && typeof Events.emit === "function") {
      try {
        Events.emit("dh-chat:broadcast", {
          channel: "announcement",
          house,
          name: "SORTING HAT",
          text: `${displayName} terpilih menjadi ${house}`,
          pin: false,
        });
        sentCustom = true;
      } catch {}
    }
    if (!sentCustom && typeof Chat !== "undefined" && typeof Chat.sendToAll === "function") {
      try {
        Chat.sendToAll(text, { author: "SORTING HAT", color: HOUSE_COLORS_HEX[house] || 0xf5f5f5ff });
      } catch {}
    }
  }

  function hasGreatHallCoords() {
    const s = cfg.seat;
    return Number(s.x) !== 0 || Number(s.y) !== 0 || Number(s.z) !== 0;
  }

  function computeStoolPoseFromSeat(basePos, baseYaw, applyStoolShift) {
    const yaw = numOr(baseYaw, 0);
    const rad = (yaw * Math.PI) / 180;
    const fwd = applyStoolShift ? numOr(cfg.stool.forward, 0) : 0;
    const right = applyStoolShift ? numOr(cfg.stool.right, 0) : 0;
    const x = Number(basePos.x) + Math.cos(rad) * fwd - Math.sin(rad) * right;
    const y = Number(basePos.y) + Math.sin(rad) * fwd + Math.cos(rad) * right;
    const explicitFloor = Number(basePos.floorZ);
    const halfH = numOr(cfg.seat.capsuleHalfHeight, 90);
    const floorZ =
      (Number.isFinite(explicitFloor) ? explicitFloor : Number(basePos.z) - halfH) +
      (applyStoolShift ? numOr(cfg.stool.offsetZ, 0) : 0);
    const stoolYaw = yaw - 90;
    return { x, y, z: Number(basePos.z), floorZ, yaw, stoolYaw };
  }

  function isGreatHallStoolOccupied(excludePlayerId) {
    for (const [pid, sess] of ceremonySessions.entries()) {
      if (pid === excludePlayerId) continue;
      if (sess.usesGreatHallStool && !sess.stoodUp) return true;
    }
    return false;
  }

  function destroyRestingHat() {
    restingHatObj = null;
    try {
      if (typeof WorldObject !== "undefined" && typeof WorldObject.destroy === "function") {
        WorldObject.destroy(RESTING_HAT_KEY);
      }
    } catch {}
  }

  function syncRestingHat() {
    if (typeof WorldObject === "undefined" || typeof WorldObject.create !== "function") return;
    if (!cfg.stool.enabled || !cfg.stool.restingHat || !greatHallStoolObj || isGreatHallStoolOccupied()) {
      destroyRestingHat();
      return;
    }
    if (restingHatObj) return;
    const pose = computeStoolPoseFromSeat(cfg.seat, cfg.seat.yaw, true);
    const ro = cfg.stool.restingHatOffset;
    try {
      const hat = WorldObject.create(RESTING_HAT_KEY, cfg.hat.model || DEFAULT_SORTING_HAT_MESH, {
        x: pose.x,
        y: pose.y,
        z: pose.floorZ + numOr(ro.z, 66.2),
        yaw: pose.stoolYaw + numOr(ro.yaw, 0),
        collision: false,
        streamRange: 18000,
      });
      if (hat) {
        restingHatObj = hat;
        if (typeof hat.attachTo === "function") {
          try {
            hat.attachTo(
              greatHallStoolObj,
              { x: numOr(ro.x, 0), y: numOr(ro.y, -3.75), z: numOr(ro.z, 66.2) },
              { pitch: numOr(ro.pitch, 0), yaw: numOr(ro.yaw, 0), roll: numOr(ro.roll, 0) }
            );
          } catch {}
        }
      }
    } catch (err) {
      console.warn(`[${RESOURCE}] Failed to spawn resting Sorting Hat:`, err?.message || err);
    }
  }

  function spawnGreatHallStool() {
    destroyRestingHat();
    greatHallStoolObj = null;
    try {
      if (typeof WorldObject !== "undefined" && typeof WorldObject.destroy === "function") {
        WorldObject.destroy(GREAT_HALL_STOOL_KEY);
      }
    } catch {}
    if (!cfg.stool.enabled || !hasGreatHallCoords()) return null;
    if (typeof WorldObject === "undefined" || typeof WorldObject.create !== "function") return null;

    const pose = computeStoolPoseFromSeat(cfg.seat, cfg.seat.yaw, true);
    const keyLabel = String(cfg.interactKey || "f").toUpperCase();
    const opts = {
      x: pose.x,
      y: pose.y,
      z: pose.floorZ,
      yaw: pose.stoolYaw,
      collision: true,
      streamRange: 20000,
    };
    // Native ArcaneMP world prompt when dh-target is not installed.
    if (!usingTargetResource) {
      opts.promptText = `[${keyLabel}] Sit on Sorting Stool`;
      opts.promptHeight = 98;
      opts.promptRange = numOr(cfg.seat.targetDistance, 200);
    }

    try {
      const obj = WorldObject.create(GREAT_HALL_STOOL_KEY, cfg.stool.model || DEFAULT_SORTING_STOOL_MESH, opts);
      if (obj) {
        greatHallStoolObj = obj;
        syncRestingHat();
      }
      return obj || null;
    } catch (err) {
      console.warn(`[${RESOURCE}] Failed to spawn Great Hall SK_SortingStool:`, err?.message || err);
      return null;
    }
  }

  function destroyGreatHallStool() {
    destroyRestingHat();
    greatHallStoolObj = null;
    try {
      if (typeof WorldObject !== "undefined" && typeof WorldObject.destroy === "function") {
        WorldObject.destroy(GREAT_HALL_STOOL_KEY);
      }
    } catch {}
  }

  function syncPromptToPlayer(player) {
    if (!player?.connected) return;
    const pose = hasGreatHallCoords() ? computeStoolPoseFromSeat(cfg.seat, cfg.seat.yaw, true) : null;
    try {
      player.emit("dh-sortinghat:promptSync", JSON.stringify({
        enabled: Boolean(!usingTargetResource && cfg.enabled && cfg.stool.enabled && pose),
        key: cfg.interactKey || "f",
        x: pose ? pose.x : 0,
        y: pose ? pose.y : 0,
        z: pose ? pose.z : 0,
        range: numOr(cfg.seat.targetDistance, 200),
      }));
    } catch {}
  }

  function syncPromptToAll() {
    for (const p of PlayerManager.getAll?.() || []) {
      if (p?.connected) syncPromptToPlayer(p);
    }
  }

  function ensureSessionStool(player, session) {
    if (session.usesGreatHallStool) {
      if (!greatHallStoolObj) spawnGreatHallStool();
      destroyRestingHat();
      return greatHallStoolObj;
    }
    if (session.tempStoolObj) return session.tempStoolObj;
    if (typeof WorldObject === "undefined" || typeof WorldObject.create !== "function") return null;
    const pose = session.stoolPose;
    if (!pose) return null;
    const key = `${RESOURCE}:stool_${player.id}_${Date.now().toString(36)}`;
    try {
      const obj = WorldObject.create(key, cfg.stool.model || DEFAULT_SORTING_STOOL_MESH, {
        x: pose.x,
        y: pose.y,
        z: pose.floorZ,
        yaw: pose.stoolYaw,
        collision: true,
        streamRange: 12000,
      });
      if (obj) {
        if (typeof obj.setVirtualWorld === "function") {
          try { obj.setVirtualWorld(Number(player.virtualWorld) || 0, player.location?.()?.areaId); } catch {}
        }
        session.tempStoolKey = key;
        session.tempStoolObj = obj;
        return obj;
      }
    } catch (err) {
      console.warn(`[${RESOURCE}] Failed to spawn temp SK_SortingStool:`, err?.message || err);
    }
    return null;
  }

  function destroyTempStool(session) {
    if (!session?.tempStoolKey) return;
    const key = session.tempStoolKey;
    session.tempStoolKey = "";
    session.tempStoolObj = null;
    try {
      if (typeof WorldObject !== "undefined" && typeof WorldObject.destroy === "function") {
        WorldObject.destroy(key);
      }
    } catch {}
  }

  function attachSortingHatToHead(player, session) {
    if (!player?.connected || !session) return false;
    const model = cfg.hat.model || DEFAULT_SORTING_HAT_MESH;
    const socket = cfg.hat.socket || "head";
    const offset = {
      x: numOr(hatOffset.x, 13.8),
      y: numOr(hatOffset.y, 0.6),
      z: numOr(hatOffset.z, 0),
      pitch: numOr(hatOffset.pitch, -90),
      yaw: numOr(hatOffset.yaw, 0),
      roll: numOr(hatOffset.roll, 0),
      scale: numOr(hatOffset.scale, 1.04),
    };

    if (typeof player.setCosmetic === "function") {
      try {
        player.setCosmetic(HAT_COSMETIC_SLOT, {
          meshes: [{ path: model, socket, offset }],
        });
        session.usedCosmetic = true;
        return true;
      } catch (err) {
        console.warn(`[${RESOURCE}] setCosmetic(${HAT_COSMETIC_SLOT}) failed, trying equipProp:`, err?.message || err);
      }
    }

    if (typeof player.equipProp === "function") {
      try {
        player.equipProp(model, { key: HAT_PROP_KEY, socket, offset });
        session.usedProp = true;
        return true;
      } catch (err) {
        console.warn(`[${RESOURCE}] equipProp(${HAT_PROP_KEY}) failed:`, err?.message || err);
      }
    }
    return false;
  }

  function clearSortingHatFromHead(player, session) {
    if (!session) return;
    if (session.usedCosmetic) {
      session.usedCosmetic = false;
      try { player?.setCosmetic?.(HAT_COSMETIC_SLOT, null); } catch {}
    }
    if (session.usedProp) {
      session.usedProp = false;
      try { player?.clearProp?.(HAT_PROP_KEY); } catch {}
    }
  }

  function computeFrontStandSpot(pose, distCm) {
    const rad = (numOr(pose.yaw, 0) * Math.PI) / 180;
    const d = numOr(distCm, 62);
    return {
      x: pose.x + Math.cos(rad) * d,
      y: pose.y + Math.sin(rad) * d,
      z: pose.floorZ + numOr(cfg.seat.capsuleHalfHeight, 90),
      floorZ: pose.floorZ,
      yaw: pose.yaw,
    };
  }

  function seatAndCrownPlayer(player, session) {
    if (!player?.connected || !session || session.stoodUp) return false;

    const stoolObj = ensureSessionStool(player, session);
    let ridden = false;

    if (stoolObj && typeof player.attachTo === "function") {
      try {
        ridden = player.attachTo(stoolObj, {
          offset: {
            x: numOr(stoolSeatOffset.x, 0),
            y: numOr(stoolSeatOffset.y, 26.25),
            z: numOr(stoolSeatOffset.z, -9.1),
          },
          yaw: numOr(stoolSeatOffset.yaw, 90),
          pose: STOOL_SIT_CLIP,
        }) === true;
      } catch (err) {
        console.warn(`[${RESOURCE}] player.attachTo(stool) failed:`, err?.message || err);
      }
    }

    session.ridden = ridden;
    attachSortingHatToHead(player, session);

    const pose = session.stoolPose;
    const rad = (numOr(pose.yaw, 0) * Math.PI) / 180;
    const anchorFwd = numOr(stoolSeatOffset.y, 26.25);
    const fallbackAnchor = {
      x: pose.x + Math.cos(rad) * anchorFwd,
      y: pose.y + Math.sin(rad) * anchorFwd,
      z: pose.floorZ + numOr(stoolSeatOffset.z, -9.1),
      yaw: pose.yaw,
    };

    try {
      player.emit("dh-sortinghat:seated", JSON.stringify({
        ridden,
        clip: STOOL_SIT_CLIP,
        anchor: fallbackAnchor,
        stool: { x: pose.x, y: pose.y, floorZ: pose.floorZ, yaw: pose.yaw },
      }));
    } catch {}
    return ridden;
  }

  function standUpFromStool(player, session, restoreHeadwear) {
    if (!player || !session) return;
    session.stoodUp = true;

    const exit = computeFrontStandSpot(session.stoolPose, 60);
    if (session.ridden && typeof player.detach === "function") {
      session.ridden = false;
      try {
        try { safeImport("dh-anticheats")?.allowTeleport?.(player, 4000); } catch {}
        player.detach({ x: exit.x, y: exit.y, z: exit.z, yaw: exit.yaw });
      } catch {
        try { player.detach(); } catch {}
      }
    }

    clearSortingHatFromHead(player, session);
    syncRestingHat();

    if (restoreHeadwear && player.connected) {
      if (session.origHeadItemId && typeof player.gear?.apply === "function") {
        try { player.gear.apply({ Head: session.origHeadItemId }, () => {}); } catch {}
      }
    }
  }

  async function beginCeremony(player) {
    if (!player?.connected) return;
    if (ceremonySessions.has(player.id)) endCeremony(player);

    const pLoc = player.location?.() || player.position || { x: 0, y: 0, z: 0 };
    const pYaw = numOr(player.yaw ?? pLoc?.yaw, 0);
    const canUseGreatHall =
      hasGreatHallCoords() &&
      (Number(player.virtualWorld) || 0) === 0 &&
      !isGreatHallStoolOccupied(player.id);

    const stoolPose = canUseGreatHall
      ? computeStoolPoseFromSeat(cfg.seat, cfg.seat.yaw, true)
      : computeStoolPoseFromSeat(pLoc, pYaw, false);

    const session = {
      origHeadItemId: "",
      origHeadVar: "",
      usedCosmetic: false,
      usedProp: false,
      usesGreatHallStool: canUseGreatHall,
      tempStoolKey: "",
      tempStoolObj: null,
      stoolPose,
      ridden: false,
      stoodUp: false,
      sortedHouse: "",
    };

    try {
      const rows = player.inventory?.list?.() || [];
      const prevHead = rows.find((r) => r && /^Head_/i.test(String(r.itemId || "")) && r.equipped === true);
      if (prevHead) {
        session.origHeadItemId = String(prevHead.itemId);
        session.origHeadVar = prevHead.variation ? String(prevHead.variation) : "";
      }
    } catch {}

    try { player.wand?.unequip?.(() => {}); } catch {}
    if (typeof player.gear?.unequip === "function") {
      try { player.gear.unequip("Head", () => {}); } catch {}
    }

    ceremonySessions.set(player.id, session);
    if (canUseGreatHall) destroyRestingHat();

    if (canUseGreatHall) {
      const dist = Math.hypot(
        numOr(pLoc.x, 0) - stoolPose.x,
        numOr(pLoc.y, 0) - stoolPose.y,
        numOr(pLoc.z, 0) - stoolPose.z
      );
      if (dist > 350 && typeof player.teleportAsync === "function") {
        const front = computeFrontStandSpot(stoolPose, 78);
        try { safeImport("dh-anticheats")?.allowTeleport?.(player, 8000); } catch {}
        try {
          await player.teleportAsync(front.x, front.y, front.z, { yaw: front.yaw, snapToGround: false });
        } catch {}
      }
    }

    if (!player.connected || ceremonySessions.get(player.id) !== session) return;
    seatAndCrownPlayer(player, session);
  }

  function endCeremony(player) {
    if (!player) return;
    const session = ceremonySessions.get(player.id);
    if (!session) return;
    ceremonySessions.delete(player.id);

    if (!session.stoodUp) {
      standUpFromStool(player, session, true);
    } else {
      clearSortingHatFromHead(player, session);
      if (player.connected && session.origHeadItemId && typeof player.gear?.apply === "function") {
        try { player.gear.apply({ Head: session.origHeadItemId }, () => {}); } catch {}
      }
    }

    destroyTempStool(session);
    syncRestingHat();

    const emotes = safeImport("dh-emotes");
    if (emotes && typeof emotes.stop === "function") {
      try { emotes.stop(player); } catch {}
    }

    if (session.sortedHouse && player.connected) {
      syncPlayerLookHouse(player, session.sortedHouse);
    }
  }

  function spawnRevealVfx(player, session) {
    if (typeof Fx === "undefined" || typeof Fx.create !== "function") return;
    const pose = session?.stoolPose;
    const p = pose ? { x: pose.x, y: pose.y, z: pose.floorZ } : (player?.position || player?.location?.());
    if (!p || !Number.isFinite(Number(p.x))) return;
    try {
      const fx = Fx.create(`${RESOURCE}:reveal_${player.id}_${Date.now().toString(36)}`, REVEAL_VFX, {
        x: Number(p.x),
        y: Number(p.y),
        z: Number(p.z),
        scale: 1.0,
        ttl: 3.5,
        streamRange: 8000,
      });
      if (fx && typeof fx.setVirtualWorld === "function") {
        fx.setVirtualWorld(Number(player.virtualWorld) || 0, player.location?.()?.areaId);
      }
    } catch {}
  }

  function registerTargetZone() {
    usingTargetResource = false;
    if (!hasGreatHallCoords()) return;
    const Target = safeImport("dh-target");
    if (!Target || typeof Target.addSphereZone !== "function") return;

    const pose = computeStoolPoseFromSeat(cfg.seat, cfg.seat.yaw, true);
    try { Target.removeZone?.("great_hall_stool"); } catch {}
    Target.addSphereZone(
      {
        center: { x: pose.x, y: pose.y, z: pose.floorZ + 55 },
        radius: numOr(cfg.seat.radius, 140),
      },
      [
        {
          name: "sorting_hat_ceremony",
          label: "Sit on Sorting Stool",
          distance: numOr(cfg.seat.targetDistance, 200),
          canInteract: (player) => cfg.allowPlayerResort || !isPlayerSorted(player),
          onSelect: ({ player }) => {
            if (!player?.connected) return;
            if (isGreatHallStoolOccupied(player.id)) {
              notify(player, "Sorting Hat", "Another student is currently being sorted. Wait your turn.", "info");
              return;
            }
            openFor(player, cfg.allowPlayerResort);
          },
        },
      ],
      { resource: RESOURCE, id: "great_hall_stool" }
    );
    usingTargetResource = true;
  }

  const QUIZ_COUNT = 7;
  const HOUSE_MOTTOS = {
    Gryffindor: {
      en: "Daring, nerve, and chivalry set Gryffindors apart.",
      id: "Keberanian, tekad, dan jiwa ksatria membedakan Gryffindor.",
    },
    Hufflepuff: {
      en: "Just and loyal, patient and true, unafraid of toil.",
      id: "Adil, setia, sabar, dan tak pernah gentar bekerja keras.",
    },
    Ravenclaw: {
      en: "Wit beyond measure is a wizard's greatest treasure.",
      id: "Kecerdasan tanpa batas adalah harta terbesar seorang penyihir.",
    },
    Slytherin: {
      en: "Cunning and ambition lead to true greatness.",
      id: "Kecerdikan dan ambisi membuka jalan menuju kebesaran sejati.",
    },
  };

  const QUESTION_BANK = [
    {
      en: "When night falls and a forbidden door stands ajar, what draws you first?",
      id: "Saat malam tiba dan pintu terlarang terbuka sedikit, apa yang kamu lakukan?",
      choices: [
        { en: "Step inside and face whatever waits", id: "Masuk dan hadapi apa pun yang menunggu", house: "Gryffindor" },
        { en: "Check whether someone inside needs help", id: "Pastikan tidak ada yang butuh bantuan di dalam", house: "Hufflepuff" },
        { en: "Study the wards and runes around the frame", id: "Pelajari mantra dan rune di bingkai pintu", house: "Ravenclaw" },
        { en: "Consider what leverage lies behind it", id: "Pertimbangkan keuntungan apa yang ada di baliknya", house: "Slytherin" },
      ],
    },
    {
      en: "Which legacy would you leave echoing through the Great Hall?",
      id: "Warisan seperti apa yang ingin kamu tinggalkan di Great Hall?",
      choices: [
        { en: "Courage when everyone else fled", id: "Keberanian saat semua orang memilih lari", house: "Gryffindor" },
        { en: "Keeping your circle loyal and whole", id: "Menjaga teman-temanmu tetap setia dan utuh", house: "Hufflepuff" },
        { en: "A discovery no wizard foresaw", id: "Penemuan sihir yang tak pernah diduga siapa pun", house: "Ravenclaw" },
        { en: "Shaping the future of Hogwarts itself", id: "Membentuk arah dan masa depan Hogwarts", house: "Slytherin" },
      ],
    },
    {
      en: "A rival challenges you in the courtyard before the whole school.",
      id: "Seorang rival menantangmu di halaman depan seluruh sekolah.",
      choices: [
        { en: "Accept at once and stand your ground", id: "Terima langsung dan jangan mundur selangkah pun", house: "Gryffindor" },
        { en: "Refuse to fight unless a friend is hurt", id: "Tolak kecuali ada teman yang disakiti", house: "Hufflepuff" },
        { en: "Read their stance and break their rhythm", id: "Amati kuda-kudanya dan patahkan ritmenya", house: "Ravenclaw" },
        { en: "Turn the crowd and choose your moment", id: "Arahkan perhatian kerumunan dan tunggu saat tepat", house: "Slytherin" },
      ],
    },
    {
      en: "You find a sealed parchment dropped in the library corridor.",
      id: "Kamu menemukan perkamen tersegel jatuh di koridor perpustakaan.",
      choices: [
        { en: "Bring it straight to the headmaster", id: "Antarkan langsung kepada kepala sekolah", house: "Gryffindor" },
        { en: "Ask around quietly to find its owner", id: "Tanyakan pelan-pelan demi menemukan pemiliknya", house: "Hufflepuff" },
        { en: "Inspect the wax crest and ancient ink", id: "Periksa segel lilin dan jenis tinta kunonya", house: "Ravenclaw" },
        { en: "Pocket it until you know its true worth", id: "Simpan dulu sampai kamu tahu nilai sebenarnya", house: "Slytherin" },
      ],
    },
    {
      en: "Which sound calms your mind most before exams?",
      id: "Suara apa yang paling menenangkan pikiranmu sebelum ujian?",
      choices: [
        { en: "Crackling fire in a roaring hearth", id: "Gemuruh api unggun di perapian besar", house: "Gryffindor" },
        { en: "Soft rain against greenhouse glass", id: "Rintik hujan di kaca rumah kaca", house: "Hufflepuff" },
        { en: "Pages turning inside a quiet tower", id: "Lembaran buku dibalik di menara sunyi", house: "Ravenclaw" },
        { en: "Still water echoing deep underground", id: "Air tenang bergema di kedalaman bawah tanah", house: "Slytherin" },
      ],
    },
    {
      en: "What would tempt you most in the Restricted Section?",
      id: "Apa yang paling menggodamu di Bagian Terlarang perpustakaan?",
      choices: [
        { en: "Lost tales of daring duelists", id: "Kisah hilang para pendekar duel pemberani", house: "Gryffindor" },
        { en: "Forgotten remedies for rare curses", id: "Ramuan terlupakan penyembuh kutukan langka", house: "Hufflepuff" },
        { en: "Unfinished theories of wandlore", id: "Teori tak selesai tentang asal-usul tongkat sihir", house: "Ravenclaw" },
        { en: "Secrets kept by the oldest families", id: "Rahasia yang disimpan keluarga penyihir tertua", house: "Slytherin" },
      ],
    },
    {
      en: "Your housemate is falsely accused of breaking curfew.",
      id: "Teman se-asramamu dituduh keliru melanggar jam malam.",
      choices: [
        { en: "Speak up loudly and take the blame", id: "Bela dengan lantang dan ikut pasang badan", house: "Gryffindor" },
        { en: "Stand beside them until the truth shows", id: "Dampingi terus sampai kebenaran terungkap", house: "Hufflepuff" },
        { en: "Gather timeline proof to clear their name", id: "Kumpulkan bukti waktu untuk membebaskannya", house: "Ravenclaw" },
        { en: "Find out who truly broke curfew first", id: "Cari tahu dulu siapa pelaku sebenarnya", house: "Slytherin" },
      ],
    },
    {
      en: "Which potion vial would you reach for in a crisis?",
      id: "Botol ramuan mana yang kamu pilih dalam keadaan darurat?",
      choices: [
        { en: "One that burns with fierce courage", id: "Yang menyala dengan keberanian membara", house: "Gryffindor" },
        { en: "One that heals everyone around you", id: "Yang menyembuhkan semua orang di sekitarmu", house: "Hufflepuff" },
        { en: "One that sharpens sight and memory", id: "Yang mempertajam pandangan dan ingatan", house: "Ravenclaw" },
        { en: "One that grants quiet persuasion", id: "Yang memberi pengaruh dan kendali tenang", house: "Slytherin" },
      ],
    },
    {
      en: "Which path through the Forbidden Forest would you trust?",
      id: "Jalur mana di Hutan Terlarang yang paling kamu percaya?",
      choices: [
        { en: "The wide sunlit trail straight ahead", id: "Jalur lurus yang paling terbuka dan berani", house: "Gryffindor" },
        { en: "The worn dirt path smelling of moss", id: "Jalur tanah yang ramah dan beraroma lumut", house: "Hufflepuff" },
        { en: "The narrow ridge showing the stars", id: "Punggung bukit sempit dengan pandangan bintang", house: "Ravenclaw" },
        { en: "The shadowed hollow hidden from view", id: "Lembah teduh yang tak terlihat dari luar", house: "Slytherin" },
      ],
    },
    {
      en: "A professor hands your group an impossible deadline.",
      id: "Seorang profesor memberi tugas kelompok dengan tenggat mustahil.",
      choices: [
        { en: "Dive straight in and rally the team", id: "Langsung kerjakan dan semangati seluruh tim", house: "Gryffindor" },
        { en: "Divide work fairly so no one falls behind", id: "Bagi rata agar tak ada yang tertinggal", house: "Hufflepuff" },
        { en: "Redesign the plan for maximum efficiency", id: "Susun ulang strategi agar jauh lebih efisien", house: "Ravenclaw" },
        { en: "Delegate smartly and secure top credit", id: "Delegasikan dengan cermat demi hasil tertinggi", house: "Slytherin" },
      ],
    },
    {
      en: "What quality do you respect least in another wizard?",
      id: "Sifat apa yang paling tidak kamu hargai dari penyihir lain?",
      choices: [
        { en: "Cowardice when others need defense", id: "Sikap pengecut saat orang lain butuh perlindungan", house: "Gryffindor" },
        { en: "Cruelty toward the weak or loyal", id: "Kekejaman terhadap yang lemah atau setia", house: "Hufflepuff" },
        { en: "Refusing to question what they are told", id: "Menolak berpikir dan hanya menelan aturan", house: "Ravenclaw" },
        { en: "Wasting potential out of hesitation", id: "Menyia-nyiakan potensi karena ragu-ragu", house: "Slytherin" },
      ],
    },
    {
      en: "You step onto the Hogwarts Express for the first time. Where do you sit?",
      id: "Pertama kali naik Hogwarts Express, di mana kamu memilih duduk?",
      choices: [
        { en: "Beside the loudest group trading stories", id: "Di dekat kelompok paling ramai berbagi cerita", house: "Gryffindor" },
        { en: "With someone sitting shy and alone", id: "Bersama murid yang tampak pemalu dan sendirian", house: "Hufflepuff" },
        { en: "By the window with a fresh spellbook", id: "Di dekat jendela sambil membaca buku mantra", house: "Ravenclaw" },
        { en: "Where the most influential students gather", id: "Di kompartemen murid paling berpengaruh", house: "Slytherin" },
      ],
    },
  ];

  function shuffle(arr) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  function buildShuffledQuiz() {
    const picked = shuffle(QUESTION_BANK).slice(0, QUIZ_COUNT);
    const serverQuiz = picked.map((q) => ({
      en: q.en,
      id: q.id,
      choices: shuffle(q.choices),
    }));
    const clientQuestions = serverQuiz.map((q) => ({
      en: q.en,
      id: q.id,
      choices: q.choices.map((c) => ({ en: c.en, id: c.id })),
    }));
    return { serverQuiz, clientQuestions };
  }

  function pickHouseFromAnswers(serverQuiz, answers) {
    const scores = { Gryffindor: 0, Hufflepuff: 0, Ravenclaw: 0, Slytherin: 0 };
    if (Array.isArray(serverQuiz) && Array.isArray(answers)) {
      for (let i = 0; i < serverQuiz.length; i += 1) {
        const idx = Math.trunc(Number(answers[i]));
        const choice = serverQuiz[i]?.choices?.[idx];
        if (choice && scores[choice.house] !== undefined) scores[choice.house] += 1;
      }
    }
    let bestScore = -1;
    let tied = [];
    for (const h of VALID_HOUSES) {
      if (scores[h] > bestScore) {
        bestScore = scores[h];
        tied = [h];
      } else if (scores[h] === bestScore) {
        tied.push(h);
      }
    }
    return tied[Math.floor(Math.random() * tied.length)] || "Gryffindor";
  }

  function getDhMysql() {
    const db = safeImport("dh-mysql");
    if (!db || typeof db.query !== "function" || typeof db.update !== "function") return null;
    return db;
  }

  function getRawMysql() {
    if (rawMysqlHandle) return rawMysqlHandle;
    try {
      if (typeof Exports !== "undefined" && typeof Exports.get === "function") {
        rawMysqlHandle = Exports.get("mysql", "db") || null;
      }
    } catch {
      rawMysqlHandle = null;
    }
    return rawMysqlHandle;
  }

  async function rawDbRun(sql, params) {
    const db = getRawMysql();
    if (!db) return null;
    if (typeof db.execute === "function") return db.execute(sql, params);
    if (typeof db.query === "function") return db.query(sql, params);
    return null;
  }

  function loadLocalState() {
    sortedMap.clear();
    for (const file of [LEGACY_STATE_PATH, STATE_PATH]) {
      if (!fs.existsSync(file)) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(file, "utf8"));
        if (raw && typeof raw === "object") {
          for (const [k, v] of Object.entries(raw)) {
            if (!VALID_HOUSES.includes(String(v))) continue;
            const normalizedKey = /^\d+$/.test(k) ? `char:${k}` : String(k);
            sortedMap.set(normalizedKey, String(v));
          }
        }
      } catch {}
    }
  }

  function saveLocalState() {
    try {
      const obj = {};
      for (const [k, v] of sortedMap) obj[k] = v;
      fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
      const tmp = `${STATE_PATH}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), "utf8");
      fs.renameSync(tmp, STATE_PATH);
    } catch {}
  }

  async function initDatabase() {
    const dhDb = getDhMysql();
    if (dhDb) {
      try {
        await dhDb.migrate(RESOURCE, MIGRATIONS);
        const rows = await dhDb.query("SELECT owner_key, house FROM dh_sortinghat_registry");
        if (Array.isArray(rows)) {
          for (const r of rows) {
            if (r?.owner_key && VALID_HOUSES.includes(String(r.house))) {
              sortedMap.set(String(r.owner_key), String(r.house));
            }
          }
        }
        // Backfill any local JSON entries into dh_sortinghat_registry
        for (const [ownerKey, house] of sortedMap) {
          try {
            await dhDb.update(
              "INSERT IGNORE INTO dh_sortinghat_registry (owner_key, house) VALUES (?, ?)",
              [ownerKey, house]
            );
          } catch {}
        }
        dhMysqlReady = true;
      } catch (err) {
        dhMysqlReady = false;
        console.warn(`[${RESOURCE}] dh-mysql migration failed; using JSON fallback:`, err?.message || err);
      }
    }

    // Optional core 'characters' table sync when running alongside dh-core / mysql
    if (getRawMysql() && getCore()) {
      try {
        const res = await rawDbRun("SELECT id, house FROM characters", []);
        const rows = Array.isArray(res) ? res : (Array.isArray(res?.rows) ? res.rows : []);
        for (const row of rows) {
          if (row?.id && VALID_HOUSES.includes(String(row.house))) {
            sortedMap.set(`char:${row.id}`, String(row.house));
          }
        }
      } catch {}
    }

    if (!dhMysqlReady && !getRawMysql()) {
      console.log(`[${RESOURCE}] Running standalone with JSON persistence (${STATE_PATH}).`);
    }
  }

  function syncPlayerLookHouse(player, house) {
    if (!player?.connected || !VALID_HOUSES.includes(house)) return;
    try { player.house = house; } catch {}
    try {
      const lk = player.getLook?.();
      if (lk && typeof player.setLook === "function" && String(lk.house || "") !== house) {
        player.setLook({ ...lk, house }, () => {});
      }
    } catch {}
  }

  function applySavedHouseIfAny(player) {
    if (!player?.connected) return;
    const saved = getSavedHouseForPlayer(player);
    if (!VALID_HOUSES.includes(saved)) return;

    const ch = getCoreCharacter(player);
    const core = getCore();
    if (ch && String(ch.house || "") !== saved) {
      const updated = { ...ch, house: saved };
      if (updated.look && typeof updated.look === "object") {
        updated.look = { ...updated.look, house: saved };
      }
      try { core?.characters?.setActive?.(player, updated); } catch {}
    }

    if (String(player.house || "") !== saved) {
      syncPlayerLookHouse(player, saved);
      if (typeof Events !== "undefined" && typeof Events.emit === "function") {
        Events.emit("playerAppearanceChanged", player);
      }
    }
  }

  async function persistHouse(player, house) {
    if (!player || !VALID_HOUSES.includes(house)) return false;
    const ownerKey = getOwnerKey(player);
    if (!ownerKey) return false;

    sortedMap.set(ownerKey, house);
    saveLocalState();

    try { player.house = house; } catch {}

    if (dhMysqlReady) {
      const dhDb = getDhMysql();
      if (dhDb) {
        try {
          await dhDb.update(
            "INSERT INTO dh_sortinghat_registry (owner_key, house) VALUES (?, ?) ON DUPLICATE KEY UPDATE house = VALUES(house)",
            [ownerKey, house]
          );
        } catch (err) {
          console.warn(`[${RESOURCE}] Failed to write dh_sortinghat_registry:`, err?.message || err);
        }
      }
    }

    const ch = getCoreCharacter(player);
    const core = getCore();
    if (ch && ch.id !== undefined && ch.id !== null) {
      const updated = { ...ch, house };
      if (updated.look && typeof updated.look === "object") {
        updated.look = { ...updated.look, house };
      }
      try { core?.characters?.setActive?.(player, updated); } catch {}

      if (getRawMysql()) {
        try {
          await rawDbRun("UPDATE characters SET house = ? WHERE id = ?", [house, ch.id]);
        } catch {}
        try {
          const res = await rawDbRun("SELECT look_json FROM characters WHERE id = ? LIMIT 1", [ch.id]);
          const rows = Array.isArray(res) ? res : (Array.isArray(res?.rows) ? res.rows : []);
          const rawLook = rows[0]?.look_json;
          if (rawLook) {
            const parsedLook = JSON.parse(String(rawLook));
            if (parsedLook && typeof parsedLook === "object") {
              parsedLook.house = house;
              await rawDbRun("UPDATE characters SET look_json = ? WHERE id = ?", [JSON.stringify(parsedLook), ch.id]);
            }
          }
        } catch {}
      }
    }

    if (typeof Events !== "undefined" && typeof Events.emit === "function") {
      Events.emit("playerAppearanceChanged", player);
    }
    return true;
  }

  function openFor(player, allowResort) {
    if (!player?.connected) return false;
    if (!cfg.enabled) {
      notify(player, "Sorting Hat", "The Sorting Ceremony is currently disabled.", "error");
      return false;
    }
    if (getCore() && !getCoreCharacter(player)) {
      notify(player, "Sorting Hat", "Select a character first.", "error");
      return false;
    }

    const curHouse = getSavedHouseForPlayer(player);
    const canResort = Boolean(allowResort || cfg.allowPlayerResort);
    if (!canResort && VALID_HOUSES.includes(curHouse)) {
      notify(player, "Sorting Hat", `You have already been sorted into ${curHouse}.`, "info");
      return false;
    }

    if (canResort) resortAllowed.add(player.id);
    else resortAllowed.delete(player.id);

    const { serverQuiz, clientQuestions } = buildShuffledQuiz();
    activeQuizzes.set(player.id, serverQuiz);
    void beginCeremony(player);
    player.emit("dh-sortinghat:open", JSON.stringify({
      characterName: getDisplayName(player),
      questions: clientQuestions,
      camera: cfg.camera,
      sitClip: STOOL_SIT_CLIP,
    }));
    return true;
  }

  async function setHouseExport(player, house) {
    const normalized = VALID_HOUSES.find((h) => h.toLowerCase() === String(house || "").trim().toLowerCase());
    if (!player?.connected || !normalized) return false;
    await persistHouse(player, normalized);
    syncPlayerLookHouse(player, normalized);
    return true;
  }

  if (typeof Exports !== "undefined" && typeof Exports.register === "function") {
    Exports.register("openFor", openFor);
    Exports.register("getHouse", (player) => getSavedHouseForPlayer(player));
    Exports.register("setHouse", setHouseExport);
    Exports.register("isSorted", (player) => isPlayerSorted(player));
  }

  Events.on("resourceStart", (name) => {
    if (name !== RESOURCE) return;
    loadConfig();
    loadLocalState();
    void initDatabase();
    registerTargetZone();
    spawnGreatHallStool();
    syncPromptToAll();
    console.log(
      `[${RESOURCE}] v1.0.0 ready (standalone=${!getCore()}, prompt=${usingTargetResource ? "dh-target" : "native"})`
    );
  });

  Events.on("loadingFinished", (player) => {
    if (!player?.connected) return;
    syncPromptToPlayer(player);
    setTimeout(() => applySavedHouseIfAny(player), 1000);
    setTimeout(() => applySavedHouseIfAny(player), 2800);
  });

  Events.on("dh:spawn:done", (payload) => {
    const id = payload?.playerId;
    try {
      const p = typeof PlayerManager !== "undefined" ? PlayerManager.get?.(id) : null;
      if (p?.connected) {
        syncPromptToPlayer(p);
        applySavedHouseIfAny(p);
      }
    } catch {}
  });

  Events.on("resourceStop", (name) => {
    if (name !== RESOURCE) return;
    for (const p of PlayerManager.getAll?.() || []) endCeremony(p);
    ceremonySessions.clear();
    destroyGreatHallStool();
    importCache.clear();
    importMissAt.clear();
    rawMysqlHandle = null;
  });

  Events.on("playerDisconnect", (player) => {
    if (player) {
      activeQuizzes.delete(player.id);
      resortAllowed.delete(player.id);
      endCeremony(player);
    }
  });

  Events.onClient("dh-sortinghat:interact", (player) => {
    if (!player?.connected || !cfg.enabled || !hasGreatHallCoords()) return;
    const pLoc = player.location?.() || player.position;
    if (!pLoc) return;
    const pose = computeStoolPoseFromSeat(cfg.seat, cfg.seat.yaw, true);
    const dist = Math.hypot(numOr(pLoc.x, 0) - pose.x, numOr(pLoc.y, 0) - pose.y, numOr(pLoc.z, 0) - pose.z);
    if (dist > numOr(cfg.seat.targetDistance, 200) + 80) return;
    if (isGreatHallStoolOccupied(player.id)) {
      notify(player, "Sorting Hat", "Another student is currently being sorted. Wait your turn.", "info");
      return;
    }
    openFor(player, cfg.allowPlayerResort || isAdmin(player));
  });

  Events.onClient("dh-sortinghat:seatReady", (player) => {
    if (!player?.connected) return;
    const session = ceremonySessions.get(player.id);
    if (!session || session.stoodUp) return;
    if (!session.ridden) {
      seatAndCrownPlayer(player, session);
    } else {
      attachSortingHatToHead(player, session);
    }
  });

  Events.onClient("dh-sortinghat:standCelebrate", (player) => {
    if (!player?.connected) return;
    const session = ceremonySessions.get(player.id);
    if (!session || session.stoodUp) return;
    standUpFromStool(player, session, false);
    if (session.sortedHouse) {
      syncPlayerLookHouse(player, session.sortedHouse);
    }
  });

  Events.onClient("dh-sortinghat:finish", (player) => {
    if (player) {
      activeQuizzes.delete(player.id);
      resortAllowed.delete(player.id);
      endCeremony(player);
    }
  });

  Events.on("chatCommand", (player, _msg, name, args) => {
    if (!player?.connected) return;
    const cmd = String(name || "").toLowerCase();
    if (cmd === "sortinghat") {
      openFor(player, cfg.allowPlayerResort || isAdmin(player));
    } else if (cmd === "resort") {
      if (!cfg.allowPlayerResort && !isAdmin(player)) {
        return notify(player, "Sorting Hat", "Admin permission required.", "error");
      }
      openFor(player, true);
    } else if (cmd === "hattune") {
      if (!isAdmin(player)) return;
      const list = args || [];
      const shouldSave = list.some((a) => String(a).toLowerCase() === "save");
      const nums = list.filter((a) => String(a).toLowerCase() !== "save").map(Number);
      const [x, y, z, pitch, yaw, roll, scale] = nums;
      hatOffset = {
        x: Number.isFinite(x) ? x : hatOffset.x,
        y: Number.isFinite(y) ? y : hatOffset.y,
        z: Number.isFinite(z) ? z : hatOffset.z,
        pitch: Number.isFinite(pitch) ? pitch : hatOffset.pitch,
        yaw: Number.isFinite(yaw) ? yaw : hatOffset.yaw,
        roll: Number.isFinite(roll) ? roll : hatOffset.roll,
        scale: Number.isFinite(scale) ? scale : numOr(hatOffset.scale, 1.04),
      };
      const session = ceremonySessions.get(player.id);
      if (session) attachSortingHatToHead(player, session);
      if (shouldSave) saveConfigToDisk();
      notify(player, "Hat Tune", `${JSON.stringify(hatOffset)}${shouldSave ? " (saved)" : ""}`, "info");
    } else if (cmd === "stooltune") {
      if (!isAdmin(player)) return;
      const list = args || [];
      const shouldSave = list.some((a) => String(a).toLowerCase() === "save");
      const nums = list.filter((a) => String(a).toLowerCase() !== "save").map(Number);
      const [x, y, z, yaw, offsetZ] = nums;
      stoolSeatOffset = {
        x: Number.isFinite(x) ? x : stoolSeatOffset.x,
        y: Number.isFinite(y) ? y : stoolSeatOffset.y,
        z: Number.isFinite(z) ? z : stoolSeatOffset.z,
        yaw: Number.isFinite(yaw) ? yaw : stoolSeatOffset.yaw,
      };
      if (Number.isFinite(offsetZ)) {
        cfg.stool.offsetZ = offsetZ;
        spawnGreatHallStool();
      }
      const session = ceremonySessions.get(player.id);
      if (session && !session.stoodUp) seatAndCrownPlayer(player, session);
      if (shouldSave) saveConfigToDisk();
      notify(player, "Stool Tune", `${JSON.stringify({ ...stoolSeatOffset, stoolOffsetZ: cfg.stool.offsetZ })}${shouldSave ? " (saved)" : ""}`, "info");
    } else if (cmd === "stoolhere") {
      if (!isAdmin(player)) return;
      const loc = player.location?.() || player.position;
      if (!loc || !Number.isFinite(Number(loc.x))) return;
      cfg.seat = {
        ...cfg.seat,
        x: Number(Number(loc.x).toFixed(2)),
        y: Number(Number(loc.y).toFixed(2)),
        z: Number(Number(loc.z).toFixed(2)),
        yaw: Number(numOr(player.yaw ?? loc.yaw, 0).toFixed(2)),
      };
      saveConfigToDisk();
      registerTargetZone();
      spawnGreatHallStool();
      syncPromptToAll();
      notify(
        player,
        "Sorting Stool",
        `Moved Great Hall Sorting Stool to (${cfg.seat.x}, ${cfg.seat.y}, ${cfg.seat.z}) yaw ${cfg.seat.yaw}`,
        "success"
      );
    }
  });

  Events.onClient("dh-sortinghat:submit", async (player, raw) => {
    if (!player?.connected) return;
    let d = raw;
    if (typeof raw === "string") {
      try { d = JSON.parse(raw); } catch { return; }
    }
    const curHouse = getSavedHouseForPlayer(player);
    const mayResort = resortAllowed.delete(player.id) || cfg.allowPlayerResort;
    if (!mayResort && VALID_HOUSES.includes(curHouse)) {
      player.emit("dh-sortinghat:close", "{}");
      return;
    }

    const serverQuiz = activeQuizzes.get(player.id);
    if (!serverQuiz || serverQuiz.length === 0) {
      player.emit("dh-sortinghat:close", "{}");
      return;
    }
    activeQuizzes.delete(player.id);

    const house = pickHouseFromAnswers(serverQuiz, d?.answers);
    const session = ceremonySessions.get(player.id);
    if (session) {
      session.sortedHouse = house;
      attachSortingHatToHead(player, session);
    }

    await persistHouse(player, house);
    if (!player?.connected) return;

    spawnRevealVfx(player, session);
    announceSorted(getDisplayName(player), house);

    player.emit("dh-sortinghat:result", JSON.stringify({
      house,
      mottoEn: HOUSE_MOTTOS[house]?.en || "",
      mottoId: HOUSE_MOTTOS[house]?.id || "",
    }));
    notify(player, "Sorting Hat", `Sorted into ${house}!`, "success");
  });
})();
