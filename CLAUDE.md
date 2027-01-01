# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Context

This repository is an entry in the Build the Future with the Gemini API hackathon (Google DeepMind + Cerebral Valley). Submissions are due **January 10, 2027 at 11:59 PM PT**.

The project is **CallShield** — real-time scam-call defense built on the Gemini Live API. Architecture, protocol contracts, and build order: @SPEC.md

Full event rules, judging rubric, disqualifying requirements, and the submission checklist: @HACKATHON.md

## Constraints that affect implementation

- **The app must call the Gemini API at runtime.** This is verified by judges; a project that only calls Gemini at build time, or mocks it, is disqualified. Never stub the Gemini call out in committed code paths.
- **All code must be written during the build window.** Do not vendor in or copy pre-existing project code. Third-party libraries and starter stacks are fine but must be disclosed in the submission write-up.
- **The repo and the deployed app must stay public and paywall-free.**
- **Free tier by default.** No API credits are provided for this event; assume the Google AI Studio / Gemini API free-tier rate limits unless told otherwise, and handle 429 responses explicitly rather than retrying unbounded.
- Judging weights technical execution at 40%, so prefer working, demonstrable depth over breadth of half-built features.

## Gemini Live API facts (verified 2027-01-01, do not re-guess)

- Model: `gemini-live-1` over `BidiGenerateContent` WebSockets.
- SDK: `google-genai>=3.12,<4`. Never `google-generativeai` — that package is deprecated and its patterns do not apply.
- **Pin `api_version="v1beta"`.** The SDK default (`v1`) returns HTTP 404 on the Live API handshake. `config.py` defaults to this; do not "simplify" it away.
- Google Search grounding and custom `function_declarations` can share one `LiveConnectConfig` — tested, works.
- Free-tier Live API quota is tiny (roughly nine bare connects). Assume a paid key is required and never write code that opens a session just to probe something.
- Mid-session persona pivot is `await session.send_context_update(system_instruction=..., tools=...)`. It exists; use it rather than tearing down and reopening the session.
- Prefer `LiveServerContent.interaction_status` (`IN_PROGRESS` / `IDLE`) over `turn_complete` alone for turn state — async tools and background reasoning continue after `turn_complete`.
- Audio is 16 kHz 16-bit mono LE upstream, 24 kHz 16-bit mono LE downstream. These are not negotiable and not configurable.
- Never run synchronous work inside `async for response in session.receive():` — it stutters the audio stream.

## Secrets

The Gemini API key goes in `.env` (gitignored) and is read from the environment — never commit it or inline it in client-side code.
