"""Production allowlist. Experimental definitions cannot be selected here."""
from .standard import STANDARD_MAP


def get_map(key="standard"):
    if key != STANDARD_MAP.key:
        raise ValueError("This map is not enabled for games.")
    return STANDARD_MAP


def available_maps():
    return (STANDARD_MAP,)
