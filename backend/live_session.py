"""The narrow session interface the bridge talks to.

The bridge never imports the Gemini SDK. It talks to this protocol, and either
the real adapter or the scripted fake satisfies it. That keeps SDK types out of
the bridge, makes the fake cheap to write, and means switching to live Gemini
changes one factory call rather than the call handling logic.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any, Literal, Protocol, runtime_checkable

Speaker = Literal["CALLER", "STALLER"]
InteractionStatus = Literal["IN_PROGRESS", "IDLE"]


@dataclass(frozen=True)
class ToolCallEvent:
    """The model asked us to run a function. Always needs a response."""

    call_id: str
    name: str
    args: dict[str, Any]


@dataclass(frozen=True)
class AudioEvent:
    """24 kHz 16-bit mono LE PCM spoken by the model."""

    pcm: bytes


@dataclass(frozen=True)
class TranscriptEvent:
    """A line of speech, from either side of the call."""

    speaker: Speaker
    text: str
    is_final: bool = True


@dataclass(frozen=True)
class StatusEvent:
    """Turn and reasoning state.

    ``interaction_status`` is the one to trust. ``turn_complete`` can arrive
    while async tools and background reasoning are still running, so treating
    it as "finished" makes the UI settle too early.
    """

    interaction_status: InteractionStatus
    turn_complete: bool = False


SessionEvent = ToolCallEvent | AudioEvent | TranscriptEvent | StatusEvent


@runtime_checkable
class LiveSession(Protocol):
    """What the bridge needs from a live model session."""

    async def send_audio(self, pcm: bytes) -> None:
        """Push one chunk of 16 kHz 16-bit mono LE PCM from the caller."""
        ...

    async def send_tool_response(self, call_id: str, name: str, result: dict[str, Any]) -> None:
        """Acknowledge a tool call so the session stops waiting on it."""
        ...

    async def update_context(self, system_instruction: str) -> None:
        """Swap the system instruction mid-call, keeping conversation history."""
        ...

    def receive(self) -> AsyncIterator[SessionEvent]:
        """Yield events until the session closes."""
        ...
