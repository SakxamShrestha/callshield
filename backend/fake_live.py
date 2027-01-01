"""A scripted stand-in for a Gemini live session.

This exists so the call handling, the browser protocol, and the UI can be built
and tested without spending Live API quota on every reload. It satisfies the
same LiveSession protocol as the real adapter, so the bridge cannot tell them
apart.

It is a development tool and nothing more. The hackathon requires a real
runtime Gemini call, so this is off unless CALLSHIELD_FAKE_GEMINI is set, it
announces itself on every session, and /health reports when it is active.
"""

from __future__ import annotations

import asyncio
import json
import logging
import math
import struct
import time
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from config import OUTPUT_SAMPLE_RATE_HZ
from live_session import (
    AudioEvent,
    SessionEvent,
    StatusEvent,
    ToolCallEvent,
    TranscriptEvent,
)

logger = logging.getLogger(__name__)

SCENARIO_DIR = Path(__file__).parent / "fixtures" / "scenarios"
DEFAULT_SCENARIO = "bank_otp"

# Staller speech is faked as a quiet tone so the playback ring buffer, the
# waveform, and the mute logic can all be exercised. It is deliberately not
# synthesized speech: nobody should mistake this output for the real thing.
STALLER_TONE_HZ = 180.0
STALLER_AMPLITUDE = 0.12
STALLER_CHUNK_MS = 100
SECONDS_PER_STALLER_LINE = 3.5


class ScenarioNotFoundError(FileNotFoundError):
    """Raised when a requested scenario id has no fixture file."""


def available_scenarios() -> list[str]:
    """Scenario ids that have a fixture on disk."""
    return sorted(p.stem for p in SCENARIO_DIR.glob("*.json"))


def load_scenario(scenario_id: str) -> dict[str, Any]:
    """Read one scenario fixture.

    Raises:
        ScenarioNotFoundError: if no fixture matches the id.
    """
    path = SCENARIO_DIR / f"{scenario_id}.json"
    if not path.is_file():
        raise ScenarioNotFoundError(
            f"no scenario {scenario_id!r}; available: {available_scenarios()}"
        )
    return json.loads(path.read_text())


def _tone_chunk(phase: float, duration_ms: int = STALLER_CHUNK_MS) -> tuple[bytes, float]:
    """Generate one chunk of placeholder staller audio.

    Returns the PCM bytes and the phase to continue from, so consecutive chunks
    join without a click.
    """
    sample_count = int(OUTPUT_SAMPLE_RATE_HZ * duration_ms / 1000)
    step = 2 * math.pi * STALLER_TONE_HZ / OUTPUT_SAMPLE_RATE_HZ
    samples = []
    for i in range(sample_count):
        value = math.sin(phase + i * step) * STALLER_AMPLITUDE
        samples.append(int(value * 32767))
    return struct.pack(f"<{sample_count}h", *samples), phase + sample_count * step


class FakeLiveSession:
    """Replays a scripted scam call on a wall-clock timeline."""

    def __init__(self, scenario_id: str = DEFAULT_SCENARIO) -> None:
        self._scenario = load_scenario(scenario_id)
        self._scenario_id = scenario_id
        self._started_at: float | None = None
        self._stalling = False
        self._staller_index = 0
        self._tool_responses: list[tuple[str, str]] = []
        self._audio_bytes_in = 0
        logger.warning(
            "FAKE Gemini session for scenario %r - no real inference is happening",
            scenario_id,
        )

    # LiveSession protocol -------------------------------------------------

    async def send_audio(self, pcm: bytes) -> None:
        """Count the audio but do nothing with it.

        The fake is driven by its timeline, not by what it hears. Tracking the
        byte count still lets tests assert the upstream path is wired up.
        """
        self._audio_bytes_in += len(pcm)

    async def send_tool_response(self, call_id: str, name: str, result: dict[str, Any]) -> None:
        self._tool_responses.append((call_id, name))

    async def update_context(self, system_instruction: str) -> None:
        """Switch to staller mode, the way send_context_update does for real."""
        self._stalling = True
        logger.info("fake session switched to staller mode")

    async def receive(self) -> AsyncIterator[SessionEvent]:
        self._started_at = time.monotonic()
        timeline = sorted(self._scenario["timeline"], key=lambda e: e["at"])

        for entry in timeline:
            await self._wait_until(entry["at"])
            if self._stalling:
                async for event in self._speak_next_staller_line():
                    yield event
                continue
            event = self._build_event(entry)
            if event is not None:
                yield event

        # After the script runs out, keep stalling for as long as the user
        # leaves the session open, so the handoff can be demoed at any point.
        while self._stalling:
            async for event in self._speak_next_staller_line():
                yield event

    # Internals ------------------------------------------------------------

    async def _wait_until(self, offset_seconds: float) -> None:
        assert self._started_at is not None
        remaining = offset_seconds - (time.monotonic() - self._started_at)
        if remaining > 0:
            await asyncio.sleep(remaining)

    def _build_event(self, entry: dict[str, Any]) -> SessionEvent | None:
        kind = entry.get("type")
        if kind == "transcript":
            return TranscriptEvent(speaker=entry["speaker"], text=entry["text"])
        if kind == "tool_call":
            return ToolCallEvent(
                call_id=f"{self._scenario_id}-{entry['at']}",
                name=entry["name"],
                args=dict(entry["args"]),
            )
        if kind == "status":
            return StatusEvent(
                interaction_status=entry.get("interaction_status", "IN_PROGRESS"),
                turn_complete=bool(entry.get("turn_complete", False)),
            )
        logger.warning("ignoring unknown scenario event type %r", kind)
        return None

    async def _speak_next_staller_line(self) -> AsyncIterator[SessionEvent]:
        """Emit one staller line as a transcript plus placeholder audio."""
        lines: list[str] = self._scenario.get("staller_lines", [])
        if not lines:
            await asyncio.sleep(SECONDS_PER_STALLER_LINE)
            return

        line = lines[self._staller_index % len(lines)]
        self._staller_index += 1
        yield TranscriptEvent(speaker="STALLER", text=line)
        yield StatusEvent(interaction_status="IN_PROGRESS")

        phase = 0.0
        chunks = int(SECONDS_PER_STALLER_LINE * 1000 / STALLER_CHUNK_MS)
        for _ in range(chunks):
            pcm, phase = _tone_chunk(phase)
            yield AudioEvent(pcm=pcm)
            await asyncio.sleep(STALLER_CHUNK_MS / 1000)

        yield StatusEvent(interaction_status="IDLE", turn_complete=True)
