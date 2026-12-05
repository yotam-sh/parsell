"""Startup configuration: the data mode must be explicit, and secrets must stay secret."""

import logging

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from parsell.app import FIXTURE_MODE_WARNING, create_app
from parsell.config import DataMode, Settings
from tests.support import make_test_settings


def test_unset_data_mode_stops_the_app_at_startup(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("PARSELL_DATA_MODE", raising=False)
    settings = Settings(_env_file=None)  # pyright: ignore[reportCallIssue]
    with pytest.raises(RuntimeError, match="PARSELL_DATA_MODE is not set"):
        create_app(settings)


def test_live_mode_is_not_available_yet() -> None:
    settings = Settings(_env_file=None, data_mode=DataMode.LIVE)  # pyright: ignore[reportCallIssue]
    with pytest.raises(NotImplementedError, match="M2"):
        create_app(settings)


def test_fixture_mode_logs_a_warning_at_startup(caplog: pytest.LogCaptureFixture) -> None:
    with (
        caplog.at_level(logging.WARNING, logger="parsell"),
        TestClient(create_app(make_test_settings())),
    ):
        pass
    assert FIXTURE_MODE_WARNING in caplog.messages


def test_empty_environment_values_count_as_unset(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PARSELL_FINNHUB_API_KEY", "")
    settings = Settings(_env_file=None)  # pyright: ignore[reportCallIssue]
    assert settings.finnhub_api_key is None


def test_api_keys_never_appear_in_reprs_or_dumps(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PARSELL_FINNHUB_API_KEY", "sample-secret-value")
    settings = Settings(_env_file=None)  # pyright: ignore[reportCallIssue]
    assert settings.finnhub_api_key is not None
    assert settings.finnhub_api_key.get_secret_value() == "sample-secret-value"
    for rendering in (repr(settings), str(settings.model_dump()), settings.model_dump_json()):
        assert "sample-secret-value" not in rendering


def test_markets_without_prices_are_read_comma_separated(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PARSELL_FIXTURE_MARKETS_WITHOUT_PRICES", "XTAE, xnas,")
    settings = Settings(_env_file=None)  # pyright: ignore[reportCallIssue]
    assert settings.fixture_markets_without_prices == frozenset({"XTAE", "XNAS"})


def test_every_market_is_priced_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("PARSELL_FIXTURE_MARKETS_WITHOUT_PRICES", raising=False)
    settings = Settings(_env_file=None)  # pyright: ignore[reportCallIssue]
    assert settings.fixture_markets_without_prices == frozenset()


def test_unknown_market_without_prices_stops_the_app_at_startup(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A typo must not silently leave every market priced. OOTC is a real MIC the session
    calendar deliberately does not know (market-sessions.md)."""
    monkeypatch.setenv("PARSELL_FIXTURE_MARKETS_WITHOUT_PRICES", "XTAE,OOTC")
    with pytest.raises(ValidationError, match="Unknown market identifier codes OOTC"):
        Settings(_env_file=None)  # pyright: ignore[reportCallIssue]
