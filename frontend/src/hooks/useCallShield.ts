"use client";

/**
 * One hook that owns a call: the socket, the microphone or recording, the
 * staller playback, and the state the UI renders.
 *
 * The feedback loop is handled here rather than left to the user. When the
 * staller is speaking out of laptop speakers, the microphone hears it and the
 * model interrupts itself, which looks like a bug in a demo video. While
 * playback is active the capture side is muted, and a headphone note is still
 * worth showing for live-mic mode.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CaptureEngine, type CaptureSource } from "@/lib/captureEngine";
import { PlaybackQueue } from "@/lib/playbackQueue";
import {
  type ClientFrame,
  type InteractionStatus,
  type Mode,
  type ThreatAlert,
  type TranscriptLine,
  parseServerFrame,
} from "@/lib/protocol";

const DEFAULT_BACKEND =
  process.env.NEXT_PUBLIC_BACKEND_WS_URL ?? "ws://127.0.0.1:8000";

export type CallStatus = "idle" | "connecting" | "live" | "ended" | "error";

export interface CallShieldState {
  status: CallStatus;
  mode: Mode;
  interactionStatus: InteractionStatus;
  alerts: ThreatAlert[];
  transcript: TranscriptLine[];
  riskScore: number;
  stallerSpeaking: boolean;
  fakeMode: boolean;
  error: string | null;
}

const INITIAL_STATE: CallShieldState = {
  status: "idle",
  mode: "MONITOR",
  interactionStatus: "IDLE",
  alerts: [],
  transcript: [],
  riskScore: 0,
  stallerSpeaking: false,
  fakeMode: false,
  error: null,
};

export function useCallShield(backendUrl: string = DEFAULT_BACKEND) {
  const [state, setState] = useState<CallShieldState>(INITIAL_STATE);

  const socketRef = useRef<WebSocket | null>(null);
  const captureRef = useRef<CaptureEngine | null>(null);
  const playbackRef = useRef<PlaybackQueue | null>(null);

  const update = useCallback((patch: Partial<CallShieldState>) => {
    setState((current) => ({ ...current, ...patch }));
  }, []);

  const send = useCallback((frame: ClientFrame) => {
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(frame));
    }
  }, []);

  const handleServerFrame = useCallback(
    (raw: string) => {
      const frame = parseServerFrame(raw);
      if (!frame) {
        return;
      }

      if (frame.type === "threat_alert") {
        setState((current) => ({
          ...current,
          alerts: [frame.payload, ...current.alerts],
          // The meter only ever climbs during a call. A scam does not become
          // less dangerous because the next sentence was innocuous.
          riskScore: Math.max(current.riskScore, frame.payload.risk_score),
        }));
        return;
      }

      if (frame.type === "transcript") {
        setState((current) => ({
          ...current,
          transcript: [
            ...current.transcript,
            {
              speaker: frame.speaker,
              text: frame.text,
              is_final: frame.is_final ?? true,
            },
          ],
        }));
        return;
      }

      if (frame.type === "status") {
        setState((current) => ({
          ...current,
          interactionStatus: frame.interaction_status,
          mode: frame.mode ?? current.mode,
          fakeMode: frame.fake_mode ?? current.fakeMode,
        }));
        return;
      }

      update({ error: frame.message, status: "error" });
    },
    [update],
  );

  const teardown = useCallback(async () => {
    socketRef.current?.close();
    socketRef.current = null;
    await captureRef.current?.stop();
    captureRef.current = null;
    await playbackRef.current?.close();
    playbackRef.current = null;
  }, []);

  /**
   * Begin a call. Must be called from a click handler: both AudioContexts are
   * created here, and browsers block that outside a user gesture.
   */
  const startCall = useCallback(
    async (source: CaptureSource, scenarioId = "bank_otp") => {
      await teardown();
      setState({ ...INITIAL_STATE, status: "connecting" });

      const playback = new PlaybackQueue({
        onSpeakingChange: (speaking) => {
          // Mute capture while the staller talks, or the mic picks it up and
          // the model talks over itself.
          captureRef.current?.setMuted(speaking);
          update({ stallerSpeaking: speaking });
        },
      });
      await playback.start();
      playbackRef.current = playback;

      const capture = new CaptureEngine({
        onChunk: (pcm) => {
          const socket = socketRef.current;
          if (socket?.readyState === WebSocket.OPEN) {
            socket.send(pcm);
          }
        },
        onSourceEnded: () => update({ status: "ended" }),
      });
      captureRef.current = capture;

      const socket = new WebSocket(
        `${backendUrl}/ws/call?scenario=${encodeURIComponent(scenarioId)}`,
      );
      socket.binaryType = "arraybuffer";
      socketRef.current = socket;

      socket.onopen = () => {
        update({ status: "live" });
        capture.start(source).catch((err: unknown) => {
          update({
            status: "error",
            error: err instanceof Error ? err.message : "could not start audio",
          });
        });
      };

      socket.onmessage = (event: MessageEvent) => {
        if (typeof event.data === "string") {
          handleServerFrame(event.data);
        } else {
          playbackRef.current?.enqueue(event.data as ArrayBuffer);
        }
      };

      socket.onerror = () => {
        update({ status: "error", error: "Lost connection to the backend." });
      };

      socket.onclose = () => {
        setState((current) =>
          current.status === "error" ? current : { ...current, status: "ended" },
        );
      };
    },
    [backendUrl, handleServerFrame, teardown, update],
  );

  /** Hand the call to the model. Unmutes playback and pivots the session. */
  const handOffToStaller = useCallback(() => {
    playbackRef.current?.setMuted(false);
    send({ type: "set_mode", mode: "STALLER" });
    update({ mode: "STALLER" });
  }, [send, update]);

  const endCall = useCallback(async () => {
    await teardown();
    update({ status: "ended", stallerSpeaking: false });
  }, [teardown, update]);

  useEffect(() => {
    return () => {
      void teardown();
    };
  }, [teardown]);

  const highestAlert = useMemo(
    () =>
      state.alerts.reduce<ThreatAlert | null>(
        (worst, alert) =>
          worst === null || alert.risk_score > worst.risk_score ? alert : worst,
        null,
      ),
    [state.alerts],
  );

  return { ...state, highestAlert, startCall, handOffToStaller, endCall };
}
