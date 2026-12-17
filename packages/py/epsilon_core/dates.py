from __future__ import annotations

from datetime import date, timedelta


def parse_date(text: str) -> date:
    if len(text) != 10:
        raise ValueError(f"Invalid ISO date: {text}")
    return date.fromisoformat(text)


def shift_days(text: str, days: int) -> str:
    return (parse_date(text) + timedelta(days=days)).isoformat()


def is_weekday(text: str) -> bool:
    return parse_date(text).weekday() < 5
