from datetime import datetime
from zoneinfo import ZoneInfo

from app.core.datetime_utils import parse_form_datetime

MADRID = ZoneInfo("Europe/Madrid")


def test_empty_values():
    assert parse_form_datetime(None) is None
    assert parse_form_datetime("") is None
    assert parse_form_datetime("   ") is None


def test_naive_datetime_local_is_madrid():
    dt = parse_form_datetime("2026-12-20T19:00")
    assert dt is not None
    assert dt.tzinfo is not None
    assert dt.astimezone(MADRID).hour == 19
    assert dt.astimezone(MADRID).minute == 0


def test_aware_iso_utc_is_preserved():
    dt = parse_form_datetime("2026-12-20T18:00:00.000Z")
    assert dt is not None
    assert dt.astimezone(MADRID).hour == 19  # winter CET = UTC+1


def test_invalid_raises():
    try:
        parse_form_datetime("no-es-fecha")
        assert False, "expected ValueError"
    except ValueError:
        pass
