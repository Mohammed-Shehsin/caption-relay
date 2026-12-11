import { Capture } from "./capture.js";
import { configure, prepare, sendPhrase, server, translateCue } from "./processing.js";

const el = (id) => document.getElementById(id);
const languageNames = new Intl.DisplayNames(["en"], { type: "language" });
const languageLabels = { ba: "Bashkir", ff: "Fulah", ns: "Northern Sotho", ss: "Swati", tl: "Tagalog" };
const nameOf = (code) => languageLabels[code] || languageNames.of(code) || code;
let candidate, session, expiry, pip, pipLine, pipState;
let ready = false, checking = false, mode = "tab", caption = "", detected = "";
let state = "Subtitles", firstProbe = true, overlay = false;
let sampleRequest;

function message(text, isError = false) {
  el("status").textContent = text;
  el("status").dataset.error = String(isError);
}

function renderCaption() {
  const target = el("language").value || "en";
  const placeholder = session ? "Listening for speech…" : "Your subtitles will appear here.";
  el("caption").textContent = caption || placeholder;
  el("caption").classList.toggle("empty", !caption);
  el("caption").lang = caption ? target : "en";
  el("monitor-state").textContent = state;
  el("detected").textContent = detected ? nameOf(detected) : "Auto-detect";
  el("destination").textContent = nameOf(target);
  if (pip && !pip.closed) {
    pipLine.textContent = caption || placeholder;
    pipLine.lang = caption ? target : "en";
    pipState.textContent = detected ? nameOf(detected) + " → " + nameOf(target) : state;
  }
}

function controls() {
  el("sources").disabled = !!session;
  el("spoken").disabled = !!session || !!sampleRequest;
  for (const id of ["address","code","check"]) el(id).disabled = !!session || !!sampleRequest;
  el("toggle").disabled = !!sampleRequest || (!session && (!ready || (mode === "tab" && !candidate?.supported)));
  el("sample").disabled = !ready || !!sampleRequest || !!session;
  el("toggle").textContent = session ? "Stop captions" : "Start captions";
  el("toggle").dataset.active = String(!!session);
  const tab = session?.tab || candidate;
  el("source-detail").textContent = mode === "system"
    ? "Choose Entire screen and enable Share system audio. This includes sound from other apps."
    : tab?.supported ? "Selected tab · " + tab.label : "Click the extension on the website playing your media.";
}

function checkEngine() {
  ready = true;
  el("engine").textContent = server ? "Shared server" : "On device";
  el("engine").dataset.state = "ready";
  el("privacy").textContent = server ? "Start sends selected audio to " + server : "Audio stays on this device. First use downloads the selected models.";
  controls();
}

async function applyServer() {
  try {
    const raw = el("address").value.trim();
    const token = el("code").value.trim();
    let origin = "";
    if (raw) {
      const url = new URL(raw);
      if ((url.protocol !== "https:" && url.origin !== "http://127.0.0.1:43175") || url.username || url.password || url.search || url.hash || url.pathname !== "/") throw Error("Enter an HTTPS origin without a path.");
      if (url.protocol === "https:" && !token) throw Error("Enter the server access code.");
      if (!await chrome.permissions.request({origins:[url.protocol+"//"+url.hostname+"/*"]})) throw Error("Server permission was declined.");
      origin = url.origin;
    }
    await chrome.storage.local.set({origin, token:origin ? token : ""});
    configure(origin,origin ? token : "");
    checkEngine();
    message("Processing settings saved.");
  } catch (error) { message(error.message,true); }
}

function tabMessage(active, data) {
  if (active?.mode !== "tab" || !overlay) return;
  void chrome.tabs.sendMessage(active.tab.id, data, { frameId: 0 }).catch(() => {});
}

function showCaption(active, result) {
  if (session !== active) return;
  caption = result.text;
  state = "Live · " + result.delay.toFixed(1) + " s since last voiced frame";
  detected = result.source || "";
  const duration = Math.max(3400, Math.min(9000, 1400 + caption.length * 62));
  tabMessage(active, { type: "relay.caption", text: caption, target: active.target, until: Date.now() + duration });
  renderCaption();
  clearTimeout(expiry);
  expiry = setTimeout(() => { caption = ""; renderCaption(); }, duration);
}

function stop(reason = "", error = false) {
  const previous = session;
  session = null;
  previous?.port?.disconnect();
  previous?.close();
  tabMessage(previous, { type: "relay.clear" });
  overlay = false;
  clearTimeout(expiry);
  caption = detected = "";
  state = "Subtitles";
  controls();
  renderCaption();
  message(reason, error);
}

async function start() {
  if (session || sampleRequest || !ready || (mode === "tab" && !candidate?.supported)) return;
  const active = new Capture(mode, candidate, el("language").value, {
    caption: (result) => showCaption(active, result),
    lag: () => { if (session === active) message("The engine is catching up. Some audio was skipped."); },
    ended: (reason) => { if (session === active) stop(reason, true); }
  });
  active.spoken = el('spoken').value;
  session = active;
  caption = detected = "";
  state = "Connecting audio";
  message("");
  renderCaption();
  controls();
  try {
    if (active.mode === "tab" && await startTracks(active)) return;
    if (session !== active) return;
    await active.start();
    if (session === active) message("");
    if (session !== active) return;
    if (active.mode === "tab") {
      try {
        await chrome.scripting.executeScript({ target: { tabId: active.tab.id }, files: ["overlay.js"] });
        if (session !== active) return;
        overlay = true;
      } catch {
        if (session !== active) return;
        message("Chrome blocked the on-page overlay. Use Float captions to see subtitles over the player.");
      }
    }
    state = "Live subtitles";
    renderCaption();
  } catch (error) {
    if (session !== active) return;
    let reason = error.message || "Audio capture failed.";
    if (error.name === "NotAllowedError") reason = "Sharing was cancelled or blocked. Start again and allow audio capture.";
    if (active.mode === "tab" && /invoked|activeTab|cannot access|permission/i.test(reason)) {
      reason = "Click the extension icon on the media tab again, then start captions.";
    }
    stop(reason, true);
  }
}

async function startTracks(active) {
  let port;
  try {
    await chrome.scripting.executeScript({target:{tabId:active.tab.id}, files:["overlay.js","track-reader.js"]});
    if (session !== active) return true;
    port = chrome.tabs.connect(active.tab.id,{name:"relay.tracks",frameId:0});
  } catch { return false; }
  active.port = port;
  let latest, generation = 0, busy = false, using = false;
  function clearCue() {
    caption = detected = "";
    tabMessage(active,{type:"relay.clear"});
    renderCaption();
  }
  active.refreshCue = () => {
    generation++;
    clearCue();
    if (busy || !latest?.text) return;
    busy = true;
    void (async () => {
      try {
        while (session === active && latest?.text) {
          const version = generation;
          const {text,source} = latest;
          const translated = await translateCue(text,source,active.target,active.loading.signal);
          if (session !== active || !active.port) return;
          if (version !== generation) continue;
          caption = translated; detected = source;
          tabMessage(active,{type:"relay.caption",text:caption,target:active.target,timed:true,until:Number.MAX_SAFE_INTEGER});
          renderCaption(); message(""); break;
        }
      } catch (e) { if (session === active) message("Subtitle translation failed. " + e.message,true); }
      finally { busy = false; }
    })();
  };
  return new Promise(resolve => {
    function fallback() {
      if (active.port !== port) return;
      active.port = null; latest = null; generation++; active.refreshCue = null;
      port.disconnect(); resolve(false);
      if (using && session === active) {
        clearCue(); state = "Listening"; renderCaption();
        active.start().catch(e => { if (session === active) stop(e.message,true); });
      }
    }
    port.onDisconnect.addListener(fallback);
    port.onMessage.addListener(data => {
      if (session !== active || active.port !== port) return;
      if (data.fallback) { fallback(); return; }
      if (data.ready) {
        using = overlay = true; state = "Timed subtitles"; renderCaption(); resolve(true);
      } else {
        latest = data; active.refreshCue();
      }
    });
    port.postMessage({target:active.target,supported:Array.from(el("language").options,o=>o.value)});
  });
}

async function testSample() {
  if (!ready || session || sampleRequest) return;
  const request = sampleRequest = new AbortController();
  const target = el("language").value;
  const timer = setTimeout(() => request.abort(), 600000);
  controls();
  state = "Testing English speech";
  caption = detected = "";
  renderCaption();
  message("Processing the included English clip on this computer…");
  try {
    const wav = await fetch(chrome.runtime.getURL("sample.wav")).then((r) => r.arrayBuffer());
    // The bundled sample has a canonical 44-byte WAV header and mono 16 kHz PCM16.
    await prepare(target,request.signal);
    const response = await sendPhrase(wav.slice(44), target, request.signal);
    const result = await response.json();
    if (sampleRequest !== request) return;
    if (!response.ok || !result.text) throw Error(result.error || "The model returned an empty caption.");
    state = "Sample result";
    caption = result.text;
    detected = result.source;
    message("The speaker says “Tomorrow morning we are taking the train to Krakow.”");
  } catch (error) {
    if (sampleRequest !== request) return;
    state = "Subtitles";
    message("Sample check failed. " + error.message, true);
  } finally {
    clearTimeout(timer);
    if (sampleRequest === request) {
      sampleRequest = null;
      controls();
      renderCaption();
    }
  }
}

async function floatCaptions() {
  if (pip && !pip.closed) { pip.close(); return; }
  try {
    pip = await documentPictureInPicture.requestWindow({ width: 540, height: 164 });
    const doc = pip.document;
    doc.title = "Caption Relay";
    doc.documentElement.lang = "en";
    doc.body.style.cssText = "margin:0;box-sizing:border-box;min-height:100vh;display:flex;flex-direction:column;justify-content:center;gap:6px;padding:12px 20px;background:#102c30;color:#f8fbf2;font:600 clamp(16px,5vw,27px)/1.28 system-ui,sans-serif;overflow-wrap:anywhere";
    pipState = doc.createElement("small");
    pipState.style.cssText = "font:600 12px/1.3 system-ui,sans-serif;color:#a7e4c1";
    pipLine = doc.createElement("div");
    pipLine.dir = "auto";
    pipLine.setAttribute("aria-live", "polite");
    doc.body.append(pipState, pipLine);
    el("float").textContent = "Close float";
    pip.addEventListener("pagehide", () => { pip = null; el("float").textContent = "Float captions"; }, { once: true });
    renderCaption();
  } catch (error) { message("Floating captions could not open. " + error.message, true); }
}

async function init() {
  const [codes, saved, selected] = await Promise.all([
    fetch(chrome.runtime.getURL("languages.json")).then((r) => r.json()),
    chrome.storage.local.get(["target","origin","token","spoken"]), chrome.storage.session.get("candidate")
  ]);
  const top = ["en", "pl", "ml", "hi"];
  const other = codes.filter((c) => !top.includes(c)).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  for (const [label, items] of [["Quick choices", top], ["More languages", other]]) {
    const group = document.createElement("optgroup");
    group.label = label;
    items.forEach((code) => group.append(new Option(nameOf(code), code)));
    el("language").append(group);
  }
  el("language").value = codes.includes(saved.target) ? saved.target : "en";
  await chrome.storage.local.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"});
  configure(saved.origin || "",saved.token || "");
  el("address").value = server;
  el("address").oninput = () => { el("code").value = ""; };
  el("code").value = saved.token || "";
  for (const code of "en pl ml hi de fr es pt it ru tr ar ja ko zh nl uk ta te bn kn ur sv fi da el cs hu ro sk bg he id vi th fa".split(" ")) el("spoken").append(new Option(nameOf(code),code));
  el("spoken").value = saved.spoken || "";
  el("spoken").onchange = () => chrome.storage.local.set({spoken:el("spoken").value});
  candidate = selected.candidate;
  renderCaption();
  controls();

  el("toggle").onclick = () => { if (session) stop(); else void start(); };
  el("float").disabled = !("documentPictureInPicture" in window);
  el("float").onclick = floatCaptions;
  el("check").onclick = applyServer;
  el("sample").onclick = testSample;
  el("language").onchange = () => {
    const target = el("language").value;
    void chrome.storage.local.set({ target });
    sampleRequest?.abort();
    sampleRequest = null;
    if (!session) { state = "Subtitles"; detected = ""; message(""); }
    session?.setTarget(target);
    session?.refreshCue?.();
    clearTimeout(expiry);
    caption = "";
    tabMessage(session, { type: "relay.clear" });
    controls();
    renderCaption();
  };
  el("sources").onchange = (event) => {
    mode = event.target.value;
    message("");
    controls();
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "session" && changes.candidate) {
      candidate = changes.candidate.newValue;
      controls();
    }
  });
  chrome.tabs.onRemoved.addListener((id) => {
    if (candidate?.id === id) candidate = null;
    if (session?.mode === "tab" && session.tab.id === id) stop("The media tab was closed.");
    controls();
  });
  chrome.tabs.onUpdated.addListener((id, change) => {
    if (session?.mode === "tab" && session.tab.id === id && change.status === "loading") {
      stop("The media tab navigated. Click the extension on that page to start again.");
    }
  });
  window.addEventListener("pagehide", () => { if (session) stop(); });
  void checkEngine();
  window.addEventListener("modelprogress", e => { if (session || sampleRequest) message(e.detail); });
  chrome.runtime.onMessage.addListener((data,sender) => {
    if (data.type === "relay.seek" && session?.mode === "tab" && session.tab.id === sender.tab?.id) {
      if (session.port) return;
      session.setTarget(session.target);
      clearTimeout(expiry); caption = ""; renderCaption();
      tabMessage(session,{type:"relay.clear"});
    }
  });
}

init().catch((error) => { message("The caption desk could not start. " + error.message, true); });
