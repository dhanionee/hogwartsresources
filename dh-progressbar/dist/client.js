"use strict";

(function () {
  const RESOURCE = "dh-progressbar";
  const UI_URL = "fw://resources/dh-progressbar/dist/index.html";

  let view = -1;
  let pending = null;
  let closeTimer = null;
  let cancelBound = false;
  let stopped = false;

  function parse(raw) {
    if (typeof raw === "string") {
      try { return JSON.parse(raw); } catch { return {}; }
    }
    return raw && typeof raw === "object" ? raw : {};
  }

  function clearCloseTimer() {
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
  }

  function stopActiveAnim() {
    try {
      if (typeof LocalPlayer !== "undefined") {
        LocalPlayer.stopEmote?.();
        LocalPlayer.stopClip?.();
      }
    } catch {}
  }

  function onCancelKey() {
    if (!pending || stopped) return;
    const id = pending.id || "";
    try { Events.emitServer("dh-progressbar:cancelled", JSON.stringify({ id })); } catch {}
    destroyView(true);
  }

  function setCancelBound(enable) {
    if (typeof Key === "undefined") return;
    try {
      if (enable && !cancelBound && typeof Key.bind === "function") {
        Key.bind("x", "down", onCancelKey);
        cancelBound = true;
      } else if (!enable && cancelBound && typeof Key.unbind === "function") {
        Key.unbind("x", "down", onCancelKey);
        cancelBound = false;
      }
    } catch {}
  }

  function destroyView(stopAnim = false) {
    clearCloseTimer();
    setCancelBound(false);
    pending = null;
    if (stopAnim) stopActiveAnim();
    if (view < 0) return;
    const id = view;
    view = -1;
    try { Web.focusView(id, false); } catch {}
    try { Web.destroyView(id); } catch {}
  }

  function ensureView() {
    if (view >= 0) return view;
    view = Web.createView(UI_URL, { visible: true, focus: false, zIndex: 18 });
    if (view < 0) return -1;
    Web.on(view, "ready", () => {
      if (pending && view >= 0) Web.emit(view, "pb:start", pending);
    });
    Web.on(view, "done", () => {
      const id = pending?.id || "";
      try { Events.emitServer("dh-progressbar:completed", JSON.stringify({ id })); } catch {}
      destroyView(true);
    });
    return view;
  }

  function start(options = {}) {
    if (stopped) return false;
    clearCloseTimer();
    const durationMs = Math.max(250, Math.min(60000, Math.trunc(Number(options.durationMs) || 2000)));
    pending = {
      id: String(options.id || ""),
      label: String(options.label || "").trim().slice(0, 64),
      durationMs,
      startedAt: Date.now(),
    };
    setCancelBound(true);
    if (ensureView() >= 0) {
      Web.emit(view, "pb:start", pending);
    }
    closeTimer = setTimeout(() => {
      const id = pending?.id || "";
      try { Events.emitServer("dh-progressbar:completed", JSON.stringify({ id })); } catch {}
      destroyView(true);
    }, durationMs + 350);
    return true;
  }

  function stop() {
    destroyView(true);
    return true;
  }

  Events.on("dh-progressbar:start", (raw) => start(parse(raw)));
  Events.on("dh-progressbar:stop", () => stop());

  if (typeof Exports !== "undefined" && typeof Exports.register === "function") {
    Exports.register("start", start);
    Exports.register("stop", stop);
    Exports.register("isActive", () => view >= 0);
  }

  Events.on("resourceStop", (name) => {
    if (name && name !== RESOURCE) return;
    stopped = true;
    destroyView(false);
  });
})();
