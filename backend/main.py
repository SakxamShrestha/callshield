"""CallShield backend: health, scenario listing, and the call socket."""

from __future__ import annotations

import logging

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from bridge import CallSession, run_call
from config import (
    INPUT_SAMPLE_RATE_HZ,
    LIVE_MODEL,
    OUTPUT_SAMPLE_RATE_HZ,
    ConfigError,
    load_settings,
)
from fake_live import DEFAULT_SCENARIO, available_scenarios
from prompts import MONITOR_SYSTEM_PROMPT
from session_factory import fake_mode_enabled, open_session

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("callshield")

app = FastAPI(title="CallShield", version="0.1.0")

try:
    SETTINGS = load_settings()
except ConfigError as exc:
    # In fake mode the key is genuinely not needed, so this is survivable.
    # In real mode the first call would fail anyway, and failing here is clearer.
    if not fake_mode_enabled():
        raise
    logger.warning("starting without a Gemini key because fake mode is on: %s", exc)
    SETTINGS = None

ALLOWED_ORIGINS = SETTINGS.allowed_origins if SETTINGS else ("http://localhost:3000",)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(ALLOWED_ORIGINS),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

if fake_mode_enabled():
    logger.warning("=" * 68)
    logger.warning("CALLSHIELD IS IN FAKE MODE. No Gemini inference is happening.")
    logger.warning("Scripted fixtures are being replayed. Unset CALLSHIELD_FAKE_GEMINI")
    logger.warning("before recording the demo or deploying - the hackathon requires")
    logger.warning("a real runtime Gemini call and disqualifies submissions without one.")
    logger.warning("=" * 68)


@app.get("/health")
async def health() -> dict[str, object]:
    """Liveness plus the facts worth knowing at a glance.

    ``fake_mode`` is reported deliberately. If this is ever true on a deployed
    URL, the submission is invalid, and that should be obvious from a curl.
    """
    return {
        "status": "ok",
        "model": LIVE_MODEL,
        "fake_mode": fake_mode_enabled(),
        "api_version": SETTINGS.gemini_api_version if SETTINGS else None,
        "input_sample_rate_hz": INPUT_SAMPLE_RATE_HZ,
        "output_sample_rate_hz": OUTPUT_SAMPLE_RATE_HZ,
    }


@app.get("/scenarios")
async def scenarios() -> dict[str, object]:
    """Scenario ids the simulator can play."""
    return {"scenarios": available_scenarios(), "default": DEFAULT_SCENARIO}


@app.websocket("/ws/call")
async def call_socket(websocket: WebSocket, scenario: str = DEFAULT_SCENARIO) -> None:
    """One call: caller audio up, alerts and staller audio down."""
    await websocket.accept()
    state = CallSession(scenario_id=scenario)

    try:
        async with open_session(SETTINGS, scenario, MONITOR_SYSTEM_PROMPT) as session:
            await websocket.send_json(
                {
                    "type": "status",
                    "interaction_status": "IDLE",
                    "mode": state.mode,
                    "fake_mode": fake_mode_enabled(),
                }
            )
            await run_call(websocket, session, state)
    except WebSocketDisconnect:
        logger.info("call ended: client disconnected")
    except Exception as exc:  # noqa: BLE001 - the user needs to see something useful
        logger.exception("call failed")
        await _report_failure(websocket, exc)


async def _report_failure(websocket: WebSocket, exc: Exception) -> None:
    """Tell the browser why the call died, then close cleanly.

    Quota exhaustion is the expected failure here, and it needs to read as a
    capacity problem rather than a crash.
    """
    text = str(exc)
    if "quota" in text.lower() or "1011" in text:
        message = "The demo is at capacity right now. Please try again in a moment."
    else:
        message = "The call could not be completed. Please reconnect."

    try:
        await websocket.send_json({"type": "error", "message": message})
        await websocket.close()
    except RuntimeError:
        pass
