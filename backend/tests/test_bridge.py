"""Bridge behaviour, driven against the scripted fake session."""

import asyncio
import json

import pytest

from bridge import MODE_STALLER, CallSession, run_call
from fake_live import FakeLiveSession
from live_session import AudioEvent, StatusEvent, ToolCallEvent, TranscriptEvent


class RecordingSocket:
    """A ClientSocket that records what it was sent and replays a script."""

    def __init__(self, incoming: list[dict] | None = None) -> None:
        self.json_sent: list[dict] = []
        self.bytes_sent: list[bytes] = []
        self._incoming = list(incoming or [])

    async def send_json(self, data: dict) -> None:
        self.json_sent.append(data)

    async def send_bytes(self, data: bytes) -> None:
        self.bytes_sent.append(data)

    async def receive(self) -> dict:
        if self._incoming:
            return self._incoming.pop(0)
        # Nothing left to say; block so the downstream task decides the end.
        await asyncio.sleep(3600)
        raise AssertionError("unreachable")

    def alerts(self) -> list[dict]:
        return [m["payload"] for m in self.json_sent if m.get("type") == "threat_alert"]

    def errors(self) -> list[str]:
        return [m["message"] for m in self.json_sent if m.get("type") == "error"]


class StubSession:
    """A LiveSession whose events and recorded calls a test controls directly."""

    def __init__(self, events: list) -> None:
        self._events = events
        self.audio_in: list[bytes] = []
        self.tool_responses: list[tuple[str, str, dict]] = []
        self.context_updates: list[str] = []

    async def send_audio(self, pcm: bytes) -> None:
        self.audio_in.append(pcm)

    async def send_tool_response(self, call_id, name, result) -> None:
        self.tool_responses.append((call_id, name, result))

    async def update_context(self, system_instruction: str) -> None:
        self.context_updates.append(system_instruction)

    async def receive(self):
        for event in self._events:
            yield event


ALERT_ARGS = {
    "risk_score": 90,
    "severity": "CRITICAL",
    "tactic": "OTP Harvesting",
    "caller_claim": "Read me the code.",
    "verification_status": "CONTRADICTED",
    "debunk_summary": "Banks never ask for one-time passcodes.",
    "do_not_say": "Do not read the code.",
}


async def test_forwards_a_valid_alert_to_the_browser():
    # Arrange
    socket = RecordingSocket()
    session = StubSession([ToolCallEvent("c1", "emit_threat_alert", ALERT_ARGS)])

    # Act
    await run_call(socket, session, CallSession("bank_otp"))

    # Assert
    assert len(socket.alerts()) == 1
    assert socket.alerts()[0]["risk_score"] == 90


async def test_acknowledges_the_tool_call_so_the_model_is_not_blocked():
    # Arrange
    socket = RecordingSocket()
    session = StubSession([ToolCallEvent("c1", "emit_threat_alert", ALERT_ARGS)])

    # Act
    await run_call(socket, session, CallSession("bank_otp"))

    # Assert
    assert session.tool_responses == [("c1", "emit_threat_alert", {"status": "delivered"})]


async def test_sends_the_alert_before_acknowledging_it():
    # The user should have the warning before the model carries on talking.
    # Arrange
    order: list[str] = []
    socket = RecordingSocket()
    session = StubSession([ToolCallEvent("c1", "emit_threat_alert", ALERT_ARGS)])

    original_send = socket.send_json
    original_ack = session.send_tool_response

    async def tracked_send(data):
        if data.get("type") == "threat_alert":
            order.append("alert")
        await original_send(data)

    async def tracked_ack(call_id, name, result):
        order.append("ack")
        await original_ack(call_id, name, result)

    socket.send_json = tracked_send
    session.send_tool_response = tracked_ack

    # Act
    await run_call(socket, session, CallSession("bank_otp"))

    # Assert
    assert order == ["alert", "ack"]


async def test_rejects_a_malformed_alert_without_sending_it():
    # Arrange
    socket = RecordingSocket()
    broken = {k: v for k, v in ALERT_ARGS.items() if k != "do_not_say"}
    session = StubSession([ToolCallEvent("c1", "emit_threat_alert", broken)])

    # Act
    await run_call(socket, session, CallSession("bank_otp"))

    # Assert
    assert socket.alerts() == []
    assert session.tool_responses[0][2] == {"status": "rejected"}


async def test_drops_model_audio_while_monitoring():
    # Monitor mode must stay silent even if the model speaks anyway.
    # Arrange
    socket = RecordingSocket()
    session = StubSession([AudioEvent(pcm=b"\x01\x02" * 100)])

    # Act
    await run_call(socket, session, CallSession("bank_otp"))

    # Assert
    assert socket.bytes_sent == []


async def test_forwards_model_audio_once_stalling():
    # Arrange
    socket = RecordingSocket()
    session = StubSession([AudioEvent(pcm=b"\x01\x02" * 100)])
    state = CallSession("bank_otp")
    state.mode = MODE_STALLER

    # Act
    await run_call(socket, session, state)

    # Assert
    assert len(socket.bytes_sent) == 1


async def test_handoff_pivots_the_session_in_place():
    # Arrange
    socket = RecordingSocket([{"text": json.dumps({"type": "set_mode", "mode": "STALLER"})}])
    session = StubSession([TranscriptEvent("CALLER", "hello")])
    state = CallSession("bank_otp")

    # Act
    await run_call(socket, session, state)

    # Assert: the persona swap happened without reopening a session
    assert len(session.context_updates) == 1
    assert "keep the scammer on the line" in session.context_updates[0]


async def test_reports_an_unknown_mode_rather_than_ignoring_it():
    # A silently dropped mode switch looks exactly like a broken button.
    # Arrange
    socket = RecordingSocket([{"text": json.dumps({"type": "set_mode", "mode": "SLEEP"})}])
    session = StubSession([StatusEvent("IDLE", turn_complete=True)])

    # Act
    await run_call(socket, session, CallSession("bank_otp"))

    # Assert
    assert any("SLEEP" in e for e in socket.errors())


async def test_reports_malformed_control_json():
    # Arrange
    socket = RecordingSocket([{"text": "{not json"}])
    session = StubSession([StatusEvent("IDLE", turn_complete=True)])

    # Act
    await run_call(socket, session, CallSession("bank_otp"))

    # Assert
    assert any("valid JSON" in e for e in socket.errors())


async def test_caller_audio_reaches_the_model():
    # Arrange
    chunk = b"\x00\x01" * 1600
    socket = RecordingSocket([{"bytes": chunk}])
    session = StubSession([StatusEvent("IDLE", turn_complete=True)])

    # Act
    await run_call(socket, session, CallSession("bank_otp"))

    # Assert
    assert session.audio_in == [chunk]


async def test_the_fake_scenario_produces_real_shaped_alerts():
    # Guards the fixtures: a scripted alert must survive the same validation
    # a live one does, or the fake is teaching us the wrong thing.
    # Arrange
    socket = RecordingSocket()
    session = FakeLiveSession("bank_otp")

    # Act
    await asyncio.wait_for(run_call(socket, session, CallSession("bank_otp")), timeout=40)

    # Assert
    alerts = socket.alerts()
    assert len(alerts) == 3
    assert alerts[-1]["severity"] == "CRITICAL"
    assert all(a["do_not_say"] for a in alerts)


@pytest.mark.parametrize("scenario_id", ["bank_otp", "irs_warrant", "utility_shutoff"])
def test_every_scenario_fixture_loads(scenario_id):
    # Arrange / Act
    session = FakeLiveSession(scenario_id)

    # Assert
    assert session._scenario["timeline"]
    assert session._scenario["staller_lines"]
