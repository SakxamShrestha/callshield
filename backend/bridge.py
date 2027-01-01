"""Moves audio and events between one browser socket and one model session.

Two tasks run concurrently for the life of a call. One pumps caller audio up to
the model, the other pumps the model's events down to the browser. Either one
finishing ends the call.

The hard rule in here is that nothing slow or synchronous runs inside the
receive loop. A stalled iteration shows up as stuttering audio, which is
miserable to diagnose after the fact.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Protocol

from live_session import (
    AudioEvent,
    LiveSession,
    StatusEvent,
    ToolCallEvent,
    TranscriptEvent,
)
from prompts import STALLER_SYSTEM_PROMPT
from tools import ALERT_TOOL_NAME, AlertValidationError, normalize_alert

logger = logging.getLogger(__name__)

MODE_MONITOR = "MONITOR"
MODE_STALLER = "STALLER"

TOOL_ACK = {"status": "delivered"}


class ClientSocket(Protocol):
    """The slice of a WebSocket the bridge uses, so tests can substitute one."""

    async def send_json(self, data: dict[str, Any]) -> None: ...
    async def send_bytes(self, data: bytes) -> None: ...
    async def receive(self) -> dict[str, Any]: ...


class CallSession:
    """Mutable state for one call. Mode is the only thing that changes."""

    def __init__(self, scenario_id: str) -> None:
        self.scenario_id = scenario_id
        self.mode = MODE_MONITOR

    @property
    def is_stalling(self) -> bool:
        return self.mode == MODE_STALLER


async def run_call(
    client: ClientSocket,
    session: LiveSession,
    state: CallSession,
) -> None:
    """Bridge one browser socket to one model session until either side ends."""
    upstream = asyncio.create_task(_pump_client_to_model(client, session, state))
    downstream = asyncio.create_task(_pump_model_to_client(client, session, state))

    done, pending = await asyncio.wait({upstream, downstream}, return_when=asyncio.FIRST_COMPLETED)
    for task in pending:
        task.cancel()
    await asyncio.gather(*pending, return_exceptions=True)

    for task in done:
        exc = task.exception()
        if exc is not None:
            raise exc


async def _pump_client_to_model(
    client: ClientSocket,
    session: LiveSession,
    state: CallSession,
) -> None:
    """Forward caller audio up, and handle control messages from the UI."""
    while True:
        message = await client.receive()

        if message.get("type") == "websocket.disconnect":
            logger.info("client disconnected")
            return

        audio = message.get("bytes")
        if audio:
            await session.send_audio(audio)
            continue

        text = message.get("text")
        if text:
            await _handle_control_message(client, session, state, text)


async def _handle_control_message(
    client: ClientSocket,
    session: LiveSession,
    state: CallSession,
    raw: str,
) -> None:
    """Apply a JSON control frame from the UI.

    Unknown or malformed frames are reported back rather than dropped, because
    a silently ignored mode switch looks exactly like a broken handoff button.
    """
    import json

    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        await _send_error(client, "control frame was not valid JSON")
        return

    kind = payload.get("type")

    if kind == "set_mode":
        await _apply_mode(client, session, state, payload.get("mode"))
        return

    if kind == "load_scenario":
        # Scenario selection happens before the session opens; once a call is
        # running the choice is fixed.
        await _send_error(client, "reconnect to change scenario")
        return

    await _send_error(client, f"unknown control frame: {kind!r}")


async def _apply_mode(
    client: ClientSocket,
    session: LiveSession,
    state: CallSession,
    requested: Any,
) -> None:
    """Switch between monitoring and stalling."""
    if requested not in (MODE_MONITOR, MODE_STALLER):
        await _send_error(client, f"unknown mode: {requested!r}")
        return

    if requested == state.mode:
        return

    if requested == MODE_STALLER:
        # The session is pivoted in place so the model keeps everything it has
        # already heard from the caller.
        await session.update_context(STALLER_SYSTEM_PROMPT)

    state.mode = requested
    await client.send_json(
        {"type": "status", "interaction_status": "IN_PROGRESS", "mode": state.mode}
    )
    logger.info("call switched to %s", state.mode)


async def _pump_model_to_client(
    client: ClientSocket,
    session: LiveSession,
    state: CallSession,
) -> None:
    """Forward model events down to the browser."""
    async for event in session.receive():
        if isinstance(event, ToolCallEvent):
            await _handle_tool_call(client, session, event)
        elif isinstance(event, AudioEvent):
            # Monitor mode is supposed to be silent. Dropping audio here rather
            # than muting in the browser means a prompt regression cannot leak
            # the model's voice onto the call.
            if state.is_stalling:
                await client.send_bytes(event.pcm)
        elif isinstance(event, TranscriptEvent):
            await client.send_json(
                {
                    "type": "transcript",
                    "speaker": event.speaker,
                    "text": event.text,
                    "is_final": event.is_final,
                }
            )
        elif isinstance(event, StatusEvent):
            await client.send_json(
                {
                    "type": "status",
                    "interaction_status": event.interaction_status,
                    "mode": state.mode,
                    "turn_complete": event.turn_complete,
                }
            )


async def _handle_tool_call(
    client: ClientSocket,
    session: LiveSession,
    event: ToolCallEvent,
) -> None:
    """Validate an alert, push it to the UI, and unblock the model."""
    if event.name != ALERT_TOOL_NAME:
        logger.warning("ignoring unexpected tool call %r", event.name)
        await session.send_tool_response(event.call_id, event.name, {"status": "unknown tool"})
        return

    try:
        payload = normalize_alert(event.args)
    except AlertValidationError as exc:
        logger.warning("discarding malformed alert: %s", exc)
        await session.send_tool_response(event.call_id, event.name, {"status": "rejected"})
        return

    await client.send_json({"type": "threat_alert", "payload": payload})
    # Acknowledge last: the UI should have the warning before the model is
    # allowed to carry on.
    await session.send_tool_response(event.call_id, event.name, TOOL_ACK)


async def _send_error(client: ClientSocket, message: str) -> None:
    await client.send_json({"type": "error", "message": message})
