/**
 * Capture-side AudioWorklet: whatever the browser gives us, out comes 16 kHz
 * 16-bit mono little-endian PCM in ~100 ms chunks.
 *
 * Two paths through here:
 *
 *   - If the page managed to create its AudioContext at 16 kHz, the browser
 *     already resampled for us and the ratio is 1. This is the good case and
 *     the one to aim for, because the browser's resampler is better than
 *     anything reasonable to write here.
 *
 *   - Otherwise the context is running at 44.1 or 48 kHz and we resample. A
 *     one-pole low-pass runs first, because dropping samples from 48 kHz to
 *     16 kHz without filtering folds everything above 8 kHz back down into the
 *     speech band as aliasing, and scam calls are all speech.
 *
 * The filter is a single pole, not a brick wall. It is a deliberate tradeoff:
 * cheap enough to run per sample in the audio thread, and good enough that the
 * model transcribes clean speech. Forcing a 16 kHz context remains better.
 */

const TARGET_SAMPLE_RATE = 16000;
const ANTI_ALIAS_CUTOFF_HZ = 7000;
const RESAMPLE_EPSILON = 0.01;

class PCMProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();

    const opts = (options && options.processorOptions) || {};
    this.chunkSamples = opts.chunkSamples || TARGET_SAMPLE_RATE / 10; // 100 ms

    // `sampleRate` is a global inside the worklet scope: the context's rate.
    this.ratio = sampleRate / TARGET_SAMPLE_RATE;
    this.needsResample = Math.abs(this.ratio - 1) > RESAMPLE_EPSILON;

    this.pending = new Float32Array(0);
    this.readPos = 0;

    this.chunk = new Int16Array(this.chunkSamples);
    this.chunkFill = 0;

    this.lowpassState = 0;
    this.lowpassAlpha = 1 - Math.exp((-2 * Math.PI * ANTI_ALIAS_CUTOFF_HZ) / sampleRate);

    // Muted while the staller is speaking, so laptop speakers do not feed the
    // model's own voice back into it through the microphone.
    this.muted = false;

    this.port.onmessage = (event) => {
      const data = event.data || {};
      if (data.type === "mute") {
        this.muted = Boolean(data.value);
      }
    };

    this.port.postMessage({
      type: "ready",
      contextSampleRate: sampleRate,
      resampling: this.needsResample,
    });
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }

    const channel = input[0];
    if (!channel || channel.length === 0) {
      return true;
    }

    if (this.muted) {
      return true;
    }

    this.appendPending(channel);
    this.drainPending();
    return true;
  }

  appendPending(channel) {
    const merged = new Float32Array(this.pending.length + channel.length);
    merged.set(this.pending, 0);
    merged.set(channel, this.pending.length);
    this.pending = merged;
  }

  drainPending() {
    if (!this.needsResample) {
      for (let i = 0; i < this.pending.length; i += 1) {
        this.pushSample(this.pending[i]);
      }
      this.pending = new Float32Array(0);
      return;
    }

    // Filter in place, then read at a fractional step.
    for (let i = 0; i < this.pending.length; i += 1) {
      this.lowpassState += this.lowpassAlpha * (this.pending[i] - this.lowpassState);
      this.pending[i] = this.lowpassState;
    }

    while (this.readPos + 1 < this.pending.length) {
      const index = Math.floor(this.readPos);
      const frac = this.readPos - index;
      const sample = this.pending[index] * (1 - frac) + this.pending[index + 1] * frac;
      this.pushSample(sample);
      this.readPos += this.ratio;
    }

    const consumed = Math.floor(this.readPos);
    if (consumed > 0) {
      this.pending = this.pending.slice(consumed);
      this.readPos -= consumed;
    }
  }

  pushSample(value) {
    const clamped = Math.max(-1, Math.min(1, value));
    this.chunk[this.chunkFill] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    this.chunkFill += 1;

    if (this.chunkFill >= this.chunkSamples) {
      // Copy out, because the buffer is handed off and reused immediately.
      const out = this.chunk.slice(0, this.chunkFill);
      this.port.postMessage({ type: "audio", pcm: out.buffer }, [out.buffer]);
      this.chunkFill = 0;
    }
  }
}

registerProcessor("pcm-processor", PCMProcessor);
