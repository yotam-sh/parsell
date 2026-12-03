"""MIC:TICKER identifiers: the one format used everywhere outside provider adapters."""

import pytest

from parsell.market_data.instruments import is_valid_instrument_id, split_instrument_id


@pytest.mark.parametrize(
    "instrument_id",
    ["XNAS:AAPL", "XNYS:BRK.B", "XTAE:TEVA", "ARCX:SPY", "XNYS:BF-B", "XTAE:1081124"],
)
def test_accepts_well_formed_identifiers(instrument_id: str) -> None:
    assert is_valid_instrument_id(instrument_id)


@pytest.mark.parametrize(
    "instrument_id",
    [
        "AAPL",  # no market code
        "TEVA.TA",  # vendor suffix form, must be translated by an adapter
        "xnas:aapl",  # lowercase
        "XNA:AAPL",  # market code too short
        "XNAS:",  # empty ticker
        "XNAS:.AAPL",  # ticker must start with a letter or digit
        "XNAS:AAPL AAPL",  # whitespace
        "XNAS:" + "A" * 21,  # ticker too long
    ],
)
def test_rejects_malformed_identifiers(instrument_id: str) -> None:
    assert not is_valid_instrument_id(instrument_id)


def test_splits_identifier_into_market_and_ticker() -> None:
    assert split_instrument_id("XNYS:BRK.B") == ("XNYS", "BRK.B")


def test_split_rejects_malformed_identifier() -> None:
    with pytest.raises(ValueError, match="MIC:TICKER"):
        split_instrument_id("TEVA.TA")
