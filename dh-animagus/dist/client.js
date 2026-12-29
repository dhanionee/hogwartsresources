"use strict";

(() => {
  const RESOURCE = "dh-animagus";
  const UI_URL = "fw://resources/dh-animagus/dist/index.html";
  const STEP_MS = 16;
  const WALL_CM = 45;
  const HUMAN_HALF_BODY = 92;
  let flight = null;
  let needsHumanSettle = false;
  let restoreTimers = [];
  let view = -1;
  let ready = false;
  let pendingSync = null;

  function clearRestoreTimers() {
    while (restoreTimers.length > 0) {
      clearTimeout(restoreTimers.pop());
    }
  }

  function applyNormalPhysics() {
    if (flight || typeof LocalPlayer === "undefined") return;
    try {
      if (typeof LocalPlayer.restoreGravity === "function" && LocalPlayer.restoreGravity() === false) {
        console.warn(`[${RESOURCE}] gravity still held suspended by another resource`);
      }
    } catch (_) {}
    try { LocalPlayer.resetFall(); } catch (_) {}
    try { LocalPlayer.setCollision(true); } catch (_) {}
    try { LocalPlayer.restorePlayerInput(); } catch (_) {}
  }

  function settleOnGround(x, y, floorZ, fallbackZ) {
    applyNormalPhysics();
    let anchored = false;
    if (typeof LocalPlayer.anchor === "function" && typeof LocalPlayer.releaseAnchor === "function") {
      try {
        anchored = LocalPlayer.anchor({ x, y, z: floorZ }) === true;
      } catch (_) {
        anchored = false;
      }
    }
    if (anchored) {
      restoreTimers.push(setTimeout(() => {
        if (flight) return;
        try { LocalPlayer.releaseAnchor(); } catch (_) {}
        applyNormalPhysics();
      }, 60));
      return;
    }
    try {
      LocalPlayer.setPosition(x, y, fallbackZ);
      LocalPlayer.clearVelocity();
    } catch (_) {}
    applyNormalPhysics();
    restoreTimers.push(setTimeout(applyNormalPhysics, 220));
  }

  function closeView() {
    if (view >= 0) {
      try {
        Web.focusView(view, false);
        Web.destroyView(view);
      } catch (_) {}
      view = -1;
    }
    ready = false;
    pendingSync = null;
  }

  function openView(payload) {
    pendingSync = payload || {};
    if (view < 0) {
      try {
        view = Web.createView(UI_URL, { visible: true });
      } catch (_) {
        view = -1;
        return;
      }
      Web.on(view, "ready", () => {
        ready = true;
        if (pendingSync !== null) {
          try { Web.emit(view, "animagus:sync", pendingSync); } catch (_) {}
        } else {
          try { Events.emitServer("dh-animagus:request", "{}"); } catch (_) {}
        }
      });
      Web.on(view, "close", () => closeView());
      Web.on(view, "transform", (raw) => {
        try { Events.emitServer("dh-animagus:transform", JSON.stringify(parse(raw))); } catch (_) {}
      });
      Web.on(view, "register", (raw) => {
        try { Events.emitServer("dh-animagus:register", JSON.stringify(parse(raw))); } catch (_) {}
      });
      Web.on(view, "revert", () => {
        try { Events.emitServer("dh-animagus:revert", "{}"); } catch (_) {}
      });
      Web.on(view, "toggleFly", () => {
        try { Events.emitServer("dh-animagus:toggleFly", "{}"); } catch (_) {}
      });
      Web.on(view, "patronus", (raw) => {
        try { Events.emitServer("dh-animagus:patronus", JSON.stringify(parse(raw))); } catch (_) {}
      });
      Web.on(view, "setPatronus", (raw) => {
        try { Events.emitServer("dh-animagus:setPatronus", JSON.stringify(parse(raw))); } catch (_) {}
      });
    } else if (ready) {
      try { Web.emit(view, "animagus:sync", pendingSync); } catch (_) {}
    }
    try { Web.focusView(view, true); } catch (_) {}
  }

  function parse(raw) {
    if (raw && typeof raw === "object") return raw;
    if (typeof raw === "string") {
      try { return JSON.parse(raw); } catch (_) { return {}; }
    }
    return {};
  }

  function groundBelow(at) {
    try {
      const hit = World.lineTrace(at, { x: at.x, y: at.y, z: at.z - 20000 });
      if (!hit || hit.startPenetrating) return null;
      return hit.impactPoint || hit.location || null;
    } catch (_) {
      return null;
    }
  }

  function stepFlight() {
    if (!flight || typeof LocalPlayer === "undefined") return;
    if (view < 0) {
      let camRot = null;
      try {
        camRot = (typeof Camera !== "undefined" && Camera.capture?.()?.rotation) || LocalPlayer.getControlRotation?.();
      } catch (_) {}
      if (camRot) {
        const yaw = (Number(camRot.yaw) * Math.PI) / 180;
        const pitch = ((((Number(camRot.pitch) + 180) % 360) - 180) * Math.PI) / 180;
        const ahead = (Key.isDown("w") ? 1 : 0) - (Key.isDown("s") ? 1 : 0);
        const side = (Key.isDown("d") ? 1 : 0) - (Key.isDown("a") ? 1 : 0);
        const lift = (Key.isDown("space") ? 1 : 0) - (Key.isDown("ctrl") ? 1 : 0);

        const wish = {
          x: Math.cos(pitch) * Math.cos(yaw) * ahead - Math.sin(yaw) * side,
          y: Math.cos(pitch) * Math.sin(yaw) * ahead + Math.cos(yaw) * side,
          z: Math.sin(pitch) * ahead + lift
        };
        const len = Math.hypot(wish.x, wish.y, wish.z);
        const at = flight.at;

        if (len > 0) {
          const reach = (flight.speed * STEP_MS) / 1000;
          const dir = { x: wish.x / len, y: wish.y / len, z: wish.z / len };
          const to = { x: at.x + dir.x * reach, y: at.y + dir.y * reach, z: at.z + dir.z * reach };
          const wall = World.lineTrace(at, {
            x: to.x + dir.x * WALL_CM,
            y: to.y + dir.y * WALL_CM,
            z: to.z + dir.z * WALL_CM
          });
          if (!wall || wall.startPenetrating) flight.at = to;
        }
      }
    }

    try {
      LocalPlayer.clearVelocity();
      LocalPlayer.setPosition(flight.at.x, flight.at.y, flight.at.z);
      const now = Date.now();
      if (now - flight.fallAt >= 500) {
        flight.fallAt = now;
        LocalPlayer.resetFall();
      }
    } catch (_) {}
  }

  function takeOff(speed) {
    if (flight || typeof LocalPlayer === "undefined") return;
    clearRestoreTimers();
    const at = LocalPlayer.getPosition?.();
    if (!at) return;
    const ground = groundBelow(at);
    const startAt = { x: at.x, y: at.y, z: at.z + 260 };
    needsHumanSettle = true;
    flight = {
      at: startAt,
      speed: Math.max(300, Number(speed) || 1150),
      stand: ground ? Math.max(40, at.z - ground.z) : 70,
      fallAt: Date.now(),
      timer: setInterval(stepFlight, STEP_MS)
    };
    if (view >= 0) closeView();
    try {
      LocalPlayer.stopPlayerInput();
      LocalPlayer.setCollision(false);
      LocalPlayer.clearVelocity();
      LocalPlayer.resetFall();
      LocalPlayer.setPosition(startAt.x, startAt.y, startAt.z);
    } catch (_) {}
  }

  function land(forceRestore) {
    clearRestoreTimers();
    const wasFlying = Boolean(flight);
    let at = null;
    let stand = HUMAN_HALF_BODY;
    if (wasFlying) {
      clearInterval(flight.timer);
      at = flight.at;
      stand = Math.max(HUMAN_HALF_BODY, flight.stand);
      flight = null;
    } else if (!forceRestore || typeof LocalPlayer === "undefined") {
      return;
    }
    if (wasFlying && at) {
      const ground = groundBelow(at);
      try { LocalPlayer.clearVelocity(); } catch (_) {}
      const floorZ = ground ? ground.z : (at.z - stand);
      settleOnGround(at.x, at.y, floorZ, floorZ + stand);
      return;
    }
    applyNormalPhysics();
    restoreTimers.push(setTimeout(applyNormalPhysics, 220));
  }

  Events.on("dh-animagus:clip", (raw) => {
    const d = parse(raw);
    const clip = String(d.path || "").trim();
    if (!clip || typeof LocalPlayer === "undefined" || typeof LocalPlayer.playClip !== "function") return;
    try {
      LocalPlayer.playClip(clip, { loop: d.loop === true, hold: d.hold === true });
    } catch (_) {}
  });

  Events.on("dh-animagus:dodge", (raw) => {
    const d = parse(raw);
    if (typeof LocalPlayer === "undefined" || typeof LocalPlayer.setDodgeEnabled !== "function") return;
    try { LocalPlayer.setDodgeEnabled(Boolean(d.enabled)); } catch (_) {}
  });

  Events.on("dh-animagus:fly", (raw) => {
    const d = parse(raw);
    if (d.on) takeOff(d.speed);
    else land(true);
  });

  Events.on("dh-animagus:restore", () => {
    if (flight) return;
    needsHumanSettle = false;
    applyNormalPhysics();
  });

  Events.on("dh-animagus:open", (raw) => openView(parse(raw)));
  Events.on("dh-animagus:sync", (raw) => {
    const data = parse(raw);
    pendingSync = data;
    if (view >= 0 && ready) {
      try { Web.emit(view, "animagus:sync", data); } catch (_) {}
    }
  });
  Events.on("dh-animagus:error", (raw) => {
    if (view >= 0 && ready) {
      try { Web.emit(view, "animagus:error", parse(raw)); } catch (_) {}
    }
  });

  Events.on("resourceStop", (name) => {
    if (name && name !== RESOURCE) return;
    clearRestoreTimers();
    closeView();
    land(true);
    clearRestoreTimers();
    try {
      if (typeof LocalPlayer !== "undefined" && typeof LocalPlayer.setDodgeEnabled === "function") {
        LocalPlayer.setDodgeEnabled(true);
      }
    } catch (_) {}
  });

  console.info(`[${RESOURCE}] client ready`);
})();
