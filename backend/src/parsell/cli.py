"""The ``parsell`` command-line tool: administrative tasks that do not belong in the web UI."""

import argparse
import json
import sys
from collections.abc import Sequence
from datetime import date
from pathlib import Path

from parsell.app import create_app
from parsell.config import DataMode, Settings
from parsell.market_data.session_calendar import CALENDAR_UPDATE_LEAD_TIME, load_session_calendar


def export_openapi_schema(output_path: Path | None) -> None:
    """Write the API schema, including live WebSocket messages, as JSON.

    The frontend generates its TypeScript types from this file.
    """
    # Fixture mode with frozen prices, ignoring .env: building the schema must not depend on
    # provider keys or on whatever a developer has configured locally.
    app = create_app(
        Settings(
            _env_file=None,  # pyright: ignore[reportCallIssue]  # pydantic-settings init option
            data_mode=DataMode.FIXTURES,
            fixture_tick_interval_seconds=0,
        )
    )
    schema_text = json.dumps(app.openapi(), indent=2, sort_keys=True) + "\n"
    if output_path is None:
        sys.stdout.write(schema_text)
    else:
        output_path.write_text(schema_text, encoding="utf-8", newline="\n")


def check_calendar_coverage(today: date) -> int:
    """Report whether the session calendar's data reaches far enough past ``today``.

    Returns the process exit code: 0 when every market is covered for at least
    ``CALENDAR_UPDATE_LEAD_TIME``, 1 when the yearly update is due. A weekly scheduled CI
    workflow runs this, so the reminder does not depend on anyone opening a pull request,
    and the test suite stays independent of the date it runs on (ADR 0013).
    """
    calendar = load_session_calendar()
    markets_running_out = calendar.markets_needing_calendar_update(today)
    if not markets_running_out:
        sys.stdout.write(
            f"Session calendar data covers at least {CALENDAR_UPDATE_LEAD_TIME.days} days "
            f"past {today} for every market.\n"
        )
        return 0
    for market_name, last_covered_day in sorted(markets_running_out.items()):
        sys.stdout.write(f"{market_name}: data ends on {last_covered_day}.\n")
    sys.stdout.write(
        "The yearly session calendar update is due: add the next published year to "
        "backend/src/parsell/market_data/session_calendar.toml "
        "(procedure: docs/decisions/0013-session-calendar-data.md).\n"
    )
    return 1


def main(arguments: Sequence[str] | None = None) -> int:
    """Entry point for the ``parsell`` command."""
    parser = argparse.ArgumentParser(prog="parsell", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    export_command = commands.add_parser(
        "export-openapi",
        help="Write the API schema (including live WebSocket messages) as JSON.",
    )
    export_command.add_argument(
        "output", nargs="?", type=Path, help="File to write. Prints to stdout when omitted."
    )
    commands.add_parser(
        "check-calendar-coverage",
        help="Exit with 1 when the session calendar data runs out within "
        f"{CALENDAR_UPDATE_LEAD_TIME.days} days.",
    )
    parsed_arguments = parser.parse_args(arguments)
    if parsed_arguments.command == "export-openapi":
        export_openapi_schema(parsed_arguments.output)
    elif parsed_arguments.command == "check-calendar-coverage":
        return check_calendar_coverage(date.today())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
