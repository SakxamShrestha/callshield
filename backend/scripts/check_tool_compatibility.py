#!/usr/bin/env python3
"""Settle the one open question in SPEC.md before anything depends on it.

CallShield needs Google Search grounding and a custom function declaration in
the same LiveConnectConfig: Search is what makes the debunk factual, and the
function is how the alert reaches the screen. Nothing in the docs confirms the
two can coexist, and the whole debunk feed collapses if they cannot.

This script connects for real and reports which of the three configurations the
API accepts:

    1. Search grounding alone
    2. emit_threat_alert alone
    3. both together            <- the one CallShield needs

Run it before writing the bridge:

    uv run python scripts/check_tool_compatibility.py

Exit code is 0 if the combined config connects, 1 if it does not.
"""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from google import genai  # noqa: E402
from google.genai import types  # noqa: E402

from config import LIVE_MODEL, ConfigError, load_settings  # noqa: E402
from tools import EMIT_THREAT_ALERT_DECL  # noqa: E402

SEARCH_TOOL = types.Tool(google_search=types.GoogleSearch())
ALERT_TOOL = types.Tool(function_declarations=[EMIT_THREAT_ALERT_DECL])

CASES: tuple[tuple[str, list[types.Tool]], ...] = (
    ("search grounding alone", [SEARCH_TOOL]),
    ("emit_threat_alert alone", [ALERT_TOOL]),
    ("both together", [SEARCH_TOOL, ALERT_TOOL]),
)

CONNECT_TIMEOUT_SECONDS = 30.0


async def try_config(client: genai.Client, label: str, tools: list[types.Tool]) -> bool:
    """Open a live session with the given tools and report whether it was accepted.

    Args:
        client: A configured genai client.
        label: Human-readable name for this case, used in output.
        tools: The tool list to put in the LiveConnectConfig.

    Returns:
        True if the session opened without the API rejecting the config.
    """
    config = types.LiveConnectConfig(
        response_modalities=["AUDIO"],
        system_instruction="You are a test harness. Say nothing.",
        tools=tools,
    )

    try:
        async with asyncio.timeout(CONNECT_TIMEOUT_SECONDS):
            async with client.aio.live.connect(model=LIVE_MODEL, config=config):
                print(f"  PASS  {label}")
                return True
    except TimeoutError:
        print(f"  FAIL  {label}: connect timed out after {CONNECT_TIMEOUT_SECONDS:.0f}s")
        return False
    except Exception as exc:  # noqa: BLE001 - we want the API's own wording verbatim
        print(f"  FAIL  {label}: {type(exc).__name__}: {exc}")
        if "404" in str(exc):
            print(
                "        A 404 here is the handshake failing, not the tools being "
                "refused.\n"
                "        The api_version is wrong - try GEMINI_API_VERSION=v1beta."
            )
        return False


async def main() -> int:
    try:
        settings = load_settings()
    except ConfigError as exc:
        print(f"Configuration problem: {exc}", file=sys.stderr)
        return 2

    client = genai.Client(
        api_key=settings.gemini_api_key,
        http_options=settings.http_options,
    )

    print(
        f"Checking tool compatibility on {LIVE_MODEL} "
        f"(api_version: {settings.gemini_api_version})\n"
    )

    results = {}
    for label, tools in CASES:
        results[label] = await try_config(client, label, tools)

    combined_ok = results["both together"]
    print()
    if combined_ok:
        print("Search grounding and emit_threat_alert can share one config.")
        print("Build the bridge as specified in SPEC.md section 3B.")
        return 0

    if all(not ok for ok in results.values()):
        print("Every case failed the same way, so this is a connection problem,")
        print("not a tools problem. Check the api_version and the model id first.")
        return 1

    print("The combined config was rejected. SPEC.md section 8 item 1 is now live.")
    print("Fall back to: keep emit_threat_alert on the live session, and have the")
    print("tool handler fire a separate non-live Gemini call with Search grounding")
    print("to fill in debunk_summary and source_url before forwarding to the browser.")
    return 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
