"""The ``parsell`` command-line tool: administrative tasks that do not belong in the web UI."""

import argparse
import json
import sys
from collections.abc import Sequence
from pathlib import Path

from parsell.app import create_app
from parsell.config import DataMode, Settings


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
    parsed_arguments = parser.parse_args(arguments)
    if parsed_arguments.command == "export-openapi":
        export_openapi_schema(parsed_arguments.output)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
