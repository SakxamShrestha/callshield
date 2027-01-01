"""Chooses between the real Gemini session and the scripted fake.

The fake is opt-in. Defaulting it off is deliberate: a submission that does not
call Gemini at runtime is disqualified, so the failure mode of a forgotten flag
has to be "no session" rather than "a convincing fake".
"""

from __future__ import annotations

import contextlib
import logging
import os
from collections.abc import AsyncIterator

from config import Settings
from live_session import LiveSession

logger = logging.getLogger(__name__)

FAKE_ENV_VAR = "CALLSHIELD_FAKE_GEMINI"


def fake_mode_enabled() -> bool:
    """True when the scripted fake should be used instead of real inference."""
    return os.environ.get(FAKE_ENV_VAR, "").strip().lower() in ("1", "true", "yes", "on")


@contextlib.asynccontextmanager
async def open_session(
    settings: Settings | None,
    scenario_id: str,
    system_instruction: str,
) -> AsyncIterator[LiveSession]:
    """Open a live session, real or scripted, and close it on exit.

    Args:
        settings: Required for a real session; ignored by the fake.
        scenario_id: Which scripted call the fake should replay.
        system_instruction: Starting system prompt for a real session.

    Yields:
        Something satisfying the LiveSession protocol.
    """
    if fake_mode_enabled():
        from fake_live import FakeLiveSession

        yield FakeLiveSession(scenario_id)
        return

    if settings is None:
        raise RuntimeError("real sessions need settings; none were provided")

    from gemini_adapter import GeminiLiveSession, connect

    async with connect(settings, system_instruction) as raw:
        yield GeminiLiveSession(raw)
