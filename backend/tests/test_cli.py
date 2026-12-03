"""The ``parsell`` command-line tool."""

import json
from pathlib import Path

from parsell.cli import main


def test_export_openapi_writes_the_schema_with_live_messages(tmp_path: Path) -> None:
    output_path = tmp_path / "openapi.json"
    assert main(["export-openapi", str(output_path)]) == 0
    schema = json.loads(output_path.read_text(encoding="utf-8"))
    assert "/api/quotes" in schema["paths"]
    assert "LiveServerMessage" in schema["components"]["schemas"]
