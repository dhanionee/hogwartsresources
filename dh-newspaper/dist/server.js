"use strict";

(() => {
  const fs = require("node:fs");
  const path = require("node:path");

  const RESOURCE = "dh-newspaper";
  const CONFIG_PATH = path.join(__dirname, "..", "config.json");
  const STORE_PATH = path.resolve(process.cwd(), "data", "dh-newspaper.json");
  const PROP_KEY = "dh-newspaper-hand";

  const MIGRATIONS = [
    {
      version: 1,
      name: "create newspaper issues table",
      statements: [
        `CREATE TABLE IF NOT EXISTS dh_newspaper_issues (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
          kind VARCHAR(16) NOT NULL DEFAULT 'article',
          headline VARCHAR(140) NOT NULL,
          subhead VARCHAR(180) NOT NULL DEFAULT '',
          body TEXT NOT NULL,
          media_url VARCHAR(512) NOT NULL DEFAULT '',
          bounty INT UNSIGNED NOT NULL DEFAULT 0,
          author_name VARCHAR(96) NOT NULL DEFAULT 'Daily Prophet Desk',
          created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_newspaper_kind (kind, id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
      ]
    }
  ];

  const DEFAULT_CONFIG = {
    allowAnyonePublish: true,
    maxIssues: 40,
    readAnim: "/Game/Animation/Human/Stations/Silver/COM_03/SIG_STN_STND_FS_TreasureMap_Frustrated_v01_anm.SIG_STN_STND_FS_TreasureMap_Frustrated_v01_anm",
    prop: {
      enabled: true,
      mesh: "/Game/Gameplay/Stations/ChildProps/SM_HW_Newspaper_A.SM_HW_Newspaper_A",
      socket: "RightHand",
      offset: { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, scale: 0.85 }
    },
    sound: {
      banks: ["ui_owlmail_akb"],
      open: "UI_OwlMail_Envelope_Open"
    }
  };

  let config = DEFAULT_CONFIG;
  let dbReady = false;
  let memIssues = [];
  let memSeq = 1;

  function loadJsonStore() {
    try {
      if (!fs.existsSync(STORE_PATH)) return;
      const raw = JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
      if (Array.isArray(raw?.issues)) {
        memIssues = raw.issues;
        memSeq = Math.max(1, ...memIssues.map((i) => (Number(i.id) || 0) + 1));
      }
    } catch (err) {
      console.warn(`[${RESOURCE}] Failed to read local JSON store:`, err?.message || err);
    }
  }

  function saveJsonStore() {
    try {
      fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
      fs.writeFileSync(STORE_PATH, JSON.stringify({ issues: memIssues }, null, 2), "utf8");
    } catch (err) {
      console.warn(`[${RESOURCE}] Failed to save local JSON store:`, err?.message || err);
    }
  }

  function loadConfig() {
    try {
      if (!fs.existsSync(CONFIG_PATH)) return DEFAULT_CONFIG;
      const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
      return {
        ...DEFAULT_CONFIG,
        ...raw,
        prop: { ...DEFAULT_CONFIG.prop, ...(raw.prop || {}) },
        sound: { ...DEFAULT_CONFIG.sound, ...(raw.sound || {}) }
      };
    } catch (err) {
      console.warn(`[${RESOURCE}] Failed to load config.json:`, err?.message || err);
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

  function getPlayerName(player) {
    if (!player) return "Daily Prophet Desk";
    const core = safeImport("dh-core");
    try {
      const charName = core?.sessions?.get?.(player)?.character?.name;
      if (charName) return String(charName);
    } catch (_) {}
    return String(player.name || player.displayName || "Anonymous Wizard");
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
    try { player.sendChat?.(`[Daily Prophet] ${title}: ${message}`); } catch (_) {}
  }

  function isAllowedUrl(url) {
    const u = String(url || "").trim();
    if (!u) return true;
    return /^https?:\/\/.+/i.test(u);
  }

  async function initDatabase() {
    const db = getDb();
    if (!db) return false;
    if (typeof db.ready === "function" && !(await db.ready())) return false;
    await db.migrate(RESOURCE, MIGRATIONS);
    await db.update("DELETE FROM dh_newspaper_issues WHERE headline = ?", [
      "Unusual Owl Activity Over Transfiguration Courtyard"
    ]);
    dbReady = true;
    return true;
  }

  async function listIssues() {
    const db = getDb();
    if (db && dbReady) {
      const rows = await db.query(
        "SELECT id, kind, headline, subhead, body, media_url, bounty, author_name, created_at FROM dh_newspaper_issues ORDER BY id DESC LIMIT ?",
        [Math.max(5, Math.min(100, Number(config.maxIssues) || 40))]
      );
      return rows.map((r) => ({
        id: Number(r.id),
        kind: r.kind === "wanted" ? "wanted" : "article",
        headline: String(r.headline || ""),
        subhead: String(r.subhead || ""),
        body: String(r.body || ""),
        mediaUrl: String(r.media_url || ""),
        bounty: Math.max(0, Number(r.bounty) || 0),
        author: String(r.author_name || "Daily Prophet Desk"),
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at || new Date().toISOString())
      }));
    }
    return [...memIssues];
  }

  async function publishIssue(data, authorName) {
    const kind = data?.kind === "wanted" ? "wanted" : "article";
    const headline = String(data?.headline || "").trim().slice(0, 140);
    const subhead = String(data?.subhead || "").trim().slice(0, 180);
    const body = String(data?.body || "").trim().slice(0, 2200);
    const mediaUrl = String(data?.mediaUrl || "").trim().slice(0, 512);
    const bounty = kind === "wanted" ? Math.max(0, Math.min(100000, Math.trunc(Number(data?.bounty) || 0))) : 0;
    const author = String(authorName || "Daily Prophet Desk").slice(0, 96);

    if (!headline) return { ok: false, error: "Headline is required." };
    if (!body) return { ok: false, error: "Article text cannot be empty." };
    if (!isAllowedUrl(mediaUrl)) return { ok: false, error: "Media URL must start with http:// or https://." };

    const db = getDb();
    if (db && dbReady) {
      await db.update(
        "INSERT INTO dh_newspaper_issues (kind, headline, subhead, body, media_url, bounty, author_name) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [kind, headline, subhead, body, mediaUrl, bounty, author]
      );
      return { ok: true };
    }
    memIssues.unshift({
      id: memSeq++,
      kind,
      headline,
      subhead,
      body,
      mediaUrl,
      bounty,
      author,
      createdAt: new Date().toISOString()
    });
    saveJsonStore();
    return { ok: true };
  }

  async function deleteIssue(id) {
    const num = Number(id);
    if (!Number.isSafeInteger(num) || num <= 0) return false;
    const db = getDb();
    if (db && dbReady) {
      await db.update("DELETE FROM dh_newspaper_issues WHERE id = ?", [num]);
      return true;
    }
    memIssues = memIssues.filter((i) => i.id !== num);
    saveJsonStore();
    return true;
  }

  function equipNewspaper(player) {
    if (!player?.connected || !config.prop?.enabled || typeof player.equipProp !== "function") return;
    try {
      player.equipProp(config.prop.mesh, {
        key: PROP_KEY,
        socket: String(config.prop.socket || "RightHand"),
        offset: config.prop.offset || { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, scale: 0.85 }
      });
    } catch (_) {}
  }

  function clearNewspaper(player) {
    if (!player?.connected || typeof player.clearProp !== "function") return;
    try { player.clearProp(PROP_KEY); } catch (_) {}
  }

  function playOpenSound(player) {
    if (!player?.connected || !config.sound?.open || typeof Audio === "undefined" || typeof Audio.playSoundForPlayer !== "function") return;
    try { Audio.playSoundForPlayer(player, config.sound.open); } catch (_) {}
  }

  function canPublish(player) {
    if (config.allowAnyonePublish) return true;
    return Boolean(player?.isAdmin || player?.admin);
  }

  async function pushUi(player, open, notice, noticeKind) {
    if (!player?.connected) return;
    const issues = await listIssues();
    if (!player.connected) return;
    const payload = JSON.stringify({
      issues,
      canPublish: canPublish(player),
      notice: notice || "",
      noticeKind: noticeKind || ""
    });
    player.emit(open ? "dh-newspaper:open" : "dh-newspaper:sync", payload);
  }

  function handleCommand(player, message, command) {
    if (!player?.connected) return;
    const cmd = String(command || "").toLowerCase();
    if (cmd !== "prophet" && cmd !== "newspaper" && cmd !== "koran" && cmd !== "prophettest") return;
    equipNewspaper(player);
    playOpenSound(player);
    if (config.readAnim) {
      player.emit("dh-newspaper:anim", JSON.stringify({ play: true, path: config.readAnim }));
    }
    void pushUi(player, true);
  }

  Events.on("chatCommand", handleCommand);

  Events.onClient("dh-newspaper:request", (player) => {
    if (player?.connected) void pushUi(player, false);
  });

  Events.onClient("dh-newspaper:closed", (player) => {
    if (!player?.connected) return;
    clearNewspaper(player);
    player.emit("dh-newspaper:anim", JSON.stringify({ play: false }));
  });

  Events.onClient("dh-newspaper:publish", (player, raw) => {
    if (!player?.connected) return;
    if (!canPublish(player)) {
      player.emit("dh-newspaper:error", JSON.stringify({ error: "You do not have permission to publish." }));
      return;
    }
    let data = {};
    try { data = typeof raw === "string" ? JSON.parse(raw) : (raw || {}); } catch (_) {}
    void publishIssue(data, getPlayerName(player)).then(async (res) => {
      if (!player.connected) return;
      if (!res.ok) {
        player.emit("dh-newspaper:error", JSON.stringify({ error: res.error }));
        return;
      }
      safeNotify(player, "Daily Prophet", "New edition published to the press.", "success");
      await pushUi(player, false, "Published successfully.", "ok");
    });
  });

  Events.onClient("dh-newspaper:delete", (player, raw) => {
    if (!player?.connected || !canPublish(player)) return;
    let data = {};
    try { data = typeof raw === "string" ? JSON.parse(raw) : (raw || {}); } catch (_) {}
    void deleteIssue(data.id).then(() => pushUi(player, false, "Edition removed.", "ok"));
  });

  Events.on("playerDisconnect", (player) => {
    if (player) clearNewspaper(player);
  });

  Events.on("resourceStop", (name) => {
    if (name && name !== RESOURCE) return;
    for (const p of PlayerManager.getAll()) clearNewspaper(p);
  });

  if (typeof Exports !== "undefined" && typeof Exports.register === "function") {
    Exports.register("publishIssue", (data, author) => publishIssue(data, author));
    Exports.register("listIssues", () => listIssues());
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
      console.log(`[${RESOURCE}] ready (storage: ${ok ? "MySQL" : "standalone JSON"})`);
    });
  });
})();
