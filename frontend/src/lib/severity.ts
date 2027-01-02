/** Shared severity styling, so every surface escalates in the same language. */

import type { Severity, VerificationStatus } from "@/lib/protocol";

export interface SeverityStyle {
  /** Tailwind text colour for the label. */
  text: string;
  /** Border colour for cards and banners. */
  border: string;
  /** Background wash, kept dark enough to read white text on. */
  background: string;
  /** Stroke colour for the gauge arc. */
  stroke: string;
  /** Short word for the meter caption. */
  caption: string;
}

const STYLES: Record<Severity, SeverityStyle> = {
  LOW: {
    text: "text-zinc-300",
    border: "border-zinc-700",
    background: "bg-zinc-900",
    stroke: "#a1a1aa",
    caption: "Watching",
  },
  MEDIUM: {
    text: "text-amber-300",
    border: "border-amber-800/60",
    background: "bg-amber-950/30",
    stroke: "#fbbf24",
    caption: "Suspicious",
  },
  HIGH: {
    text: "text-orange-300",
    border: "border-orange-800/60",
    background: "bg-orange-950/30",
    stroke: "#fb923c",
    caption: "Likely scam",
  },
  CRITICAL: {
    text: "text-red-300",
    border: "border-red-800/70",
    background: "bg-red-950/40",
    stroke: "#f87171",
    caption: "Scam in progress",
  },
};

export function severityStyle(severity: Severity): SeverityStyle {
  return STYLES[severity];
}

/** Derive a severity from a score, for surfaces that only have the number. */
export function severityForScore(score: number): Severity {
  if (score >= 90) return "CRITICAL";
  if (score >= 70) return "HIGH";
  if (score >= 40) return "MEDIUM";
  return "LOW";
}

const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  CONTRADICTED: "Contradicted by official guidance",
  SCAM_PATTERN: "Matches a known scam script",
  UNVERIFIED: "Could not be verified",
};

export function verificationLabel(status: VerificationStatus): string {
  return VERIFICATION_LABELS[status];
}
