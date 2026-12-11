// The capture branch produces no audible output. The original stereo signal
// follows a separate path to the speakers in tab mode.
const FRAME = 320; // 20 ms of 16 kHz audio
const PRE_ROLL = 12;

class PhraseProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.reset();
    this.epoch = 0;
    this.port.onmessage = ({ data }) => { this.epoch = data; this.reset(); };
  }

  reset() {
    this.remaining = this.ratio;
    this.sum = 0;
    this.frame = new Int16Array(FRAME);
    this.offset = 0;
    this.energy = 0;
    this.before = [];
    this.phrase = [];
    this.voiced = 0;
    this.quiet = 0;
  }

  process(inputs, outputs) {
    const channel = inputs[0][0];
    if (!channel && !this.phrase.length && !this.energy) return true;
    // A paused player can provide an empty input bus instead of zero samples.
    // Advance the pending phrase through its normal end-of-speech interval.
    const count = channel?.length || outputs?.[0]?.[0]?.length || 128;
    for (let index = 0; index < count; index++) {
      const sample = channel ? channel[index] : 0;
      let weight = 1;
      while (weight > 1e-8) {
        const used = Math.min(weight, this.remaining);
        this.sum += used * sample;
        this.remaining -= used;
        weight -= used;
        if (this.remaining < 1e-8) {
          const value = Math.max(-1, Math.min(1, this.sum / this.ratio));
          this.frame[this.offset++] = Math.round(value * 32767);
          this.energy += value * value;
          this.sum = 0;
          this.remaining = this.ratio;
          if (this.offset === FRAME) this.acceptFrame((currentFrame + index + 1) / sampleRate);
        }
      }
    }
    return true;
  }

  acceptFrame(time) {
    const frame = this.frame;
    const loud = this.energy / FRAME >= 0.000009;
    this.frame = new Int16Array(FRAME);
    this.offset = 0;
    this.energy = 0;

    if (!this.phrase.length && !loud) {
      this.before.push(frame);
      if (this.before.length > PRE_ROLL) this.before.shift();
      return;
    }
    if (!this.phrase.length) this.phrase = this.before.splice(0);
    this.phrase.push(frame);
    this.voiced += Number(loud);
    this.quiet = loud ? 0 : this.quiet + 1;

    // Close on pauses. Use a short breath near the limit in continuous speech.
    const frames = this.phrase.length;
    if (this.quiet >= 13 || (frames >= 70 && this.quiet >= 5) || frames >= 140) {
      if (this.voiced >= 7) {
        const pcm = new Int16Array(frames * FRAME);
        this.phrase.forEach((part, index) => pcm.set(part, index * FRAME));
        this.port.postMessage({ pcm: pcm.buffer, end: time - this.quiet * 0.02, epoch: this.epoch }, [pcm.buffer]);
      }
      this.phrase = [];
      this.quiet = 0;
      this.voiced = 0;
    }
  }
}

registerProcessor("caption-phrases", PhraseProcessor);
