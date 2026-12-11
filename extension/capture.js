import {prepare, sendPhrase} from "./processing.js";
async function sourceStream(session) {
  if (session.mode === "system") {
    // Invoke directly in the Start button's user gesture. Chrome requires a
    // video track for the picker; only the audio track enters the graph.
    return navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: "monitor", frameRate: { ideal: 1, max: 1 } },
      audio: { suppressLocalAudioPlayback: false, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      systemAudio: "include",
      selfBrowserSurface: "exclude",
      surfaceSwitching: "exclude"
    });
  }
  const id = await chrome.tabCapture.getMediaStreamId({ targetTabId: session.tab.id });
  if (session.closed) throw new DOMException("Capture cancelled.", "AbortError");
  return navigator.mediaDevices.getUserMedia({
    video: false,
    audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: id } }
  });
}

export class Capture {
  constructor(mode, tab, target, events) {
    this.mode = mode;
    this.tab = tab;
    this.target = target;
    this.events = events;
    this.version = 0;
    this.loading = new AbortController();
    this.pending = [];
    this.busy = false;
    this.closed = false;
  }

  async start() {
    const stream = await sourceStream(this);
    if (this.closed) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    this.stream = stream;
    const audio = stream.getAudioTracks();
    if (!audio.length) {
      throw new Error("No audio was shared. Choose Entire screen and turn on Share system audio in Chrome.");
    }
    stream.getTracks().forEach((track) => track.addEventListener("ended", () => {
      if (!this.closed) this.events.ended("Audio sharing ended.");
    }, { once: true }));
    stream.getVideoTracks().forEach((track) => { track.enabled = false; });

    const ctx = this.context = new AudioContext({ latencyHint: "interactive" });
    const source = ctx.createMediaStreamSource(new MediaStream(audio));
    if (this.mode === "tab") source.connect(ctx.destination);
    await prepare(this.target,this.loading.signal);
    if (this.closed) return;
    await ctx.audioWorklet.addModule(chrome.runtime.getURL("pcm-worklet.js"));
    if (this.closed) return;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = Math.min(7200, ctx.sampleRate * 0.45);
    filter.Q.value = Math.SQRT1_2;
    const node = this.processor = new AudioWorkletNode(ctx, "caption-phrases", {
      channelCount: 1, channelCountMode: "explicit", outputChannelCount: [1]
    });
    this.nodes = [source, filter, node];
    node.port.postMessage(this.version);
    node.port.onmessage = (event) => this.enqueue(event.data);
    node.onprocessorerror = () => this.events.ended("Audio processing stopped. Start captions again.");
    source.connect(filter).connect(node).connect(ctx.destination);
    await ctx.resume();
  }

  setTarget(target) {
    this.version++;
    this.target = target;
    this.pending.length = 0;
    this.processor?.port.postMessage(this.version);
  }

  enqueue({pcm, end, epoch}) {
    if (epoch !== this.version || this.closed) return;
    if (this.pending.length === 1) {
      this.pending.shift();
      this.events.lag();
    }
    this.pending.push({ end, pcm, target: this.target, version: this.version });
    if (!this.busy) void this.processQueue();
  }

  async processQueue() {
    this.busy = true;
    try {
      while (this.pending.length && !this.closed) {
        const job = this.pending.shift();
        const request = this.request = new AbortController();
        const timer = setTimeout(() => request.abort(), 45000);
        try {
          const response = await sendPhrase(job.pcm, job.target, request.signal, this.spoken);
          if (response.status === 429) { this.events.lag(); continue; }
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || "The local engine could not process this phrase.");
          const delay = this.context.currentTime - job.end;
          if (delay > 6) this.events.lag();
          else if (!this.closed && job.version === this.version && result.text) this.events.caption({...result, delay});
        } finally {
          clearTimeout(timer);
          this.request = null;
        }
      }
    } catch (error) {
      if (!this.closed) this.events.ended(
        error.name === "AbortError" ? "The engine timed out. Check its window and start captions again." :
        error instanceof TypeError ? "Caption processing failed. Check your connection and start again." : error.message
      );
    } finally {
      this.busy = false;
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.loading.abort();
    this.pending.length = 0;
    this.request?.abort();
    if (this.processor) {
      this.processor.port.onmessage = null;
      this.processor.port.close();
    }
    this.nodes?.forEach((node) => node.disconnect());
    this.stream?.getTracks().forEach((track) => track.stop());
    if (this.context && this.context.state !== "closed") void this.context.close().catch(() => {});
  }
}
