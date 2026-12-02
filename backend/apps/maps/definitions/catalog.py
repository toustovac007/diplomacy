"""Versioned production maps. Definitions and geometry have no database dependency."""
from functools import lru_cache
import json
from pathlib import Path

from .prototypes import PROFILES
from .schema import MapDefinition, RuleSet
from .standard import STANDARD_MAP

DATA_ROOT = Path(__file__).resolve().parents[1] / "variants"
MAP_CHOICES = [("standard", STANDARD_MAP.name)] + [(profile.key, profile.name) for profile in PROFILES]

@lru_cache(maxsize=6)
def map_document(key):
    if key not in {profile.key for profile in PROFILES}:
        raise ValueError("Unknown variant map.")
    return json.loads((DATA_ROOT / f"{key}.json").read_text(encoding="utf-8"))


@lru_cache(maxsize=6)
def get_map(key="standard"):
    if key == "standard":
        return STANDARD_MAP
    values = dict(map_document(key)["map"])
    values["rules"] = RuleSet(**values["rules"])
    board = MapDefinition(**values)
    if board.key != key:
        raise ValueError("Map identity mismatch.")
    return board


def available_maps():
    return tuple(get_map(key) for key, _ in MAP_CHOICES)


def map_summary(key):
    board = get_map(key)
    coasts = {}
    for province, coast in board.coasts:
        coasts.setdefault(province, []).append(coast)
    return {"key": key, "name": board.name, "max_players": len(board.countries), "min_players": 2,
            "countries": [{"code": code, "name": name} for code, name in board.countries],
            "coasts": coasts, "initial_year": board.initial_year, "solo_centers": board.rules.solo_centers,
            "build_anywhere": board.rules.build_anywhere, "neutral_armies": board.rules.neutral_armies,
            "transform_units": board.rules.transform_units,
            "premium_creation_required": key != "standard"}
