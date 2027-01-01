"""Alert validation: these payloads render straight onto a warning card."""

import pytest

from tools import AlertValidationError, normalize_alert

VALID_ALERT = {
    "risk_score": 97,
    "severity": "critical",
    "tactic": "One-Time Passcode Harvesting",
    "caller_claim": "Read back the six digit code.",
    "verification_status": "contradicted",
    "debunk_summary": "Chase never asks for a one-time passcode by phone.",
    "source_url": "https://www.chase.com/security",
    "do_not_say": "Do not read out the code.",
}


def test_normalizes_a_well_formed_alert():
    # Arrange / Act
    result = normalize_alert(VALID_ALERT)

    # Assert
    assert result["severity"] == "CRITICAL"
    assert result["verification_status"] == "CONTRADICTED"
    assert result["risk_score"] == 97


def test_does_not_mutate_the_input():
    # Arrange
    original = dict(VALID_ALERT)

    # Act
    normalize_alert(VALID_ALERT)

    # Assert
    assert VALID_ALERT == original


def test_clamps_a_risk_score_above_one_hundred():
    # Arrange
    args = VALID_ALERT | {"risk_score": 480}

    # Act
    result = normalize_alert(args)

    # Assert
    assert result["risk_score"] == 100


def test_drops_a_source_url_that_is_not_http():
    # Arrange
    args = VALID_ALERT | {"source_url": "javascript:alert(1)"}

    # Act
    result = normalize_alert(args)

    # Assert
    assert result["source_url"] == ""


def test_accepts_an_alert_with_no_source_url():
    # Arrange
    args = {k: v for k, v in VALID_ALERT.items() if k != "source_url"}

    # Act
    result = normalize_alert(args)

    # Assert
    assert result["source_url"] == ""


def test_raises_when_a_required_field_is_missing():
    # Arrange
    args = {k: v for k, v in VALID_ALERT.items() if k != "do_not_say"}

    # Act / Assert
    with pytest.raises(AlertValidationError, match="do_not_say"):
        normalize_alert(args)


def test_raises_on_an_unknown_severity():
    # Arrange
    args = VALID_ALERT | {"severity": "APOCALYPTIC"}

    # Act / Assert
    with pytest.raises(AlertValidationError, match="severity"):
        normalize_alert(args)


def test_raises_when_risk_score_is_not_a_number():
    # Arrange
    args = VALID_ALERT | {"risk_score": "very high"}

    # Act / Assert
    with pytest.raises(AlertValidationError, match="risk_score"):
        normalize_alert(args)
