# CallShield — Implementation Spec

Real-time scam-call defense. Gemini Live API listens to a call, grounds caller
claims against Google Search, pushes structured threat alerts to the screen, and
on one click takes over the call as a time-wasting "staller" persona.

> **API claims verified 2027-01-01** against the Gemini Live API docs and the
> `googleapis/python-genai` source. The model id, the mid-session persona pivot,
> and the turn-state field all exist as described. One open item remains — see
> "Open Items" at the end.

## 1. System Architecture

```mermaid
flowchart LR
    subgraph Browser["Frontend (Next.js + Web Audio API)"]
        direction TB
        Src["Audio Source<br/>(Live Mic OR Preloaded Scam WAV)"]
        AW["AudioWorklet<br/>(Resample to 16kHz 16-bit LE PCM)"]
        WS_C["WebSocket Client (/ws/call)"]
        UI["Live Threat UI<br/>(Risk Meter, Debunk Cards, Transcript)"]
        Play["Audio Playback Queue<br/>(24kHz 16-bit LE PCM)"]

        Src --> AW --> WS_C
        WS_C -- "JSON: threat_alert / transcript" --> UI
        WS_C -- "Binary: 24kHz PCM (Staller Mode)" --> Play
        UI -- "JSON: {type: 'handoff_staller'}" --> WS_C
    end

    subgraph Backend["Backend (FastAPI + Python google-genai)"]
        direction TB
        WS_S["FastAPI WebSocket Endpoint"]
        SM["Session State Machine<br/>(MONITOR vs STALLER)"]
        Bridge["Asyncio Duplex Bridge<br/>(client_to_gemini / gemini_to_client)"]
        Tools["Tool Executor<br/>(emit_threat_alert)"]

        WS_S <--> Bridge
        SM <--> Bridge
        Bridge <--> Tools
    end

    subgraph Gemini["Google Gemini Live API"]
        direction TB
        Live["Live model<br/>(BidiGenerateContent WSS)"]
        Search["Built-in Google Search Grounding"]
        Live <--> Search
    end

    WS_C <== "WSS (Binary PCM + JSON Events)" ==> WS_S
    Bridge <== "google-genai aio.live.connect" ==> Live
```

## 2. Core Technical Decisions & Gemini API Constraints

1. **SDK & API version pinning**
   - Use `google-genai` (never the deprecated `google-generativeai`).
   - Recent `google-genai` majors default to `v1`, which 404s on the Live API.
     Pin `v1beta` at the client level:

   ```python
   from google import genai
   client = genai.Client(
       api_key=os.environ["GEMINI_API_KEY"],
       http_options={"api_version": "v1beta"},
   )
   ```

   - Latest release is **3.12.0**. Pin `google-genai>=3.12,<4`.
   - **Confirmed by test, 2027-01-01.** The SDK default (`v1`) returns
     `HTTP 404` on the Live API WebSocket handshake — the connection is refused
     before any config is evaluated. `v1beta` and `v1alpha` both connect.
     `v1beta` is the default in `config.py`; `v1alpha` is only needed for
     ephemeral tokens, which the backend does not use.

2. **Model selection**
   - Use `model="gemini-live-1"` over `BidiGenerateContent` WebSockets.
     **Confirmed present** in the current Live API model list, alongside
     `gemini-live-duplex-1`, `gemini-4-live`, `gemini-4-live-translate`, and
     `gemini-transcribe-live-1`.
   - `thinking_level` is **confirmed** in the SDK types.
   - **Confirmed by test, 2027-01-01.** `google_search` grounding and custom
     `function_declarations` coexist in one `LiveConnectConfig`. The session
     opens and accepts both. No fallback needed; build §3B as written.

3. **Exact audio formats**
   - **Upstream** (browser → backend → Gemini): raw 16-bit PCM, **16 kHz**,
     mono, little-endian (`audio/pcm;rate=16000`). Browser mics default to
     44.1/48 kHz, so the `AudioWorklet` must downsample before sending.
   - **Downstream** (Gemini → backend → browser): raw 16-bit PCM, **24 kHz**,
     mono, little-endian.

4. **Mode switching (Monitor → AI Staller)**
   - **Monitor mode (default):** Gemini listens to the caller stream, runs
     Google Search grounding on any named bank, agency, phone number, or
     policy, and invokes `emit_threat_alert` to push structured JSON to the UI.
     Client audio playback stays muted; the system prompt instructs Gemini to
     stay silent and only emit tool calls.
   - **Staller mode (on button click):** do not tear down the WebSocket. Pivot
     the live session mid-call without losing conversation history, then unmute
     the client's 24 kHz PCM playback queue so the judge hears Gemini take over
     as a polite, slightly confused persona wasting the scammer's time.
   - **Confirmed.** `AsyncSession.send_context_update()` exists in
     `google/genai/live.py` with signature:

     ```python
     async def send_context_update(
         *,
         system_instruction: Optional[...] = None,
         tools: Optional[...] = None,
     ) -> None
     ```

     It updates system instructions **and** tools mid-session, so the staller
     pivot can also drop `emit_threat_alert` from the tool set if the alert
     cards should freeze during handoff.

5. **Turn & reasoning state**
   - **Confirmed.** `LiveServerContent.interaction_status` is typed as the
     `InteractionStatus` enum: `IN_PROGRESS` ("the server is still actively
     processing user input or running background reasoning, more model output
     may follow"), `IDLE` ("completed all processing and background reasoning"),
     plus `INTERACTION_STATUS_UNSPECIFIED`. `REQUIRES_ACTION` is deprecated —
     use `IDLE`.
   - The field docstring states it is **always sent alongside `turn_complete`**,
     so prefer it: with async tools running, `turn_complete` alone will make the
     UI look finished while grounding is still in flight.
   - Related fields worth wiring: `waiting_for_input`, `turn_complete_reason`,
     and `interim_input_transcription` (low-latency partial transcript while the
     caller is still speaking — good for the live transcript panel).

## 3. Data & Protocol Contracts

### A. Frontend ↔ Backend WebSocket (`/ws/call`)

One WebSocket per call session, carrying both binary and text frames.

- **Binary, client → server:** raw 16 kHz 16-bit LE PCM, ~100 ms chunks
  (3,200 bytes each).
- **Binary, server → client:** raw 24 kHz 16-bit LE PCM, forwarded only when
  `mode == "STALLER"`.
- **JSON, client → server:**

```json
{ "type": "set_mode", "mode": "MONITOR" }
{ "type": "load_scenario", "scenario_id": "bank_otp" }
```

`mode` is `MONITOR` or `STALLER`; `scenario_id` is `bank_otp`, `irs_warrant`,
or `utility_shutoff`.

- **JSON, server → client:**

```json
{
  "type": "threat_alert",
  "payload": {
    "risk_score": 88,
    "severity": "HIGH",
    "tactic": "Urgency + OTP Harvesting",
    "caller_claim": "Read back the 6-digit Zelle verification code to cancel the transfer.",
    "verification_status": "CONTRADICTED",
    "debunk_summary": "Chase never asks customers to read back one-time passcodes over the phone.",
    "source_url": "https://www.chase.com/personal/banking/education/basics/how-to-spot-a-scam",
    "do_not_say": "Do NOT share any 6-digit code or confirm your account PIN."
  }
}
```

```json
{ "type": "transcript", "speaker": "CALLER", "text": "..." }
{ "type": "status", "interaction_status": "IN_PROGRESS", "mode": "MONITOR" }
```

`speaker` is `CALLER` or `STALLER`.

### B. Gemini tool declarations (backend)

Configure the live connect config with both Google Search grounding and the
custom `emit_threat_alert` function.

```python
from google.genai import types

EMIT_THREAT_ALERT_DECL = types.FunctionDeclaration(
    name="emit_threat_alert",
    description=(
        "Emit a real-time scam warning card to the user's screen whenever the "
        "caller uses social engineering tactics, requests sensitive info (OTP, "
        "SSN, gift cards, wire), or makes a verifiable claim that contradicts "
        "official policy."
    ),
    parameters=types.Schema(
        type=types.Type.OBJECT,
        properties={
            "risk_score": types.Schema(type=types.Type.INTEGER, description="0 to 100"),
            "severity": types.Schema(type=types.Type.STRING, enum=["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
            "tactic": types.Schema(type=types.Type.STRING, description="Short label, e.g. 'Urgency + OTP Harvesting'"),
            "caller_claim": types.Schema(type=types.Type.STRING, description="Exact claim made by the caller"),
            "verification_status": types.Schema(type=types.Type.STRING, enum=["UNVERIFIED", "CONTRADICTED", "SCAM_PATTERN"]),
            "debunk_summary": types.Schema(type=types.Type.STRING, description="1-2 sentence factual rebuttal grounded in Google Search"),
            "source_url": types.Schema(type=types.Type.STRING, description="Official URL from Google Search grounding if available"),
            "do_not_say": types.Schema(type=types.Type.STRING, description="Immediate protective instruction for the user"),
        },
        required=[
            "risk_score", "severity", "tactic", "caller_claim",
            "verification_status", "debunk_summary", "do_not_say",
        ],
    ),
)

LIVE_CONFIG = types.LiveConnectConfig(
    response_modalities=["AUDIO"],
    system_instruction=MONITOR_SYSTEM_PROMPT,
    tools=[
        types.Tool(google_search=types.GoogleSearch()),
        types.Tool(function_declarations=[EMIT_THREAT_ALERT_DECL]),
    ],
    input_audio_transcription=types.AudioTranscriptionConfig(),
    output_audio_transcription=types.AudioTranscriptionConfig(),
)
```

When `response.tool_call` arrives in `session.receive()`, forward `fc.args`
immediately to the browser WebSocket as a `threat_alert` JSON frame, then
acknowledge back to Gemini via `await session.send_tool_response(...)` so the
session stays unblocked.

## 4. Zero-Friction Judge Simulator

Judges will not set up a second phone. The 1-click scam simulator is a
submission requirement in practice, not a nice-to-have.

Pre-record or TTS-generate three crisp 45-second scammer audio files in
`frontend/public/scenarios/` as 16 kHz mono WAVs:

1. `bank_otp.wav` — fake Chase fraud department demanding a 6-digit Zelle code,
   giving a fake callback number (`1-800-555-0199`).
2. `irs_warrant.wav` — fake IRS agent threatening immediate arrest unless paid
   via gift cards.
3. `utility_shutoff.wav` — fake electric utility threatening shutoff in 30
   minutes unless paid via Zelle.

On "Simulate Bank Fraud Call" the browser:

1. Plays the WAV through the speakers, so the judge hears the scammer.
2. Simultaneously feeds the same audio through the `AudioWorklet` into
   `/ws/call` — a real Gemini runtime inference call, zero mocking.

Also ship a "Use Live Microphone" toggle so judges can roleplay a scammer and
watch Gemini catch them live.

## 5. Repository Structure

```text
callshield/
├── backend/
│   ├── main.py                # FastAPI app, CORS, /health, /ws/call
│   ├── gemini_bridge.py       # Asyncio duplex bridge to the live model
│   ├── prompts.py             # MONITOR_SYSTEM_PROMPT & STALLER_SYSTEM_PROMPT
│   ├── tools.py               # EMIT_THREAT_ALERT_DECL & handler
│   ├── Dockerfile             # Cloud Run container
│   └── pyproject.toml         # fastapi, uvicorn, google-genai
└── frontend/
    ├── public/
    │   ├── pcm-processor.js   # AudioWorklet (48kHz -> 16kHz Int16 PCM)
    │   └── scenarios/         # bank_otp.wav, irs_warrant.wav, utility_shutoff.wav
    ├── src/
    │   ├── app/page.tsx       # Main CallShield UI
    │   ├── hooks/useCallShield.ts  # WebSocket + AudioContext + playback queue
    │   └── components/
    │       ├── ThreatMeter.tsx     # Animated 0-100 risk gauge
    │       ├── DebunkFeed.tsx      # Search-grounded alert cards with source links
    │       ├── LiveTranscript.tsx  # Real-time Caller vs Staller bubbles
    │       └── StallerBanner.tsx   # "Hand Off to AI Staller" toggle + waveform
    └── package.json           # Next.js, Tailwind CSS, Lucide icons
```

## 6. Build Order

Sequenced so there is a working end-to-end demo by day 2.

1. **Milestone 1 — backend spike.** Build `main.py` + `gemini_bridge.py`. Write
   a ~20-line Python script that streams `bank_otp.wav` in 100 ms chunks to
   `/ws/call` and asserts `emit_threat_alert` fires with Search-grounded JSON in
   under 3 seconds.
2. **Milestone 2 — browser audio engine.** Build `pcm-processor.js` and
   `useCallShield.ts`, supporting both `MediaStreamAudioSourceNode` (mic) and
   `AudioBufferSourceNode` (preloaded WAVs), plus a jitter-free 24 kHz PCM
   playback ring buffer for staller audio.
3. **Milestone 3 — mode switch.** Wire the mid-session persona pivot so
   "Hand Off to AI Staller" streams Gemini's stalling voice back immediately
   via `send_context_update(system_instruction=STALLER_SYSTEM_PROMPT)`.
4. **Milestone 4 — UI polish & deployment.** High-contrast dark call screen
   (risk meter, debunk cards, "do not say" banner, live transcript). Backend to
   Cloud Run (`--timeout=300`, `--session-affinity`), frontend to Vercel or
   Cloudflare Pages.

## 7. Known Pitfalls

- **Browser autoplay blocking.** Initialize `AudioContext` inside the user's
  `onClick` handler for "Simulate Call" or "Start Mic".
- **Audio feedback loop.** In live-mic mode, staller audio out of laptop
  speakers gets picked up by the mic and makes Gemini interrupt itself. Either
  require headphones (visible note) or auto-pause mic upstream while staller
  audio is playing.
- **Blocking the receive loop.** Never run synchronous code inside
  `async for response in session.receive():`. Dispatch WebSocket sends and tool
  responses with `asyncio.create_task` so audio frames never stutter.

## 8. Open Items

All three assumptions from the original spec were tested on 2027-01-01 with
`scripts/check_tool_compatibility.py` against a real API key.

**Resolved:**

| Item | Answer |
| --- | --- |
| Model `gemini-live-1` | Exists and connects |
| `send_context_update(system_instruction=, tools=)` | Exists in `live.py` |
| `interaction_status` `IN_PROGRESS`/`IDLE` | Exists, always sent with `turn_complete` |
| Search grounding + custom function in one config | **Works.** Build §3B as specified |
| API version | **`v1beta` required.** `v1` 404s at the handshake |
| `google-genai` version | 3.12.0 |

**Still open — now the main project risk:**

Free-tier Live API quota is very small. Nine short connects, opened and closed
without sending audio, exhausted it:

    APIError: 1011 You exceeded your current quota, please check your plan
    and billing details.

This matters more than anything else left in this document. CallShield streams
continuous audio, which bills far more heavily than a bare connect, and judges
will hit the deployed app concurrently during the Jan 11-15 window. A free-tier
key will not survive either the build or the judging.

Mitigation, in order:

1. Set up Prepay billing and claim the Google AI Pro monthly API credits before
   writing the bridge, so development is not throttled.
2. Add a concurrency cap and a clear "demo at capacity, try again shortly"
   state in the UI rather than letting the socket die silently in front of a
   judge.
3. Keep the three preloaded scenarios short. Every second of audio is billed.
