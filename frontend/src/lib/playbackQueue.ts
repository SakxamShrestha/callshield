/**
 * Plays a stream of 24 kHz PCM chunks without gaps or overlap.
 *
 * Naively calling `start()` on each chunk as it arrives produces audible
 * stutter, because network jitter means chunks do not arrive on the beat. The
 * fix is to keep a scheduling cursor slightly ahead of the audio clock and
 * place each buffer exactly where the previous one ended, so the hardware
 * always has a little runway.
 *
 * If the cursor falls behind (an underrun, which means the network stalled),
 * it is pushed forward to a fresh lead rather than trying to catch up - a
 * burst of compressed audio sounds worse than a short silence.
 */

const OUTPUT_SAMPLE_RATE = 24000;
const INT16_SCALE = 32768;

/** How far ahead of the audio clock to schedule. Tradeoff: latency vs safety. */
const SCHEDULE_LEAD_SECONDS = 0.12;

/** Below this much buffered audio, the stream counts as starved. */
const UNDERRUN_THRESHOLD_SECONDS = 0.02;

export interface PlaybackQueueOptions {
  /** Called when playback starts and stops, for mic muting and UI state. */
  onSpeakingChange?: (speaking: boolean) => void;
}

export class PlaybackQueue {
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private cursor = 0;
  private active = 0;
  private speaking = false;
  private muted = true;
  private readonly onSpeakingChange?: (speaking: boolean) => void;

  constructor(options: PlaybackQueueOptions = {}) {
    this.onSpeakingChange = options.onSpeakingChange;
  }

  /**
   * Create the audio context. Must be called from a user gesture handler, or
   * the browser will refuse to start it.
   */
  async start(): Promise<void> {
    if (this.context) {
      return;
    }
    const context = new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE });
    const gain = context.createGain();
    // Start silent: monitor mode must not be audible even if audio arrives.
    gain.gain.value = 0;
    gain.connect(context.destination);

    if (context.state === "suspended") {
      await context.resume();
    }

    this.context = context;
    this.gain = gain;
    this.cursor = context.currentTime;
  }

  /** Unmute or mute output without tearing down the context. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.gain || !this.context) {
      return;
    }
    // Ramp rather than jump, so toggling does not click.
    const now = this.context.currentTime;
    this.gain.gain.cancelScheduledValues(now);
    this.gain.gain.setValueAtTime(this.gain.gain.value, now);
    this.gain.gain.linearRampToValueAtTime(muted ? 0 : 1, now + 0.02);
  }

  /** True while scheduled audio is still playing out. */
  get isSpeaking(): boolean {
    return this.speaking;
  }

  /** Seconds of audio scheduled but not yet played. */
  get bufferedSeconds(): number {
    if (!this.context) {
      return 0;
    }
    return Math.max(0, this.cursor - this.context.currentTime);
  }

  /**
   * Queue one chunk of 24 kHz 16-bit mono little-endian PCM.
   *
   * Silently ignored before `start()`, because frames can arrive between the
   * socket opening and the user gesture that creates the context.
   */
  enqueue(pcm: ArrayBuffer): void {
    const context = this.context;
    const gain = this.gain;
    if (!context || !gain || pcm.byteLength === 0) {
      return;
    }

    const samples = toFloat32(pcm);
    if (samples.length === 0) {
      return;
    }

    const buffer = context.createBuffer(1, samples.length, OUTPUT_SAMPLE_RATE);
    buffer.copyToChannel(samples, 0);

    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);

    if (this.bufferedSeconds < UNDERRUN_THRESHOLD_SECONDS) {
      // Starved. Reset the cursor instead of scheduling in the past, which
      // would make the chunk play immediately and overlap the next one.
      this.cursor = context.currentTime + SCHEDULE_LEAD_SECONDS;
    }

    source.start(this.cursor);
    this.cursor += buffer.duration;

    this.active += 1;
    this.setSpeaking(true);
    source.onended = () => {
      this.active = Math.max(0, this.active - 1);
      if (this.active === 0) {
        this.setSpeaking(false);
      }
    };
  }

  /** Drop anything queued. Used when the call ends or the mode flips back. */
  reset(): void {
    if (this.context) {
      this.cursor = this.context.currentTime;
    }
    this.active = 0;
    this.setSpeaking(false);
  }

  async close(): Promise<void> {
    this.reset();
    const context = this.context;
    this.context = null;
    this.gain = null;
    if (context) {
      await context.close();
    }
  }

  private setSpeaking(speaking: boolean): void {
    if (speaking === this.speaking) {
      return;
    }
    this.speaking = speaking;
    this.onSpeakingChange?.(speaking);
  }
}

/**
 * Convert interleaved 16-bit LE PCM into the Float32 the Web Audio API wants.
 *
 * The return type is pinned to Float32Array<ArrayBuffer> rather than the
 * default ArrayBufferLike, because copyToChannel will not accept a view that
 * might be backed by a SharedArrayBuffer.
 */
export function toFloat32(pcm: ArrayBuffer): Float32Array<ArrayBuffer> {
  const usableBytes = pcm.byteLength - (pcm.byteLength % 2);
  const view = new DataView(pcm, 0, usableBytes);
  const out = new Float32Array(usableBytes / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = view.getInt16(i * 2, true) / INT16_SCALE;
  }
  return out;
}
