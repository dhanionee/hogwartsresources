"use strict";

(() => {
  const RESOURCE = "dh-newspaper";
  const UI_URL = "fw://resources/dh-newspaper/dist/index.html";
  let view = -1;
  let ready = false;
  let pendingSync = null;

  function parse(raw) {
    if (raw && typeof raw === "object") return raw;
    if (typeof raw === "string") {
      try { return JSON.parse(raw); } catch (_) { return {}; }
    }
    return {};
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
    try { Events.emitServer("dh-newspaper:closed", "{}"); } catch (_) {}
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
          try { Web.emit(view, "prophet:sync", pendingSync); } catch (_) {}
        } else {
          try { Events.emitServer("dh-newspaper:request", "{}"); } catch (_) {}
        }
      });
      Web.on(view, "close", () => closeView());
      Web.on(view, "publish", (raw) => {
        try { Events.emitServer("dh-newspaper:publish", JSON.stringify(parse(raw))); } catch (_) {}
      });
      Web.on(view, "delete", (raw) => {
        try { Events.emitServer("dh-newspaper:delete", JSON.stringify(parse(raw))); } catch (_) {}
      });
    } else if (ready) {
      try { Web.emit(view, "prophet:sync", pendingSync); } catch (_) {}
    }
    try { Web.focusView(view, true); } catch (_) {}
  }

  Events.on("dh-newspaper:open", (raw) => openView(parse(raw)));
  Events.on("dh-newspaper:sync", (raw) => {
    const data = parse(raw);
    pendingSync = data;
    if (view >= 0 && ready) {
      try { Web.emit(view, "prophet:sync", data); } catch (_) {}
    }
  });
  Events.on("dh-newspaper:error", (raw) => {
    if (view >= 0 && ready) {
      try { Web.emit(view, "prophet:error", parse(raw)); } catch (_) {}
    }
  });

  Events.on("dh-newspaper:anim", (raw) => {
    const d = parse(raw);
    if (typeof LocalPlayer === "undefined") return;
    if (d.play && d.path && typeof LocalPlayer.playClip === "function") {
      try { LocalPlayer.playClip(String(d.path), { loop: true, hold: true }); } catch (_) {}
    } else if (typeof LocalPlayer.stopEmote === "function") {
      try { LocalPlayer.stopEmote(); } catch (_) {}
    }
  });

  Events.on("resourceStop", (name) => {
    if (name && name !== RESOURCE) return;
    try {
      if (typeof LocalPlayer !== "undefined" && typeof LocalPlayer.stopEmote === "function") {
        LocalPlayer.stopEmote();
      }
    } catch (_) {}
    if (view >= 0) {
      try {
        Web.focusView(view, false);
        Web.destroyView(view);
      } catch (_) {}
      view = -1;
    }
    ready = false;
    pendingSync = null;
  });

  console.info(`[${RESOURCE}] client ready`);
})();
