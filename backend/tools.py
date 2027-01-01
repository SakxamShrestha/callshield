"""The emit_threat_alert function the monitor session calls to warn the user."""

from __future__ import annotations

from typing import Any

from google.genai import types

ALERT_TOOL_NAME = "emit_threat_alert"

SEVERITIES = ("LOW", "MEDIUM", "HIGH", "CRITICAL")
VERIFICATION_STATUSES = ("UNVERIFIED", "CONTRADICTED", "SCAM_PATTERN")

REQUIRED_ALERT_FIELDS = (
    "risk_score",
    "severity",
    "tactic",
    "caller_claim",
    "verification_status",
    "debunk_summary",
    "do_not_say",
)

EMIT_THREAT_ALERT_DECL = types.FunctionDeclaration(
    name=ALERT_TOOL_NAME,
    description=(
        "Emit a real-time scam warning card to the user's screen whenever the "
        "caller uses social engineering tactics, requests sensitive info (OTP, "
        "SSN, gift cards, wire), or makes a verifiable claim that contradicts "
        "official policy."
    ),
    parameters=types.Schema(
        type=types.Type.OBJECT,
        properties={
            "risk_score": types.Schema(
                type=types.Type.INTEGER,
                description="Confidence this call is a scam, from 0 to 100.",
            ),
            "severity": types.Schema(type=types.Type.STRING, enum=list(SEVERITIES)),
            "tactic": types.Schema(
                type=types.Type.STRING,
                description="Short label, e.g. 'Urgency + OTP Harvesting'.",
            ),
            "caller_claim": types.Schema(
                type=types.Type.STRING,
                description="The exact claim the caller made, in their words.",
            ),
            "verification_status": types.Schema(
                type=types.Type.STRING, enum=list(VERIFICATION_STATUSES)
            ),
            "debunk_summary": types.Schema(
                type=types.Type.STRING,
                description=(
                    "One or two plain sentences rebutting the claim, grounded in "
                    "Google Search where possible."
                ),
            ),
            "source_url": types.Schema(
                type=types.Type.STRING,
                description="Official URL backing the rebuttal, if Search found one.",
            ),
            "do_not_say": types.Schema(
                type=types.Type.STRING,
                description="The single most important thing the user must not do next.",
            ),
        },
        required=list(REQUIRED_ALERT_FIELDS),
    ),
)


class AlertValidationError(ValueError):
    """Raised when the model's tool arguments do not match the declared schema."""


def normalize_alert(args: dict[str, Any]) -> dict[str, Any]:
    """Validate and clean tool arguments before they reach the browser.

    The model is well behaved most of the time, but the UI renders these
    straight onto a warning card, so nothing unchecked goes through.

    Args:
        args: Raw ``function_call.args`` from the live session.

    Returns:
        A new dict safe to serialize to the client.

    Raises:
        AlertValidationError: if a required field is missing or out of range.
    """
    missing = [f for f in REQUIRED_ALERT_FIELDS if not args.get(f)]
    if missing:
        raise AlertValidationError(f"alert is missing required fields: {missing}")

    try:
        risk_score = int(args["risk_score"])
    except (TypeError, ValueError) as exc:
        raise AlertValidationError(f"risk_score is not an integer: {args['risk_score']!r}") from exc

    severity = str(args["severity"]).upper()
    if severity not in SEVERITIES:
        raise AlertValidationError(f"unknown severity: {severity!r}")

    status = str(args["verification_status"]).upper()
    if status not in VERIFICATION_STATUSES:
        raise AlertValidationError(f"unknown verification_status: {status!r}")

    source_url = str(args.get("source_url") or "").strip()
    if source_url and not source_url.startswith(("http://", "https://")):
        source_url = ""

    return {
        "risk_score": max(0, min(100, risk_score)),
        "severity": severity,
        "tactic": str(args["tactic"]).strip(),
        "caller_claim": str(args["caller_claim"]).strip(),
        "verification_status": status,
        "debunk_summary": str(args["debunk_summary"]).strip(),
        "source_url": source_url,
        "do_not_say": str(args["do_not_say"]).strip(),
    }
