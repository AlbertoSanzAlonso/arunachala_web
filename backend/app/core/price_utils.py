from typing import Optional

from fastapi import HTTPException

PRICE_PERIODS = {"session", "class", "week", "month", "quarter", "year"}


def normalize_price_period(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    normalized = value.strip().lower()
    if not normalized:
        return None
    if normalized not in PRICE_PERIODS:
        raise HTTPException(
            status_code=422,
            detail=f"price_period must be one of: {', '.join(sorted(PRICE_PERIODS))}",
        )
    return normalized
