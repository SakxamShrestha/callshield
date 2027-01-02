/**
 * Capture side: gets caller audio into the worklet and out as 16 kHz PCM.
 *
 * The source is either the live microphone or one of the preloaded scam
 * recordings. Both end up in the same place, which is the point - the judge
 * clicking "Simulate Bank Fraud Call" exercises exactly the same path a real
 * call would.
 *
 * Everything here must be kicked off from a click. Browsers refuse to start an
 * AudioContext otherwise, and the failure is silent.
 */

const TARGET_SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = TARGET_SAMPLE_RATE / 10; // 100 ms, 3200 bytes
const WORKLET_URL = "/pcm-processor.js";

export type CaptureSource =
  | { kind: "microphone" }
  | { kind: "scenario"; url: string }
  | { kind: "recording"; file: File };

export interface CaptureEngineOptions {
  /** Receives each 16 kHz PCM chunk, ready to put on the wire. */
  onChunk: (pcm: ArrayBuffer) => void;
  /** Fires when a scenario recording reaches its end. */
  onSourceEnded?: () => void;
  /** Reports the context rate once the worklet is live, for diagnostics. */
  onReady?: (info: { contextSampleRate: number; resampling: boolean }) => void;
}

export class CaptureEngine {
  private context: AudioContext | null = null;
  private worklet: AudioWorkletNode | null = null;
  private source: AudioNode | null = null;
  private stream: MediaStream | null = null;
  private readonly options: CaptureEngineOptions;

  constructor(options: CaptureEngineOptions) {
    this.options = options;
  }

  /** True once audio is flowing into the worklet. */
  get isRunning(): boolean {
    return this.context !== null;
  }

  /**
   * Start capturing from the given source.
   *
   * @throws If microphone permission is denied, or the recording cannot be
   *   fetched or decoded. Callers should surface the message to the user;
   *   these are the two failures people actually hit.
   */
  async start(source: CaptureSource): Promise<void> {
    await this.stop();

    // Asking for 16 kHz directly lets the browser do the resampling with a
    // better filter than the worklet's. It is a request, not a guarantee, so
    // the worklet still handles whatever rate it actually gets.
    const context = new AudioContext({ sampleRate: TARGET_SAMPLE_RATE });
    if (context.state === "suspended") {
      await context.resume();
    }
    this.context = context;

    await context.audioWorklet.addModule(WORKLET_URL);

    const worklet = new AudioWorkletNode(context, "pcm-processor", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      processorOptions: { chunkSamples: CHUNK_SAMPLES },
    });
    worklet.port.onmessage = (event: MessageEvent) => this.handleWorkletMessage(event);
    this.worklet = worklet;

    // A worklet only runs while something pulls on its output, so it is
    // connected to the destination through a silent gain node. Without this it
    // simply never calls process() in some browsers.
    const sink = context.createGain();
    sink.gain.value = 0;
    worklet.connect(sink);
    sink.connect(context.destination);

    this.source = await this.startSource(context, source);

    this.source.connect(worklet);
  }

  /** Stop the mic from reaching the model while the staller is talking. */
  setMuted(muted: boolean): void {
    this.worklet?.port.postMessage({ type: "mute", value: muted });
  }

  async stop(): Promise<void> {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;

    try {
      this.source?.disconnect();
      this.worklet?.disconnect();
    } catch {
      // Already torn down; nothing to do.
    }
    this.source = null;
    this.worklet = null;

    const context = this.context;
    this.context = null;
    if (context && context.state !== "closed") {
      await context.close();
    }
  }

  private async startSource(context: AudioContext, source: CaptureSource): Promise<AudioNode> {
    if (source.kind === "microphone") {
      return this.startMicrophone(context);
    }
    if (source.kind === "recording") {
      return this.startBuffer(context, await source.file.arrayBuffer(), source.file.name);
    }
    const response = await fetch(source.url);
    if (!response.ok) {
      throw new Error(`could not load ${source.url} (${response.status})`);
    }
    return this.startBuffer(context, await response.arrayBuffer(), source.url);
  }

  private async startMicrophone(context: AudioContext): Promise<AudioNode> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.stream = stream;
    return context.createMediaStreamSource(stream);
  }

  /**
   * Play an already-fetched recording and stream it to the model at once.
   *
   * This is the path a shared voicemail takes. decodeAudioData handles whatever
   * container the phone exported - m4a, mp3, amr, wav - and resamples it into
   * the context, so the worklet downstream sees the same 16 kHz it always does.
   */
  private async startBuffer(
    context: AudioContext,
    encoded: ArrayBuffer,
    label: string,
  ): Promise<AudioNode> {
    let buffer: AudioBuffer;
    try {
      buffer = await context.decodeAudioData(encoded);
    } catch {
      // Browsers throw a bare DOMException here, which tells the user nothing.
      throw new Error(
        `Could not read ${label}. Try an m4a, mp3, wav or amr file — ` +
          "that is what phones export voicemail as.",
      );
    }

    const node = context.createBufferSource();
    node.buffer = buffer;
    node.onended = () => this.options.onSourceEnded?.();

    // The judge hears the scammer through the speakers while the identical
    // stream goes to the model. Same audio, both places.
    node.connect(context.destination);
    node.start();
    return node;
  }

  private handleWorkletMessage(event: MessageEvent): void {
    const data = event.data as { type?: string; pcm?: ArrayBuffer } & Record<string, unknown>;
    if (data.type === "audio" && data.pcm) {
      this.options.onChunk(data.pcm);
      return;
    }
    if (data.type === "ready") {
      this.options.onReady?.({
        contextSampleRate: Number(data.contextSampleRate),
        resampling: Boolean(data.resampling),
      });
    }
  }
}
