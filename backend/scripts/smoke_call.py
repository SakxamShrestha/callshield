#!/usr/bin/env python3
"""Drive a whole call over a real WebSocket and print what a browser would see.

This is the end-to-end check: it starts nothing, it just connects to a running
backend, streams silence as if it were caller audio, flips to staller mode
partway through, and prints every frame it receives.

    uv run uvicorn main:app --port 8000          # in one shell
    CALLSHIELD_FAKE_GEMINI=1 uv run python scripts/smoke_call.py

Exit code is 0 only if at least one threat alert arrived and staller audio
started flowing after the handoff.
"""

from __future__ import annotations

import asyncio
import json
import sys

import websockets

URL = "ws://127.0.0.1:8000/ws/call?scenario=bank_otp"
CHUNK = b"\x00\x00" * 1600  # 100 ms of 16 kHz silence
HANDOFF_AFTER_SECONDS = 17.0
TOTAL_SECONDS = 27.0


async def stream_silence(ws) -> None:
    """Pretend to be a browser sending caller audio."""
    try:
        while True:
            await ws.send(CHUNK)
            await asyncio.sleep(0.1)
    except asyncio.CancelledError:
        pass


async def request_handoff(ws) -> None:
    await asyncio.sleep(HANDOFF_AFTER_SECONDS)
    print("\n  >> clicking 'Hand Off to AI Staller'\n")
    await ws.send(json.dumps({"type": "set_mode", "mode": "STALLER"}))


async def main() -> int:
    alerts = 0
    audio_chunks = 0

    async with websockets.connect(URL) as ws:
        sender = asyncio.create_task(stream_silence(ws))
        handoff = asyncio.create_task(request_handoff(ws))

        try:
            async with asyncio.timeout(TOTAL_SECONDS):
                async for frame in ws:
                    if isinstance(frame, bytes):
                        audio_chunks += 1
                        continue
                    message = json.loads(frame)
                    kind = message.get("type")
                    if kind == "threat_alert":
                        alerts += 1
                        p = message["payload"]
                        print(f"  ALERT  [{p['severity']} {p['risk_score']}] {p['tactic']}")
                        print(f"         {p['debunk_summary']}")
                        print(f"         DO NOT: {p['do_not_say']}")
                    elif kind == "transcript":
                        print(f"  {message['speaker']:<8} {message['text'][:88]}")
                    elif kind == "error":
                        print(f"  ERROR  {message['message']}")
        except TimeoutError:
            pass
        finally:
            sender.cancel()
            handoff.cancel()
            await asyncio.gather(sender, handoff, return_exceptions=True)

    print(f"\n  alerts: {alerts}   staller audio chunks: {audio_chunks}")

    if alerts == 0:
        print("  FAIL: no threat alerts arrived")
        return 1
    if audio_chunks == 0:
        print("  FAIL: no staller audio after the handoff")
        return 1
    print("  PASS: alerts fired and the handoff produced audio")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
