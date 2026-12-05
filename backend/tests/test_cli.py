"""The ``parsell`` command-line tool."""

import json
from datetime import date
from pathlib import Path

import pytest

from parsell.cli import check_calendar_coverage, main


def test_export_openapi_writes_the_schema_with_live_messages(tmp_path: Path) -> None:
    output_path = tmp_path / "openapi.json"
    assert main(["export-openapi", str(output_path)]) == 0
    schema = json.loads(output_path.read_text(encoding="utf-8"))
    assert "/api/quotes" in schema["paths"]
    assert "LiveServerMessage" in schema["components"]["schemas"]


# Fixed dates, not today's: the suite must give the same answer on any day it runs, so an
# old commit still passes its own tests (ADR 0013). The bundled data covers Tel Aviv, the
# shorter of the two markets, through 31 December 2027.


def test_calendar_coverage_check_passes_while_the_data_reaches_60_days_ahead(
    capsys: pytest.CaptureFixture[str],
) -> None:
    assert check_calendar_coverage(date(2027, 11, 1)) == 0
    assert "at least 60 days" in capsys.readouterr().out


def test_calendar_coverage_check_fails_and_names_the_market_once_the_update_is_due(
    capsys: pytest.CaptureFixture[str],
) -> None:
    assert check_calendar_coverage(date(2027, 11, 2)) == 1
    output = capsys.readouterr().out
    assert "Tel Aviv Stock Exchange: data ends on 2027-12-31" in output
    assert "US equities" not in output
    assert "session_calendar.toml" in output
