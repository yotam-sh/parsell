"""The OpenAPI document is the frontend's type source, so its shape is part of the contract."""

import pytest
from fastapi.testclient import TestClient

from parsell.api.openapi import _add_component_schema  # pyright: ignore[reportPrivateUsage]


def test_schema_includes_live_websocket_messages(client: TestClient) -> None:
    schemas = client.get("/api/openapi.json").json()["components"]["schemas"]
    for component_name in (
        "WatchInstrumentsMessage",
        "LiveServerMessage",
        "QuoteSnapshotMessage",
        "QuoteUpdatesMessage",
        "LiveErrorMessage",
    ):
        assert component_name in schemas


def test_server_message_union_is_discriminated_by_type(client: TestClient) -> None:
    schemas = client.get("/api/openapi.json").json()["components"]["schemas"]
    assert schemas["LiveServerMessage"]["discriminator"]["propertyName"] == "type"


def test_response_fields_with_defaults_are_required(client: TestClient) -> None:
    """Generated TypeScript must not mark always-present fields as optional."""
    schemas = client.get("/api/openapi.json").json()["components"]["schemas"]
    assert "type" in schemas["QuoteSnapshotMessage"]["required"]
    assert "change_percent" in schemas["Quote"]["required"]


def test_conflicting_component_definitions_fail_loudly() -> None:
    component_schemas: dict[str, object] = {"Quote": {"type": "object", "title": "Quote"}}
    with pytest.raises(RuntimeError, match="defined twice"):
        _add_component_schema(component_schemas, "Quote", {"type": "string"})  # type: ignore[arg-type]


def test_field_docstrings_become_schema_descriptions(client: TestClient) -> None:
    quote_properties = client.get("/api/openapi.json").json()["components"]["schemas"]["Quote"][
        "properties"
    ]
    assert "major currency units" in quote_properties["last_price"]["description"]


def test_change_window_and_unpriced_instruments_are_required(client: TestClient) -> None:
    """The frontend words every change from ``change_window`` and keeps unpriced tiles, so
    neither may be optional in its generated types."""
    schemas = client.get("/api/openapi.json").json()["components"]["schemas"]
    assert "change_window" in schemas["Quote"]["required"]
    assert set(schemas["ChangeWindow"]["enum"]) == {"regular_session", "since_regular_close"}
    snapshot_schema = schemas["QuoteSnapshotMessage"]
    assert {"quotes", "unpriced_instrument_ids", "unknown_instrument_ids"} <= set(
        snapshot_schema["required"]
    )
