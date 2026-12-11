// This isolated-world script is injected only into the selected tab.
(() => {
  if (globalThis.captionRelayOverlay) return;
  globalThis.captionRelayOverlay = true;
  const host = document.createElement("div");
  host.setAttribute("popover", "manual");
  const styles = {
    all: "initial", position: "fixed", inset: "auto 0 7%", margin: "0 auto",
    padding: "0", border: "0", background: "transparent", width: "max-content",
    "max-width": "min(86vw, 1000px)", height: "auto", overflow: "visible",
    "pointer-events": "none", "z-index": "2147483647", "text-align": "center"
  };
  for (const [name, value] of Object.entries(styles)) host.style.setProperty(name, value, "important");
  const line = document.createElement("div");
  line.dir = "auto";
  line.style.cssText = "font:600 clamp(17px,2.1vw,36px)/1.35 system-ui,sans-serif;color:white;background:rgba(9,18,22,.91);border-radius:8px;padding:.3em .65em;overflow-wrap:anywhere;white-space:pre-line;text-align:center;box-shadow:0 2px 12px #0005;";
  host.attachShadow({ mode: "closed" }).append(line);
  const tracks = new WeakMap();
  let cue, track, timer, current;

  function detach() {
    host.remove();
    if (track && cue) {
      try { track.removeCue(cue); } catch { /* The player may have replaced its source. */ }
      track.mode = "disabled";
    }
    cue = track = null;
  }

  function paint() {
    detach();
    if (!current || current.until <= Date.now()) return;
    const full = document.fullscreenElement;
    if (full instanceof HTMLVideoElement && Number.isFinite(full.currentTime)) {
      try {
        track = tracks.get(full);
        if (!track) {
          track = full.addTextTrack("captions", "Caption Relay");
          tracks.set(full, track);
        }
        cue = new VTTCue(Math.max(0, full.currentTime - 0.1), full.currentTime + 12, current.text);
        track.mode = "showing";
        track.addCue(cue);
        return;
      } catch { detach(); }
    }
    line.textContent = current.text;
    line.lang = current.target;
    const parent = full && !(full instanceof HTMLIFrameElement) ? full : document.documentElement;
    parent.append(host);
    try { host.showPopover(); } catch { host.removeAttribute("popover"); }
  }

  function clear() {
    clearTimeout(timer);
    current = null;
    detach();
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === "relay.clear") clear();
    if (message.type !== "relay.caption") return;
    clearTimeout(timer);
    current = message;
    paint();
    if (!message.timed) timer = setTimeout(clear, Math.max(0, current.until - Date.now()));
  });
  document.addEventListener("seeking", e => {
    if (e.target instanceof HTMLMediaElement) {
      clear(); void chrome.runtime.sendMessage({type:"relay.seek"}).catch(() => {});
    }
  }, true);
  document.addEventListener("fullscreenchange", paint);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) paint(); });
})();
