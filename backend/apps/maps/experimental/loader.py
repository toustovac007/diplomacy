"""Explicit, offline access to prototypes; production catalog remains separate."""
from functools import lru_cache
import hashlib
import json

from apps.maps.definitions.prototypes import PROFILES
from apps.maps.definitions.schema import MapDefinition, RuleSet
from .importer import DATA_ROOT


def variant_directory(key):
    if key not in {profile.key for profile in PROFILES}:
        raise ValueError("Unknown experimental variant.")
    return DATA_ROOT / key


def variant_document(key):
    document = json.loads((variant_directory(key) / "board.json").read_text(encoding="utf-8"))
    if document.get("format_version") != 1:
        raise ValueError("Unsupported variant data format.")
    return document


@lru_cache(maxsize=len(PROFILES))
def load_variant(key):
    document = variant_document(key)
    values = dict(document["map"])
    values["rules"] = RuleSet(**values["rules"])
    board = MapDefinition(**values)
    profile = next(profile for profile in PROFILES if profile.key == key)
    if (board.key != key or board.name != profile.name or board.rules != profile.rules
            or len(board.countries) != profile.players
            or document["provenance"]["variant_version"] != profile.version):
        raise ValueError("Variant data does not match its rule profile.")
    return board


def verify_bundle(key):
    """Verify retained original sources/artwork. Does not read URLs or modify files."""
    directory = variant_directory(key).resolve()
    document = variant_document(key)
    load_variant(key)
    for relative, expected in document["provenance"]["sha256"].items():
        path = (directory / relative).resolve()
        if not path.is_relative_to(directory) or not path.is_file():
            raise ValueError("Invalid bundled source path.")
        if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise ValueError(f"Source checksum mismatch: {relative}.")
    return True
