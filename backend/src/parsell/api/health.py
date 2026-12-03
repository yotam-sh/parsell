"""Health endpoint, used by the container health check and by the frontend.

It reports the data mode so the frontend can show a clear "sample data" notice whenever
prices come from fixtures: fake prices must never pass for real ones.
"""

from typing import Literal

from fastapi import APIRouter

from parsell import __version__
from parsell.api.dependencies import SettingsDependency
from parsell.config import DataMode
from parsell.models import ParsellModel

router = APIRouter(prefix="/api", tags=["health"])


class HealthStatus(ParsellModel):
    status: Literal["ok"]
    version: str
    data_mode: DataMode


@router.get("/health")
async def read_health(settings: SettingsDependency) -> HealthStatus:
    """Report that the app is up, its version, and where its market data comes from."""
    return HealthStatus(status="ok", version=__version__, data_mode=settings.required_data_mode())
