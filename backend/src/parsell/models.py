"""Shared base class for every model that crosses the API boundary."""

from pydantic import BaseModel, ConfigDict


class ParsellModel(BaseModel):
    """Base for API-facing models.

    - ``frozen``: values are snapshots (a quote at a moment, a board as loaded) and are
      replaced, never mutated, which keeps concurrent code simple.
    - ``json_schema_serialization_defaults_required``: fields with defaults are always
      present in responses, so the generated TypeScript types mark them as required
      instead of optional. Without it, discriminators such as ``type: "snapshot"``
      would become optional and the frontend could not narrow message unions.
    - ``use_attribute_docstrings``: the docstring under a field becomes its description in the
      OpenAPI document, and from there a comment in the generated TypeScript types.
    """

    model_config = ConfigDict(
        frozen=True,
        json_schema_serialization_defaults_required=True,
        use_attribute_docstrings=True,
    )
