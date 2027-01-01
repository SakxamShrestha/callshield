/** Frame shapes on /ws/call. Mirrors SPEC.md section 3A. */

export type Mode = "MONITOR" | "STALLER";
export type Speaker = "CALLER" | "STALLER";
export type InteractionStatus = "IN_PROGRESS" | "IDLE";
export type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type VerificationStatus = "UNVERIFIED" | "CONTRADICTED" | "SCAM_PATTERN";

export interface ThreatAlert {
  risk_score: number;
  severity: Severity;
  tactic: string;
  caller_claim: string;
  verification_status: VerificationStatus;
  debunk_summary: string;
  source_url: string;
  do_not_say: string;
}

export interface TranscriptLine {
  speaker: Speaker;
  text: string;
  is_final: boolean;
}

export type ServerFrame =
  | { type: "threat_alert"; payload: ThreatAlert }
  | { type: "transcript"; speaker: Speaker; text: string; is_final?: boolean }
  | {
      type: "status";
      interaction_status: InteractionStatus;
      mode?: Mode;
      turn_complete?: boolean;
      fake_mode?: boolean;
    }
  | { type: "error"; message: string };

export type ClientFrame =
  | { type: "set_mode"; mode: Mode }
  | { type: "load_scenario"; scenario_id: string };

const SEVERITIES: Severity[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

/**
 * Parse a text frame from the backend.
 *
 * Returns null rather than throwing on anything unrecognized. A malformed
 * frame should not take down a live call, and the UI has nothing useful to do
 * with one beyond ignoring it.
 */
export function parseServerFrame(raw: string): ServerFrame | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof value !== "object" || value === null) {
    return null;
  }

  const frame = value as Record<string, unknown>;
  switch (frame.type) {
    case "threat_alert":
      return isThreatAlert(frame.payload)
        ? { type: "threat_alert", payload: frame.payload }
        : null;
    case "transcript":
      return typeof frame.text === "string" && isSpeaker(frame.speaker)
        ? {
            type: "transcript",
            speaker: frame.speaker,
            text: frame.text,
            is_final: frame.is_final !== false,
          }
        : null;
    case "status":
      return {
        type: "status",
        interaction_status:
          frame.interaction_status === "IDLE" ? "IDLE" : "IN_PROGRESS",
        mode: frame.mode === "STALLER" ? "STALLER" : "MONITOR",
        turn_complete: Boolean(frame.turn_complete),
        fake_mode: Boolean(frame.fake_mode),
      };
    case "error":
      return typeof frame.message === "string"
        ? { type: "error", message: frame.message }
        : null;
    default:
      return null;
  }
}

function isSpeaker(value: unknown): value is Speaker {
  return value === "CALLER" || value === "STALLER";
}

function isThreatAlert(value: unknown): value is ThreatAlert {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const alert = value as Record<string, unknown>;
  return (
    typeof alert.risk_score === "number" &&
    SEVERITIES.includes(alert.severity as Severity) &&
    typeof alert.tactic === "string" &&
    typeof alert.caller_claim === "string" &&
    typeof alert.debunk_summary === "string" &&
    typeof alert.do_not_say === "string"
  );
}
