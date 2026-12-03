"""The OpenAPI schema, extended with the live WebSocket's message schemas.

OpenAPI does not describe WebSocket messages, so FastAPI leaves them out. Adding them as
named component schemas makes this document the single source of truth for every type the
frontend exchanges with the backend: its TypeScript types are generated from it.
"""

from typing import Any

from fastapi import FastAPI
from fastapi.openapi.utils import get_openapi
from pydantic import TypeAdapter
from pydantic.json_schema import JsonSchemaMode

from parsell.api.live import LiveServerMessage, WatchInstrumentsMessage

COMPONENT_SCHEMA_REFERENCE_TEMPLATE = "#/components/schemas/{model}"

# The middle element is a type form (a model class or an annotated union), which only
# ``Any`` can express in an annotation today.
_LIVE_MESSAGE_SCHEMAS: tuple[tuple[str, Any, JsonSchemaMode], ...] = (
    ("WatchInstrumentsMessage", WatchInstrumentsMessage, "validation"),
    ("LiveServerMessage", LiveServerMessage, "serialization"),
)
"""Component name, type, and whether the client sends it (validation) or receives it
(serialization)."""


def build_openapi_schema(app: FastAPI) -> dict[str, Any]:
    """Generate the app's OpenAPI document with the live message schemas included."""
    schema = get_openapi(
        title=app.title,
        version=app.version,
        description=app.description,
        routes=app.routes,
    )
    component_schemas: dict[str, Any] = schema.setdefault("components", {}).setdefault(
        "schemas", {}
    )
    for component_name, message_type, schema_mode in _LIVE_MESSAGE_SCHEMAS:
        message_schema = TypeAdapter[Any](message_type).json_schema(
            mode=schema_mode, ref_template=COMPONENT_SCHEMA_REFERENCE_TEMPLATE
        )
        nested_schemas: dict[str, Any] = message_schema.pop("$defs", {})
        for nested_name, nested_schema in nested_schemas.items():
            _add_component_schema(component_schemas, nested_name, nested_schema)
        _add_component_schema(component_schemas, component_name, message_schema)
    return schema


def _add_component_schema(
    component_schemas: dict[str, Any], component_name: str, component_schema: dict[str, Any]
) -> None:
    """Add a component, refusing to silently replace a different one with the same name.

    Models shared by HTTP responses and WebSocket messages (``Quote``, its enums) appear in
    both and must be identical; a mismatch means two models would generate one TypeScript
    type, so fail loudly instead.

    Raises:
        RuntimeError: if a different schema is already registered under ``component_name``.
    """
    existing_schema = component_schemas.get(component_name)
    if existing_schema is not None and existing_schema != component_schema:
        raise RuntimeError(
            f"OpenAPI component {component_name!r} would be defined twice with different "
            "schemas. Rename one of the models."
        )
    component_schemas[component_name] = component_schema
