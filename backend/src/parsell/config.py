"""Runtime configuration from environment variables prefixed ``PARSELL_``.

In development the variables can also live in the repository's ``.env`` file (gitignored).
Every setting is documented in ``.env.example`` at the repository root; keep the two in step.
"""

from enum import StrEnum
from pathlib import Path
from typing import Annotated

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

from parsell.market_data.fixtures.scenarios import FixtureScenario
from parsell.market_data.session_calendar import load_session_calendar

REPOSITORY_ENV_FILE = Path(__file__).resolve().parents[3] / ".env"
"""``<repo>/.env`` when running from a checkout (src/parsell/config.py is three levels below
the repository root). In an installed container this path does not exist and only real
environment variables are used."""


class DataMode(StrEnum):
    """Where market data comes from (ADR 0003)."""

    FIXTURES = "fixtures"
    """Bundled sample data with simulated ticks. Never real prices."""

    LIVE = "live"
    """Real providers through adapters. Arrives with milestone M2."""


class Settings(BaseSettings):
    """All runtime settings. Construct once at startup and pass it down explicitly.

    ``data_mode`` deliberately has no default: an unset mode stops the app at startup instead
    of silently serving sample prices where real ones are expected.
    """

    model_config = SettingsConfigDict(
        env_prefix="PARSELL_",
        env_file=REPOSITORY_ENV_FILE,
        env_file_encoding="utf-8",
        env_ignore_empty=True,
        extra="ignore",
    )

    data_mode: DataMode | None = None

    fixture_scenario: FixtureScenario = FixtureScenario.US_REGULAR
    fixture_tick_interval_seconds: float = Field(default=1.5, ge=0)
    fixture_random_seed: int = 7

    # MICs whose fixture instruments are known (search, profiles) but have no price, as a
    # market without a price source will in live mode (Tel Aviv, ADR 0012). Comma-separated
    # in the environment, for example "XTAE". NoDecode keeps pydantic-settings from reading
    # the value as JSON, so the validator below can split it.
    fixture_markets_without_prices: Annotated[frozenset[str], NoDecode] = frozenset()

    # Free-tier provider keys, evaluated in milestone M1. SecretStr keeps them out of
    # logs and reprs; read them with .get_secret_value() only at the point of use.
    finnhub_api_key: SecretStr | None = None
    twelve_data_api_key: SecretStr | None = None
    tiingo_api_key: SecretStr | None = None

    @field_validator("fixture_markets_without_prices", mode="before")
    @classmethod
    def _split_comma_separated_markets(cls, configured: object) -> object:
        if isinstance(configured, str):
            return frozenset(code.strip().upper() for code in configured.split(",") if code.strip())
        return configured

    @field_validator("fixture_markets_without_prices")
    @classmethod
    def _markets_must_be_in_the_session_calendar(cls, markets: frozenset[str]) -> frozenset[str]:
        """Refuse a typo at startup instead of silently pricing every market."""
        known_markets = load_session_calendar().market_identifier_codes
        unknown_markets = sorted(markets - known_markets)
        if unknown_markets:
            raise ValueError(
                f"Unknown market identifier codes {', '.join(unknown_markets)}. Known: "
                f"{', '.join(sorted(known_markets))}."
            )
        return markets

    def required_data_mode(self) -> DataMode:
        """The configured data mode.

        Raises:
            RuntimeError: when ``PARSELL_DATA_MODE`` is not set.
        """
        if self.data_mode is None:
            raise RuntimeError(
                "PARSELL_DATA_MODE is not set. Use 'fixtures' for development (sample "
                "prices) or 'live' for real providers. See .env.example."
            )
        return self.data_mode
