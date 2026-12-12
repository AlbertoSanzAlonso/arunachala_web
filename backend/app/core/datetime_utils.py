"""Helpers de fecha/hora para formularios admin (Europe/Madrid)."""
from __future__ import annotations

from datetime import datetime
from typing import Optional
from zoneinfo import ZoneInfo

MADRID_TZ = ZoneInfo("Europe/Madrid")


def parse_form_datetime(value: Optional[str]) -> Optional[datetime]:
    """Parse datetimes from multipart forms.

    - Empty → None
    - Aware ISO (e.g. ...Z) → kept as-is
    - Naive (datetime-local) → interpreted as Europe/Madrid wall clock
    """
    if value is None:
        return None
    raw = str(value).strip()
    if not raw:
        return None
    normalized = raw.replace("Z", "+00:00")
    dt = datetime.fromisoformat(normalized)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=MADRID_TZ)
    return dt
