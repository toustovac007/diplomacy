"""Rule profiles for the complete, offline experimental map bundles.

Geography, source snapshots and SVG previews live under apps.maps.experimental.
No profile is registered in the production catalog, API, seed or frontend.
"""
from dataclasses import dataclass

from .schema import RuleSet

SOURCE_URL = "https://webdiplomacy.net/variants.php"


@dataclass(frozen=True)
class VariantProfile:
    key: str
    name: str
    source_directory: str
    version: str
    players: int
    rules: RuleSet


PROFILES = (
    VariantProfile("ancient_mediterranean", "The Ancient Mediterranean", "AncMed", "1.7", 5,
                   RuleSet(solo_centers=18)),
    VariantProfile("cold_war", "Cold War", "ColdWar", "1", 2,
                   RuleSet(solo_centers=17)),
    VariantProfile("empire4", "Fall of the American Empire IV", "Empire4", "1.7", 10,
                   RuleSet(solo_centers=34)),
    VariantProfile("known_world_901", "Known World 901", "KnownWorld_901", "3.0", 15,
                   RuleSet(solo_centers=55, build_anywhere=True, neutral_armies=True, transform_units=True)),
    VariantProfile("modern2", "Modern Diplomacy II", "Modern2", "II", 10,
                   RuleSet(solo_centers=33, build_anywhere=True)),
)
