"""Environment-backed settings, validated once at import time.

Everything here is read from the process environment and frozen. The module
fails loudly on a missing API key rather than letting a live session fail
halfway through a demo.
"""

from __future__ import annotations

import os
from dataclasses import dataclass

from dotenv import load_dotenv

load_dotenv()

LIVE_MODEL = "gemini-live-1"

# Verified empirically 2027-01-01: the SDK default (v1) returns HTTP 404 on the
# Live API WebSocket handshake. v1beta and v1alpha both work. v1beta is the
# default here because v1alpha additionally gates ephemeral tokens, which we do
# not use. Override with GEMINI_API_VERSION if that ever changes.
DEFAULT_API_VERSION = "v1beta"

# Fixed by the Live API. Not configurable, not negotiable.
INPUT_SAMPLE_RATE_HZ = 16_000
OUTPUT_SAMPLE_RATE_HZ = 24_000
INPUT_MIME_TYPE = f"audio/pcm;rate={INPUT_SAMPLE_RATE_HZ}"

# ~100 ms of 16 kHz mono 16-bit audio.
UPSTREAM_CHUNK_BYTES = 3_200


class ConfigError(RuntimeError):
    """Raised when the process is not configured well enough to serve calls."""


@dataclass(frozen=True)
class Settings:
    """Immutable view of the runtime configuration."""

    gemini_api_key: str
    gemini_api_version: str
    allowed_origins: tuple[str, ...]

    @property
    def http_options(self) -> dict[str, str]:
        """Client http_options with the API version pinned.

        Never return an empty dict here: leaving the version unset falls back
        to v1, which 404s on the Live API handshake.
        """
        return {"api_version": self.gemini_api_version}


def load_settings() -> Settings:
    """Read and validate settings from the environment.

    Raises:
        ConfigError: if GEMINI_API_KEY is missing or blank.
    """
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise ConfigError(
            "GEMINI_API_KEY is not set. Copy backend/.env.example to "
            "backend/.env and add a key from https://aistudio.google.com/apikey"
        )

    api_version = os.environ.get("GEMINI_API_VERSION", "").strip() or DEFAULT_API_VERSION

    raw_origins = os.environ.get(
        "ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
    )
    origins = tuple(o.strip() for o in raw_origins.split(",") if o.strip())

    return Settings(
        gemini_api_key=api_key,
        gemini_api_version=api_version,
        allowed_origins=origins,
    )
