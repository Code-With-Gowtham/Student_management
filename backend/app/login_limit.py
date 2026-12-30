"""Slows down password guessing: five wrong passwords block that username for a while.

Counts are kept in memory, so they reset on restart and are not shared between server processes.
"""
import math
import time

MAX_FAILURES = 5
WINDOW_SECONDS = 15 * 60

_failures: dict[tuple[str, str], list[float]] = {}


def _recent(key):
    recent = [moment for moment in _failures.get(key, []) if time.monotonic() - moment < WINDOW_SECONDS]
    if recent:
        _failures[key] = recent
    else:
        _failures.pop(key, None)
    return recent


def minutes_blocked(username: str, address: str) -> int:
    """0 when sign-in is allowed, otherwise how many minutes are left to wait."""
    recent = _recent((username.lower(), address))
    if len(recent) < MAX_FAILURES:
        return 0
    return max(1, math.ceil((WINDOW_SECONDS - (time.monotonic() - recent[-MAX_FAILURES])) / 60))


def record_failure(username: str, address: str):
    if len(_failures) > 10_000:  # drop expired entries so made-up usernames cannot fill the memory
        for key in list(_failures):
            _recent(key)
    _failures.setdefault((username.lower(), address), []).append(time.monotonic())


def clear(username: str, address: str):
    _failures.pop((username.lower(), address), None)
