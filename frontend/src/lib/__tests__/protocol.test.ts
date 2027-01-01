import { describe, expect, it } from "vitest";

import { parseServerFrame } from "../protocol";

const VALID_ALERT = {
  risk_score: 97,
  severity: "CRITICAL",
  tactic: "OTP Harvesting",
  caller_claim: "Read me the code.",
  verification_status: "CONTRADICTED",
  debunk_summary: "Banks never ask for one-time passcodes.",
  source_url: "https://example.com",
  do_not_say: "Do not read the code.",
};

describe("parseServerFrame", () => {
  it("parses a threat alert", () => {
    // Arrange
    const raw = JSON.stringify({ type: "threat_alert", payload: VALID_ALERT });

    // Act
    const frame = parseServerFrame(raw);

    // Assert
    expect(frame?.type).toBe("threat_alert");
  });

  it("rejects an alert missing a required field", () => {
    // A half-built card is worse than no card.
    // Arrange
    const { do_not_say: _omitted, ...incomplete } = VALID_ALERT;
    const raw = JSON.stringify({ type: "threat_alert", payload: incomplete });

    // Act
    const frame = parseServerFrame(raw);

    // Assert
    expect(frame).toBeNull();
  });

  it("rejects an unknown severity", () => {
    // Arrange
    const raw = JSON.stringify({
      type: "threat_alert",
      payload: { ...VALID_ALERT, severity: "APOCALYPTIC" },
    });

    // Act / Assert
    expect(parseServerFrame(raw)).toBeNull();
  });

  it("defaults transcript lines to final", () => {
    // Arrange
    const raw = JSON.stringify({ type: "transcript", speaker: "CALLER", text: "hi" });

    // Act
    const frame = parseServerFrame(raw);

    // Assert
    expect(frame).toEqual({
      type: "transcript",
      speaker: "CALLER",
      text: "hi",
      is_final: true,
    });
  });

  it("rejects a transcript from an unknown speaker", () => {
    // Arrange
    const raw = JSON.stringify({ type: "transcript", speaker: "NARRATOR", text: "hi" });

    // Act / Assert
    expect(parseServerFrame(raw)).toBeNull();
  });

  it("normalizes an unrecognized interaction status to IN_PROGRESS", () => {
    // Arrange
    const raw = JSON.stringify({ type: "status", interaction_status: "THINKING" });

    // Act
    const frame = parseServerFrame(raw);

    // Assert
    expect(frame).toMatchObject({ type: "status", interaction_status: "IN_PROGRESS" });
  });

  it("returns null for malformed JSON rather than throwing", () => {
    // A bad frame must not take down a live call.
    // Act / Assert
    expect(parseServerFrame("{not json")).toBeNull();
  });

  it("returns null for an unknown frame type", () => {
    // Act / Assert
    expect(parseServerFrame(JSON.stringify({ type: "confetti" }))).toBeNull();
  });
});
