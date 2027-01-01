"""Adapts the real Gemini Live session to the LiveSession protocol."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from typing import Any

from google import genai
from google.genai import types

from config import INPUT_MIME_TYPE, LIVE_MODEL, Settings
from live_session import (
    AudioEvent,
    SessionEvent,
    StatusEvent,
    ToolCallEvent,
    TranscriptEvent,
)
from prompts import MONITOR_SYSTEM_PROMPT
from tools import EMIT_THREAT_ALERT_DECL

logger = logging.getLogger(__name__)


def build_live_config(system_instruction: str = MONITOR_SYSTEM_PROMPT) -> types.LiveConnectConfig:
    """Assemble the connect config.

    Search grounding and the custom function coexist here; that was verified
    against the live API rather than assumed.
    """
    return types.LiveConnectConfig(
        response_modalities=["AUDIO"],
        system_instruction=system_instruction,
        tools=[
            types.Tool(google_search=types.GoogleSearch()),
            types.Tool(function_declarations=[EMIT_THREAT_ALERT_DECL]),
        ],
        input_audio_transcription=types.AudioTranscriptionConfig(),
        output_audio_transcription=types.AudioTranscriptionConfig(),
    )


class GeminiLiveSession:
    """Thin translation layer over ``client.aio.live.connect``."""

    def __init__(self, raw_session: Any) -> None:
        self._session = raw_session

    async def send_audio(self, pcm: bytes) -> None:
        await self._session.send_realtime_input(
            audio=types.Blob(data=pcm, mime_type=INPUT_MIME_TYPE)
        )

    async def send_tool_response(self, call_id: str, name: str, result: dict[str, Any]) -> None:
        await self._session.send_tool_response(
            function_responses=[types.FunctionResponse(id=call_id, name=name, response=result)]
        )

    async def update_context(self, system_instruction: str) -> None:
        await self._session.send_context_update(system_instruction=system_instruction)

    async def receive(self) -> AsyncIterator[SessionEvent]:
        async for message in self._session.receive():
            for event in _translate(message):
                yield event


def _translate(message: Any) -> list[SessionEvent]:
    """Flatten one LiveServerMessage into zero or more of our events."""
    events: list[SessionEvent] = []

    tool_call = getattr(message, "tool_call", None)
    if tool_call and tool_call.function_calls:
        for call in tool_call.function_calls:
            events.append(
                ToolCallEvent(
                    call_id=call.id or "",
                    name=call.name or "",
                    args=dict(call.args or {}),
                )
            )

    audio = getattr(message, "data", None)
    if audio:
        events.append(AudioEvent(pcm=audio))

    content = getattr(message, "server_content", None)
    if content is not None:
        events.extend(_translate_content(content))

    return events


def _translate_content(content: Any) -> list[SessionEvent]:
    """Pull transcripts and turn state out of server_content."""
    events: list[SessionEvent] = []

    caller = getattr(content, "input_transcription", None)
    if caller is not None and getattr(caller, "text", None):
        events.append(TranscriptEvent(speaker="CALLER", text=caller.text))

    interim = getattr(content, "interim_input_transcription", None)
    if interim is not None and getattr(interim, "text", None):
        events.append(TranscriptEvent(speaker="CALLER", text=interim.text, is_final=False))

    staller = getattr(content, "output_transcription", None)
    if staller is not None and getattr(staller, "text", None):
        events.append(TranscriptEvent(speaker="STALLER", text=staller.text))

    status = getattr(content, "interaction_status", None)
    turn_complete = bool(getattr(content, "turn_complete", False))
    if status is not None or turn_complete:
        normalized = str(getattr(status, "value", status) or "IN_PROGRESS").upper()
        if normalized not in ("IN_PROGRESS", "IDLE"):
            normalized = "IN_PROGRESS"
        events.append(
            StatusEvent(interaction_status=normalized, turn_complete=turn_complete)  # type: ignore[arg-type]
        )

    return events


def connect(settings: Settings, system_instruction: str = MONITOR_SYSTEM_PROMPT):
    """Return the async context manager for a live session.

    Used as::

        async with connect(settings) as raw:
            session = GeminiLiveSession(raw)
    """
    client = genai.Client(
        api_key=settings.gemini_api_key,
        http_options=settings.http_options,
    )
    logger.info("connecting to %s (api_version=%s)", LIVE_MODEL, settings.gemini_api_version)
    return client.aio.live.connect(
        model=LIVE_MODEL,
        config=build_live_config(system_instruction),
    )
