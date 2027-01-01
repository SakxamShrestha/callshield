# CallShield

Real-time scam-call defense built on the Gemini Live API.

CallShield listens to a live phone call, fact-checks what the caller claims
against Google Search as they say it, and puts a plain-language warning on
screen before the victim can act on it. When the user has had enough, one click
hands the call to Gemini, which keeps the scammer talking as a polite, slightly
confused persona.

Built for the Build the Future with the Gemini API hackathon
(Google DeepMind + Cerebral Valley), January 2027.

## Why this needs the Live API

A transcript-then-analyze pipeline is too slow to matter — by the time a
summary appears, the victim has already read the one-time passcode aloud. The
defense is only useful if it interrupts within a couple of seconds, which means
streaming audio in and structured alerts out on the same open socket, with
Search grounding running inside the model's turn. That is what
`BidiGenerateContent` gives you and a request/response API does not.

## How it works

The browser captures audio — live microphone or one of three preloaded scam
recordings — downsamples it to 16 kHz PCM in an `AudioWorklet`, and streams it
over a WebSocket to a FastAPI backend. The backend holds a duplex bridge to a
`gemini-live-1` session configured with Google Search grounding and a custom
`emit_threat_alert` function.

In **monitor mode** the model stays silent and only emits tool calls. Each call
carries a risk score, the tactic it recognized, the caller's exact claim,
whether Search contradicted it, a source URL, and a "do not say" instruction.
Those land on screen as cards.

In **staller mode** the same session is pivoted mid-call with
`send_context_update`, without dropping the conversation history, and the
model's 24 kHz audio is unmuted so it can talk to the scammer directly.

## Trying it

No phone required. The app ships with three 45-second scam recordings — a fake
bank fraud department fishing for a Zelle code, a fake IRS agent demanding gift
cards, and a fake utility threatening a shutoff. Clicking one plays it through
your speakers and feeds the identical stream to a real Gemini session at the
same time. Nothing is mocked; every alert you see came from live inference.

There is also a live-microphone mode if you want to play the scammer yourself.
Use headphones — otherwise the staller's voice feeds back into the mic and the
model interrupts itself.

## Layout

    backend/    FastAPI app, the duplex bridge to Gemini, prompts, tool schema
    frontend/   Next.js UI, AudioWorklet resampler, playback queue
    SPEC.md     Architecture, protocol contracts, build order
    HACKATHON.md  Event rules, rubric, submission checklist

## Running it locally

You need a Gemini API key from Google AI Studio.

    cd backend
    cp .env.example .env        # then put your key in it
    uv sync                     # or: pip install -e .
    uv run uvicorn main:app --reload

    cd frontend
    npm install
    npm run dev

The backend listens on port 8000 and the frontend on 3000.
