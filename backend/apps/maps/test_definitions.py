"""Map validation and rule-policy regressions without a database or network."""
import ast
import hashlib
import json
from dataclasses import FrozenInstanceError, replace
from pathlib import Path
from unittest import TestCase

from apps.maps.definitions.catalog import available_maps, get_map
from apps.maps.definitions.prototypes import PROFILES
from apps.maps.definitions.schema import RuleSet
from apps.maps.definitions.standard import STANDARD_MAP, COUNTRIES, PROVINCES, COASTS, EDGES, STARTING_UNITS


class StandardDefinitionTests(TestCase):
    def test_exact_legacy_data_fingerprint(self):
        legacy = dict(COUNTRIES=COUNTRIES, PROVINCES=PROVINCES, COASTS=COASTS,
                      EDGES=EDGES, STARTING_UNITS=STARTING_UNITS)
        encoded = json.dumps(legacy, sort_keys=True, ensure_ascii=False).encode()
        self.assertEqual(hashlib.sha256(encoded).hexdigest(),
                         "0e80feb8e042005f665612bdbddcd6b26a93cb458595b4ad66a53fe5edcd1925")

    def test_existing_standard_inventory_and_setup(self):
        board = STANDARD_MAP
        self.assertEqual((len(board.countries), len(board.provinces), len(board.supply_centers),
                          len(board.coasts), len(board.edges), len(board.starting_units)),
                         (7, 75, 34, 6, 214, 22))
        self.assertEqual((board.initial_year, board.rules.solo_centers), (1901, 18))
        self.assertFalse(board.rules.build_anywhere)
        self.assertFalse(board.rules.neutral_armies)
        self.assertFalse(board.rules.transform_units)
        self.assertEqual(len(board.initial_owners), 22)
        self.assertEqual(board.neutral_centers, frozenset())
        self.assertEqual(set(COUNTRIES), set(board.countries))
        self.assertEqual(set(PROVINCES), set(board.provinces))
        self.assertEqual(set(COASTS), set(board.coasts))
        self.assertEqual(set(EDGES), set(board.edges))
        self.assertEqual({(country, *unit) for country, units in STARTING_UNITS.items() for unit in units},
                         set(board.starting_units))

    def test_every_declared_route_is_reachable_in_both_directions(self):
        for a, b, allowed in STANDARD_MAP.edges:
            origin, _, from_coast = a.partition("/")
            target, _, to_coast = b.partition("/")
            for unit, name in (("A", "army"), ("F", "fleet")):
                if unit not in allowed:
                    continue
                with self.subTest(a=a, b=b, unit=unit):
                    self.assertTrue(STANDARD_MAP.can_move(name, origin, target,
                        from_coast=from_coast or None, to_coast=to_coast or None))
                    self.assertTrue(STANDARD_MAP.can_move(name, target, origin,
                        from_coast=to_coast or None, to_coast=from_coast or None))

    def test_coasts_do_not_teleport_and_armies_do_not_enter_seas(self):
        board = STANDARD_MAP
        for origin, target in (("BLA", "AEG"), ("BAL", "SKA"), ("MAR", "PAR")):
            self.assertFalse(board.can_move("fleet", origin, target))
        self.assertTrue(board.can_move("fleet", "GAS", "SPA", to_coast="nc"))
        self.assertFalse(board.can_move("fleet", "GAS", "SPA", to_coast="sc"))
        self.assertFalse(board.can_move("fleet", "GAS", "SPA"))
        self.assertFalse(board.can_move("fleet", "SPA", "GAS"))
        self.assertTrue(board.can_move("fleet", "SPA", "GAS", from_coast="nc"))
        self.assertFalse(board.can_move("army", "LON", "NTH"))
        self.assertFalse(board.can_move("army", "GAS", "SPA", to_coast="nc"))
        self.assertFalse(board.can_move("fleet", "LON", "NTH", from_coast="nc"))
        self.assertFalse(board.can_move("army", "PAR", "PAR"))
        self.assertFalse(board.can_move("unknown", "PAR", "BUR"))
        self.assertFalse(board.can_move("army", "MISSING", "PAR"))

    def test_definition_is_immutable_including_nested_sequences(self):
        with self.assertRaises(FrozenInstanceError):
            STANDARD_MAP.key = "changed"
        rows = [list(row) for row in STANDARD_MAP.provinces]
        board = replace(STANDARD_MAP, provinces=rows)
        rows[0][1] = "Changed outside the definition"
        self.assertEqual(board.provinces, STANDARD_MAP.provinces)

    def test_rejects_bad_metadata_and_geography(self):
        invalid = (
            {"initial_year": 0}, {"provinces": STANDARD_MAP.provinces[:-1]},
            {"countries": STANDARD_MAP.countries + (STANDARD_MAP.countries[0],)},
            {"provinces": STANDARD_MAP.provinces + (STANDARD_MAP.provinces[0],)},
            {"coasts": STANDARD_MAP.coasts + (("PAR", "nc"),)},
            {"coasts": STANDARD_MAP.coasts[:-1]},
            {"edges": STANDARD_MAP.edges + (("PAR", "PAR", "A"),)},
            {"edges": STANDARD_MAP.edges + (("PAR", "NTH", "A"),)},
            {"edges": STANDARD_MAP.edges + (("PAR", "BRE", "F"),)},
            {"edges": STANDARD_MAP.edges + (("SPA", "GAS", "F"),)},
            {"edges": STANDARD_MAP.edges + (STANDARD_MAP.edges[0],)},
            {"edges": STANDARD_MAP.edges + (("PAR", "BUR", "unknown"),)},
            {"rules": RuleSet(solo_centers=35)},
            {"initial_owners": (("PAR", "MISSING"),)},
            {"initial_owners": (("NTH", "ENG"),)},
            {"starting_units": STANDARD_MAP.starting_units + (("FRA", "army", "PAR", None),)},
            {"starting_units": (("FRA", "fleet", "PAR", None),)},
            {"starting_units": (("RUS", "fleet", "STP", None),)},
            {"starting_units": (("FRA", "army", "NTH", None),)},
            {"starting_units": ((None, "army", "SER", None),)},
        )
        for values in invalid:
            with self.subTest(values=values), self.assertRaises(ValueError):
                replace(STANDARD_MAP, **values)

    def test_neutral_armies_are_explicit_and_unowned(self):
        board = replace(STANDARD_MAP, rules=RuleSet(18, neutral_armies=True),
                        starting_units=STANDARD_MAP.starting_units + ((None, "army", "SER", None),))
        self.assertEqual(board.neutral_centers, {"SER"})
        with self.assertRaises(ValueError):
            replace(board, starting_units=board.starting_units + ((None, "fleet", "TUN", None),))
        with self.assertRaises(ValueError):
            replace(board, starting_units=((None, "army", "PAR", None),))

    def test_build_anywhere_maps_can_describe_starts_without_home_centers(self):
        provinces = tuple((*row[:4], None) for row in STANDARD_MAP.provinces)
        board = replace(STANDARD_MAP, provinces=provinces, rules=RuleSet(18, build_anywhere=True))
        self.assertEqual(board.initial_owners, STANDARD_MAP.initial_owners)
        self.assertEqual(board.starting_units, STANDARD_MAP.starting_units)


class VariantRuleProfileTests(TestCase):
    def test_known_world_red_sea_coasts(self):
        board = get_map("known_world_901")
        for unit in ("army", "fleet"):
            self.assertFalse(board.can_move(unit, "AL_QATTA_I", "MECCA"))
            self.assertTrue(board.can_move(unit, "ALEXANDRIA", "MECCA"))
        for coast in ("ALEXANDRIA", "AL_QATTA_I", "MECCA"):
            self.assertTrue(board.can_move("fleet", coast, "NORTH_RED_SEA"))
            self.assertFalse(board.can_move("army", coast, "NORTH_RED_SEA"))
        self.assertFalse(board.can_move("fleet", "EGYPTIAN_SEA", "NORTH_RED_SEA"))

    def test_cold_war_malacca_strait(self):
        board = get_map("cold_war")
        for unit in ("army", "fleet"):
            self.assertFalse(board.can_move(unit, "SOUTH_EAST_ASIA", "INDONESIA"))
        for island in ("PHILIPPINES", "AUSTRALIA"):
            self.assertTrue(board.can_move("army", island, "INDONESIA"))
        self.assertTrue(board.can_move("fleet", "SOUTH_CHINA_SEA", "BAY_OF_BENGAL"))
        for sea in ("SOUTH_CHINA_SEA", "BAY_OF_BENGAL"):
            for shore in ("SOUTH_EAST_ASIA", "INDONESIA"):
                self.assertTrue(board.can_move("fleet", sea, shore))

    def test_requested_profiles_match_source_player_counts_and_victory_thresholds(self):
        self.assertEqual({profile.key: (profile.players, profile.rules.solo_centers) for profile in PROFILES}, {
            "ancient_mediterranean": (5, 18), "cold_war": (2, 17), "empire4": (10, 34),
            "known_world_901": (15, 55), "modern2": (10, 33),
        })

    def test_production_catalog_contains_only_the_five_prepared_variants_and_standard(self):
        self.assertEqual({board.key for board in available_maps()}, {"standard"} | {profile.key for profile in PROFILES})
        self.assertIs(get_map(), STANDARD_MAP)
        for profile in PROFILES:
            with self.subTest(profile=profile.key):
                self.assertEqual(get_map(profile.key).rules, profile.rules)
                self.assertEqual(len(get_map(profile.key).countries), profile.players)
        with self.assertRaises(ValueError):
            get_map("../../not-a-map")

    def test_original_and_build_anywhere_rules_are_separate(self):
        for profile in PROFILES:
            with self.subTest(profile=profile.key):
                self.assertTrue(profile.rules.can_build_at("owner", "owner"))
                self.assertEqual(profile.rules.can_build_at("owner", "other"),
                                 profile.key in {"known_world_901", "modern2"})
                self.assertEqual(profile.rules.can_build_at("owner", None), profile.rules.build_anywhere)
                self.assertFalse(profile.rules.can_build_at(None, None))

    def test_baleares_and_all_other_land_provinces_cannot_convoy(self):
        rules = PROFILES[0].rules
        self.assertTrue(rules.can_convoy_from("sea"))
        self.assertFalse(rules.can_convoy_from("coastal"))
        self.assertFalse(rules.can_convoy_from("inland"))

    def test_known_world_transform_requires_an_unattacked_coastal_center(self):
        for profile in PROFILES:
            for origin, target in (("army", "fleet"), ("fleet", "army")):
                args = dict(terrain="coastal", supply_center=True, unit_type=origin, target_type=target, attacked=False)
                self.assertEqual(profile.rules.can_transform(**args), profile.key == "known_world_901")
                for changes in ({"attacked": True}, {"terrain": "inland"}, {"terrain": "sea"},
                                {"supply_center": False}, {"target_type": origin}, {"target_type": "unknown"}):
                    self.assertFalse(profile.rules.can_transform(**(args | changes)))

    def test_neutral_armies_rebuild_only_in_empty_unowned_original_centers(self):
        for profile in PROFILES:
            for occupied in (False, True):
                for owned in (False, True):
                    for original_neutral_center in (False, True):
                        result = profile.rules.should_rebuild_neutral(occupied=occupied, owned=owned,
                            original_neutral_center=original_neutral_center)
                        self.assertEqual(result, profile.key == "known_world_901"
                            and original_neutral_center and not owned and not occupied)

    def test_invalid_rule_parameters_are_rejected(self):
        for value in (0, -1, True, 18.5, "18"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                RuleSet(value)
        with self.assertRaises(ValueError):
            RuleSet(18, build_anywhere="false")

    def test_definitions_have_no_orm_or_api_imports(self):
        directory = Path(__file__).with_name("definitions")
        for path in directory.glob("*.py"):
            tree = ast.parse(path.read_text(encoding="utf-8"))
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    modules = [alias.name for alias in node.names]
                elif isinstance(node, ast.ImportFrom):
                    modules = [node.module or ""]
                else:
                    continue
                self.assertFalse(any(name.startswith(("django", "rest_framework")) or name.endswith(".models")
                                     for name in modules), str(path))
