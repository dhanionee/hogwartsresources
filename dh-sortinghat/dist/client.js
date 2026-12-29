"use strict";

(function () {
  const RESOURCE = "dh-sortinghat";
  const UI_URL = "fw://resources/dh-sortinghat/dist/index.html";
  const STOOL_SIT_CLIP = "/Game/Animation/Human/Stations/Sitting/Hu_Stn_Sit_Stool_Loop_anm.Hu_Stn_Sit_Stool_Loop_anm";
  const REVEAL_CHEER_CLIP = "/Game/Animation/Human/Stations/Stu_STN_Stand_Cheer_v01_anm.Stu_STN_Stand_Cheer_v01_anm";

  const FREE_CAMERA = false;
  let view = -1;
  let visible = false;
  let stopped = false;
  let pendingSync = null;
  let camActive = false;
  let sitTimers = [];
  let hiddenHudGroups = [];
  let escBound = false;
  let interactKeyName = "";
  let promptZone = null;
  let lastInteractAt = 0;
  let anchoredLocally = false;
  let wasHoodUp = false;
  let stoolSeatInfo = null;

  function onNativeEsc() {
    if (!visible || stopped) return;
    closeMenu();
  }

  function setEscBound(enable) {
    if (typeof Key === "undefined") return;
    try {
      if (enable && !escBound && typeof Key.bind === "function") {
        Key.bind("escape", onNativeEsc);
        escBound = true;
      } else if (!enable && escBound && typeof Key.unbind === "function") {
        Key.unbind("escape");
        escBound = false;
      }
    } catch {}
  }

  function onStandaloneInteractKey() {
    if (visible || stopped || !promptZone?.enabled) return;
    const now = Date.now();
    if (now - lastInteractAt < 650) return;
    try {
      const p = LocalPlayer?.getPosition?.();
      if (!p || !Number.isFinite(p.x)) return;
      const dist = Math.hypot(p.x - promptZone.x, p.y - promptZone.y, p.z - promptZone.z);
      if (dist <= (Number(promptZone.range) || 200)) {
        lastInteractAt = now;
        Events.emitServer("dh-sortinghat:interact", "{}");
      }
    } catch {}
  }

  function applyPromptBinding(cfgPrompt) {
    if (typeof Key === "undefined") return;
    if (interactKeyName) {
      try { Key.unbind?.(interactKeyName); } catch {}
      interactKeyName = "";
    }
    promptZone = cfgPrompt && cfgPrompt.enabled ? cfgPrompt : null;
    if (promptZone && typeof Key.bind === "function") {
      const k = String(promptZone.key || "f").toLowerCase();
      try {
        Key.bind(k, onStandaloneInteractKey);
        interactKeyName = k;
      } catch {}
    }
  }

  function clearSitTimers() {
    for (const t of sitTimers) clearTimeout(t);
    sitTimers = [];
  }

  function setHudHidden(hidden) {
    try { Events.emit("dh-hud:setVisible", !hidden); } catch {}
    if (typeof Hud === "undefined" || typeof Hud.groups !== "function") return;
    try {
      if (hidden) {
        if (hiddenHudGroups.length) return;
        for (const group of Hud.groups()) {
          if (Hud.hideGroup(group)) hiddenHudGroups.push(group);
        }
      } else {
        for (const group of hiddenHudGroups) Hud.showGroup(group);
        hiddenHudGroups = [];
      }
    } catch {}
  }

  function lowerHoodForHat() {
    wasHoodUp = false;
    try {
      if (typeof LocalPlayer !== "undefined" && typeof LocalPlayer.isHoodUp === "function" && LocalPlayer.isHoodUp()) {
        wasHoodUp = true;
        LocalPlayer.setHood?.(false);
      }
    } catch {}
  }

  function restoreHoodAfterHat() {
    if (!wasHoodUp) return;
    wasHoodUp = false;
    try { LocalPlayer?.setHood?.(true); } catch {}
  }

  function playStageClip(clip, loop = false, hold = false) {
    try {
      if (typeof LocalPlayer !== "undefined" && typeof LocalPlayer.playClip === "function") {
        LocalPlayer.playClip(clip, { loop, hold });
      }
    } catch {}
  }

  function applyLocalFallbackSeat(info) {
    if (!visible || stopped || !info) return;
    stoolSeatInfo = info;
    if (info.ridden) {
      if (anchoredLocally) {
        anchoredLocally = false;
        try { LocalPlayer?.releaseAnchor?.(); } catch {}
      }
      try { LocalPlayer?.stopPlayerInput?.(); } catch {}
      try { LocalPlayer?.setCastingEnabled?.(false); } catch {}
      return;
    }

    const a = info.anchor;
    if (a && Number.isFinite(Number(a.x)) && typeof LocalPlayer?.anchor === "function") {
      try {
        anchoredLocally = LocalPlayer.anchor({
          x: Number(a.x),
          y: Number(a.y),
          z: Number(a.z),
          yaw: Number(a.yaw) || 0,
          camera: false,
          seated: true,
        }) === true;
      } catch {
        anchoredLocally = false;
      }
    }
    playStageClip(info.clip || STOOL_SIT_CLIP, true, true);
  }

  function releaseLocalSeat(exitSpot) {
    if (anchoredLocally) {
      anchoredLocally = false;
      try {
        if (exitSpot && Number.isFinite(Number(exitSpot.x))) {
          LocalPlayer?.releaseAnchor?.(exitSpot);
        } else {
          LocalPlayer?.releaseAnchor?.();
        }
      } catch {}
    }
  }

  function stopSitPose() {
    clearSitTimers();
    releaseLocalSeat();
    stoolSeatInfo = null;
    try {
      if (typeof LocalPlayer !== "undefined") {
        LocalPlayer.stopEmote?.();
        LocalPlayer.stopClip?.();
        LocalPlayer.setCastingEnabled?.(true);
        LocalPlayer.restorePlayerInput?.();
      }
    } catch {}
  }

  function startCeremonyCamera(camCfg, stage = "quiz") {
    if (FREE_CAMERA) return;
    try {
      const p = LocalPlayer?.getPosition?.();
      const r = LocalPlayer?.getRotation?.();
      if (!p || !Number.isFinite(p.x)) return;

      const head = typeof LocalPlayer?.getBonePosition === "function"
        ? LocalPlayer.getBonePosition("head")
        : null;

      const facingYaw = Number.isFinite(Number(stoolSeatInfo?.stool?.yaw))
        ? Number(stoolSeatInfo.stool.yaw)
        : (Number(r?.yaw) || 0);
      const rad = (facingYaw * Math.PI) / 180;
      const rightX = -Math.sin(rad);
      const rightY = Math.cos(rad);

      let dist = Number(camCfg?.distance) || 148;
      let sideShift = 14;
      let camLift = Number(camCfg?.heightOffset) || 10;
      let headLift = 3;
      let fov = 37;
      let duration = 0.5;
      let pitch = -4;

      if (stage === "deliberate") {
        dist = 114;
        sideShift = 8;
        camLift = 8;
        headLift = 6;
        fov = 33;
        duration = 0.75;
        pitch = -4.5;
      } else if (stage === "stand") {
        dist = 192;
        sideShift = 16;
        camLift = 14;
        headLift = -8;
        fov = 40;
        duration = 0.65;
        pitch = -3.5;
      }

      const baseX = head && Number.isFinite(head.x) ? head.x : p.x;
      const baseY = head && Number.isFinite(head.y) ? head.y : p.y;
      const baseZ = head && Number.isFinite(head.z)
        ? head.z + headLift
        : p.z + (Number(camCfg?.targetOffsetZ) || 38);

      const tx = baseX + rightX * (sideShift * 0.45);
      const ty = baseY + rightY * (sideShift * 0.45);
      const tz = baseZ;

      const cx = baseX + Math.cos(rad) * dist + rightX * sideShift;
      const cy = baseY + Math.sin(rad) * dist + rightY * sideShift;
      const cz = tz + camLift;

      const lookYaw = (Math.atan2(ty - cy, tx - cx) * 180) / Math.PI;
      const pose = {
        position: { x: cx, y: cy, z: cz },
        rotation: { pitch, yaw: lookYaw, roll: 0 },
        fov,
      };
      if (typeof Camera?.activate === "function") {
        camActive = Camera.activate(pose, { duration }) !== false;
      }
    } catch {}
  }

  function stopCeremonyCamera() {
    if (!camActive) return;
    camActive = false;
    try {
      if (typeof Camera?.restore === "function") Camera.restore({ duration: 0.4 });
      else Camera?.stop?.();
    } catch {}
  }

  function parse(raw) {
    if (typeof raw === "string") {
      try { return JSON.parse(raw); } catch { return {}; }
    }
    return raw && typeof raw === "object" ? raw : {};
  }

  function triggerStandAndCheer() {
    if (!visible || stopped) return;
    const st = stoolSeatInfo?.stool;
    let exitSpot = null;
    if (st && Number.isFinite(Number(st.x))) {
      const rad = ((Number(st.yaw) || 0) * Math.PI) / 180;
      exitSpot = {
        x: Number(st.x) + Math.cos(rad) * 60,
        y: Number(st.y) + Math.sin(rad) * 60,
        z: Number(st.floorZ),
        yaw: Number(st.yaw) || 0,
      };
    }
    releaseLocalSeat(exitSpot);
    try { Events.emitServer("dh-sortinghat:standCelebrate", "{}"); } catch {}
    sitTimers.push(setTimeout(() => {
      if (!visible || stopped) return;
      startCeremonyCamera(pendingSync?.camera, "stand");
      playStageClip(REVEAL_CHEER_CLIP, false, false);
    }, 240));
  }

  function ensureView() {
    if (view >= 0) return view;
    view = Web.createView(UI_URL, { visible: false, focus: false, zIndex: 29 });
    if (view < 0) return -1;
    Web.on(view, "ready", () => {
      if (pendingSync && view >= 0) Web.emit(view, "sh:open", pendingSync);
    });
    Web.on(view, "close", () => closeMenu());
    Web.on(view, "deliberate", () => {
      if (visible && !stopped) startCeremonyCamera(pendingSync?.camera, "deliberate");
    });
    Web.on(view, "submit", (raw) => {
      Events.emitServer("dh-sortinghat:submit", JSON.stringify(parse(raw)));
    });
    Web.on(view, "standCelebrate", () => {
      triggerStandAndCheer();
    });
    return view;
  }

  function openMenu(data) {
    if (stopped) return;
    pendingSync = data || {};
    if (ensureView() < 0) return;
    visible = true;
    lowerHoodForHat();
    setHudHidden(true);
    setEscBound(true);
    Web.showView(view);
    Web.focusView(view, !FREE_CAMERA);
    Web.emit(view, "sh:open", pendingSync);

    clearSitTimers();
    sitTimers.push(setTimeout(() => {
      if (!visible || stopped) return;
      try { Events.emitServer("dh-sortinghat:seatReady", "{}"); } catch {}
      startCeremonyCamera(pendingSync?.camera, "quiz");
    }, 360));
    sitTimers.push(setTimeout(() => {
      if (!visible || stopped) return;
      startCeremonyCamera(pendingSync?.camera, "quiz");
    }, 820));
  }

  function closeMenu() {
    if (!visible && view < 0) return;
    visible = false;
    pendingSync = null;
    setEscBound(false);
    stopCeremonyCamera();
    stopSitPose();
    restoreHoodAfterHat();
    try { Events.emitServer("dh-sortinghat:finish", "{}"); } catch {}
    setHudHidden(false);
    if (view >= 0) {
      const id = view;
      view = -1;
      try { Web.focusView(id, false); } catch {}
      try { Web.destroyView(id); } catch {}
    }
  }

  Events.on("dh-sortinghat:promptSync", (raw) => applyPromptBinding(parse(raw)));
  Events.on("dh-sortinghat:open", (raw) => openMenu(parse(raw)));
  Events.on("dh-sortinghat:seated", (raw) => {
    const info = parse(raw);
    applyLocalFallbackSeat(info);
    sitTimers.push(setTimeout(() => {
      if (visible && !stopped) startCeremonyCamera(pendingSync?.camera, "quiz");
    }, 180));
  });
  Events.on("dh-sortinghat:close", () => closeMenu());
  Events.on("dh-sortinghat:result", (raw) => {
    const data = parse(raw);
    if (visible && !stopped) {
      startCeremonyCamera(pendingSync?.camera, "deliberate");
    }
    if (view >= 0) Web.emit(view, "sh:result", data);
  });

  Events.on("resourceStop", (name) => {
    if (name && name !== RESOURCE) return;
    stopped = true;
    applyPromptBinding(null);
    closeMenu();
  });
})();
