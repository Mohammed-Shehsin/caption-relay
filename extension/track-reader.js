// Each port owns one session and restores tracks it temporarily enables.
(() => {
  if (globalThis.relayTrackReader) return;
  globalThis.relayTrackReader = true;
  chrome.runtime.onConnect.addListener(port => {
    if (port.name !== "relay.tracks") return;
    let media, track, previous, timer, last = null, established = false;
    function cleanup() {
      clearInterval(timer);
      track?.removeEventListener("cuechange", update);
      if (previous === "disabled" && track?.mode === "hidden") track.mode = previous;
    }
    function update() {
      if (!media.isConnected || track.mode === "disabled" || !Array.from(media.textTracks).includes(track)) {
        cleanup(); port.postMessage({fallback:true}); return;
      }
      const cues = Array.from(track.activeCues || []);
      const text = cues.map(c => c.getCueAsHTML?.().textContent ?? c.text ?? "").join("\n").trim();
      if (text !== last) { last = text; port.postMessage({text,source:track.language.toLowerCase().split("-")[0]}); }
    }
    port.onDisconnect.addListener(cleanup);
    port.onMessage.addListener(({target, supported}) => {
      const players = Array.from(document.querySelectorAll("video,audio")).sort((a,b) => Number(a.paused)-Number(b.paused));
      for (const player of players) {
        const tracks = Array.from(player.textTracks).filter(t => ["captions","subtitles"].includes(t.kind) &&
          t.label !== "Caption Relay" && supported.includes(t.language.toLowerCase().split("-")[0]));
        const chosen = tracks.find(t => t.language.toLowerCase().split("-")[0] === target) || tracks.find(t => t.mode === "showing") || tracks[0];
        if (!chosen) continue;
        media = player; track = chosen; previous = track.mode;
        if (previous === "disabled") track.mode = "hidden";
        const started = Date.now();
        function scan() {
          if (!established && !track.cues?.length) {
            if (Date.now() - started > 1200) { cleanup(); port.postMessage({fallback:true}); }
            return;
          }
          if (!established) { established = true; track.addEventListener("cuechange",update); port.postMessage({ready:true}); }
          update();
        }
        timer = setInterval(scan,250); scan(); return;
      }
      port.postMessage({fallback:true});
    });
  });
})();
