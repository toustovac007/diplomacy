"""Offline regressions against the actual, pinned variant bundles; no DB/network."""
from collections import Counter, defaultdict
from pathlib import Path
from unittest import TestCase
import xml.etree.ElementTree as ET

from apps.maps.definitions.catalog import available_maps, get_map
from apps.maps.definitions.prototypes import PROFILES
from apps.maps.definitions.standard import STANDARD_MAP
from .importer import assignment, installed_name, normalize, png_size
from .loader import load_variant, variant_directory, variant_document, verify_bundle
from .policies import (MapUnit, initial_units, can_build, can_place, transform,
                       remove_dislodged_neutrals, rebuild_neutrals, neutral_rebuild_locations)
from .render import pixel_regions

INVENTORY = {
    # players, provinces, centers, coasts, undirected edges, units, neutral armies, initial year
    "ancient_mediterranean": (5, 79, 34, 0, 222, 15, 0, 1),
    "cold_war": (2, 90, 27, 14, 277, 12, 0, 1960),
    "empire4": (10, 161, 58, 16, 493, 30, 0, 1999),
    "known_world_901": (15, 269, 109, 12, 815, 109, 49, 901),
    "modern2": (10, 141, 64, 2, 405, 38, 0, 1994),
}


def province(board, name):
    return next(row[0] for row in board.provinces if row[1] == name)


def move(board, kind, origin, target, *, origin_coast=None, target_coast=None):
    return board.can_move(kind, province(board, origin), province(board, target),
                          from_coast=origin_coast, to_coast=target_coast)


class BundleTests(TestCase):
    def test_all_five_complete_inventories(self):
        self.assertEqual(set(INVENTORY), {profile.key for profile in PROFILES})
        for key, expected in INVENTORY.items():
            with self.subTest(key=key):
                board = load_variant(key)
                self.assertEqual((len(board.countries), len(board.provinces), len(board.supply_centers),
                    len(board.coasts), len(board.edges), len(board.starting_units), len(board.neutral_centers),
                    board.initial_year), expected)

    def test_original_sources_and_artwork_have_valid_checksums_and_revision(self):
        for key in INVENTORY:
            with self.subTest(key=key):
                self.assertTrue(verify_bundle(key))
                doc = variant_document(key)
                expected_revision = ("72c81f0dd73bedccc11f13a750dfcc62f580549a" if key == "known_world_901"
                                     else "25fdcc7068510cef7e0a1ed4f3c9baaf9c86ba58")
                self.assertEqual(doc["provenance"]["revision"], expected_revision)
                self.assertEqual(doc["provenance"]["license"], "AGPL-3.0-or-later")
                self.assertIn("GNU AFFERO GENERAL PUBLIC LICENSE",
                    (variant_directory(key) / "AGPL-3.0.txt").read_text(encoding="utf-8"))
                self.assertEqual(list(png_size(variant_directory(key) / "upstream/resources/map.png")),
                                 doc["geometry"]["map_size"])

    def test_bundles_reproduce_exactly_from_retained_php_literals_without_execution(self):
        for profile in PROFILES:
            with self.subTest(key=profile.key):
                original = variant_directory(profile.key) / "upstream"
                texts = [(original / path).read_text(encoding="utf-8-sig") for path in
                    ("variant.php", "install.php", "classes/adjudicatorPreGame.php")]
                board, geometry = normalize(profile, *texts)
                self.assertEqual(board, load_variant(profile.key))
                document = variant_document(profile.key)
                for field, value in geometry.items():
                    self.assertEqual(value, document["geometry"][field], field)

    def test_every_map_has_a_connected_graph_without_decorative_isolates(self):
        for key in INVENTORY:
            with self.subTest(key=key):
                board, adjacency = load_variant(key), defaultdict(set)
                for a, b, _ in board.edges:
                    a, b = a.split("/")[0], b.split("/")[0]
                    adjacency[a].add(b)
                    adjacency[b].add(a)
                self.assertEqual(set(adjacency), board.province_codes)
                reached, queue = set(), [next(iter(board.province_codes))]
                while queue:
                    code = queue.pop()
                    if code in reached:
                        continue
                    reached.add(code)
                    queue.extend(adjacency[code] - reached)
                self.assertEqual(reached, board.province_codes)

    def test_every_actual_route_and_coast_is_traversable_in_both_directions(self):
        for key in INVENTORY:
            board = load_variant(key)
            for a, b, allowed in board.edges:
                origin, _, from_coast = a.partition("/")
                target, _, to_coast = b.partition("/")
                for unit, name in (("A", "army"), ("F", "fleet")):
                    if unit in allowed:
                        with self.subTest(key=key, route=(a, b), kind=name):
                            self.assertTrue(board.can_move(name, origin, target,
                                from_coast=from_coast or None, to_coast=to_coast or None))
                            self.assertTrue(board.can_move(name, target, origin,
                                from_coast=to_coast or None, to_coast=from_coast or None))

    def test_starts_ownership_and_all_large_map_positions_are_valid(self):
        for key in INVENTORY:
            board, doc = load_variant(key), variant_document(key)
            positions, (width, height) = doc["geometry"]["positions"], doc["geometry"]["map_size"]
            self.assertEqual(set(positions), board.province_codes | {f"{p}/{c}" for p, c in board.coasts})
            for code, (x, y, _, _) in positions.items():
                self.assertTrue(0 <= x < width and 0 <= y < height, (key, code))
            for unit in initial_units(board):
                self.assertTrue(can_place(board, unit.unit_type, unit.province, unit.coast))
                self.assertIn(unit.province, board.supply_centers)
                self.assertEqual(dict(board.initial_owners).get(unit.province), unit.country)
            self.assertEqual(len(board.starting_units), len({unit[2] for unit in board.starting_units}))

    def test_svg_previews_are_complete_and_self_contained(self):
        ns = {"s": "http://www.w3.org/2000/svg"}
        for key in INVENTORY:
            with self.subTest(key=key):
                board = load_variant(key)
                svg = ET.parse(variant_directory(key) / "initial.svg").getroot()
                self.assertEqual(svg.tag, "{http://www.w3.org/2000/svg}svg")
                self.assertEqual(list(map(int, svg.attrib["viewBox"].split()[2:])),
                                 variant_document(key)["geometry"]["map_size"])
                self.assertFalse(svg.findall(".//s:script", ns))
                self.assertFalse(svg.findall(".//s:foreignObject", ns))
                self.assertTrue(all(node.attrib["href"].startswith("data:image/png;base64,")
                                    for node in svg.findall(".//s:image", ns)))
                land = svg.find("s:g[@id='land-regions']", ns)
                self.assertEqual({node.attrib["data-province"] for node in land if "data-province" in node.attrib},
                                 {code for code, _, terrain, _, _ in board.provinces if terrain != "sea"})
                markers = svg.find("s:g[@id='initial-units']", ns)
                self.assertEqual(len(markers), len(board.starting_units))
                self.assertEqual(sum(node.attrib["data-country"] == "neutral" for node in markers),
                                 len(board.neutral_centers))

    def test_runtime_definitions_match_source_bundles_and_source_artwork_stays_out_of_docker(self):
        for key in INVENTORY:
            original, production = load_variant(key), get_map(key)
            def location(value):
                province, slash, coast = value.partition("/")
                return province.upper() + (slash + coast if slash else "")
            self.assertEqual(production.province_codes, {code.upper() for code in original.province_codes})
            self.assertEqual(production.rules, original.rules)
            self.assertEqual(production.edges, tuple((location(a), location(b), units) for a, b, units in original.edges))
            self.assertEqual(production.starting_units, tuple((country.upper() if country else None, kind, code.upper(), coast)
                for country, kind, code, coast in original.starting_units))
            self.assertEqual(production.initial_owners, tuple((code.upper(), country.upper()) for code, country in original.initial_owners))
        self.assertEqual({board.key for board in available_maps()}, set(INVENTORY) | {STANDARD_MAP.key})
        dockerignore = Path(__file__).resolve().parents[3] / ".dockerignore"
        self.assertIn("apps/maps/experimental", dockerignore.read_text(encoding="utf-8").splitlines())
        self.assertFalse((Path(__file__).resolve().parents[4] / "frontend/public/maps/ancient_mediterranean.svg").exists())

    def test_unknown_paths_do_not_access_any_bundle(self):
        for key in ("../standard", "standard", "", "AncMed", "../../.env"):
            with self.subTest(key=key), self.assertRaises(ValueError):
                load_variant(key)


class ImporterTests(TestCase):
    def test_reads_nested_literal_arrays_comments_and_quoted_parentheses(self):
        text = "$units = array(/* data */'Rome' => array('Roma' => 'Army', 'City (East Coast)' => 'Fleet'),);"
        self.assertEqual(assignment(text, "units"), {"Rome": {"Roma": "Army", "City (East Coast)": "Fleet"}})
        self.assertEqual(assignment("$x = array(1, // next\n 2, -3);", "x"), [1, 2, -3])

    def test_rejects_expressions_interpolation_duplicate_keys_and_truncation(self):
        for value in ("system('not executed')", "$other", '"${secret}"', "array('x' => 1, 'x' => 2)",
                      "array(1, 'x' => 2)", "array('truncated'", "1 + 2"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                assignment(f"$x = {value};", "x")
        with self.assertRaises(ValueError):
            assignment("$x = 1; $x = 2;", "x")

    def test_storage_escaped_names_match_the_played_map(self):
        self.assertEqual(installed_name("Chang\\'an"), "Chang'an")
        board = load_variant("known_world_901")
        self.assertIn("Chang'an", {row[1] for row in board.provinces})
        self.assertIn("Al-Qatta'i", {row[1] for row in board.provinces})
        self.assertFalse(any("\\" in row[1] for row in board.provinces))

    def test_known_world_legend_is_retained_but_not_a_playable_province(self):
        board, doc = load_variant("known_world_901"), variant_document("known_world_901")
        self.assertEqual(doc["geometry"]["raw_territories"], 297)
        self.assertEqual(len(doc["geometry"]["decorations"]), 16)
        self.assertIn("Axum", {row[1] for row in board.provinces})
        self.assertNotIn("axum", {row[1] for row in board.provinces})
        self.assertNotIn("neutral", {row[1] for row in board.provinces})

    def test_pixel_region_tracing_preserves_exact_coverage(self):
        class Pixels:
            size = (4, 3)
            def getdata(self):
                return iter(("a", "a", ".", "b", "a", "a", ".", "b", ".", "a", "a", "."))
        result = pixel_regions(Pixels(), {"a": "land-a", "b": "land-b"})
        coverage = defaultdict(set)
        for region, rectangles in result.items():
            for x, y, width, height in rectangles:
                for row in range(y, y + height):
                    for column in range(x, x + width):
                        self.assertNotIn((column, row), coverage[region])
                        coverage[region].add((column, row))
        self.assertEqual(coverage["land-a"], {(0, 0), (1, 0), (0, 1), (1, 1), (1, 2), (2, 2)})
        self.assertEqual(coverage["land-b"], {(3, 0), (3, 1)})


class GeographyTests(TestCase):
    def test_ancient_med_baleares_convoys_and_straits(self):
        board = load_variant("ancient_mediterranean")
        self.assertTrue(move(board, "fleet", "Tarraconensis", "Baleares"))
        self.assertFalse(move(board, "army", "Tarraconensis", "Baleares"))
        self.assertFalse(board.rules.can_convoy_from(next(row[2] for row in board.provinces if row[1] == "Baleares")))
        for kind in ("army", "fleet"):
            self.assertTrue(move(board, kind, "Neapolis", "Sicilia"))
            self.assertTrue(move(board, kind, "Saguntum", "Mauretania"))

    def test_ancient_med_initial_fleets_match_original_setup(self):
        board = load_variant("ancient_mediterranean")
        fleets = {country: code for country, kind, code, _ in board.starting_units if kind == "fleet"}
        self.assertEqual(fleets, {"carthage": "thapsus", "egypt": "alexandria", "greece": "sparta",
                                  "persia": "sidon", "rome": "neapolis"})

    def test_cold_war_land_bridges_and_northern_borders(self):
        board = load_variant("cold_war")
        self.assertTrue(move(board, "army", "Indonesia", "Philippines"))
        self.assertTrue(move(board, "army", "Indonesia", "Australia"))
        self.assertTrue(move(board, "fleet", "North Sea", "Sweden"))
        self.assertFalse(move(board, "army", "West Canada", "Greenland"))
        for coast in ("wc", "nc"):
            self.assertFalse(move(board, "fleet", "West Canada", "Greenland", origin_coast=coast))

    def test_cold_war_canals_and_separate_coasts(self):
        board = load_variant("cold_war")
        for a, b in (("Panama", "East Pacific"), ("Panama", "Caribbean Sea"),
                     ("Egypt", "East Mediterranean"), ("Egypt", "Red Sea")):
            self.assertTrue(move(board, "fleet", a, b), (a, b))
        self.assertTrue(move(board, "fleet", "Paris", "East Atlantic", origin_coast="nc"))
        self.assertFalse(move(board, "fleet", "Paris", "East Atlantic", origin_coast="sc"))
        self.assertFalse(move(board, "fleet", "Paris", "East Atlantic"))
        self.assertIn(("ussr", "fleet", "leningrad", "sc"), board.starting_units)

    def test_cold_war_four_original_neutral_centers(self):
        board = load_variant("cold_war")
        for name in ("Toronto", "Alaska", "Iran", "Japan"):
            code = province(board, name)
            self.assertIn(code, board.supply_centers)
            self.assertNotIn(code, dict(board.initial_owners))
            self.assertFalse(any(unit[2] == code for unit in board.starting_units))

    def test_empire_only_michigan_huron_have_a_direct_lake_connection(self):
        board = load_variant("empire4")
        self.assertTrue(move(board, "fleet", "Lake Michigan", "Lake Huron"))
        lakes = [row[1] for row in board.provinces if row[1].startswith("Lake ")]
        for a in lakes:
            for b in lakes:
                if a != b and {a, b} != {"Lake Michigan", "Lake Huron"}:
                    self.assertFalse(move(board, "fleet", a, b), (a, b))

    def test_empire_rivers_allow_fleets_and_do_not_block_armies(self):
        board = load_variant("empire4")
        for a, b in (("Tennessee", "Kentucky"), ("Tennessee", "Missouri"), ("Tennessee", "Arkansas"),
                     ("Tennessee", "Deep South"), ("Beauce", "Montreal"), ("Montreal", "Ontario"),
                     ("Beauce", "Gaspesie")):
            for kind in ("army", "fleet"):
                self.assertTrue(move(board, kind, a, b), (kind, a, b))

    def test_empire_bridges_do_not_interrupt_crossing_sea_routes(self):
        board = load_variant("empire4")
        for kind in ("army", "fleet"):
            self.assertTrue(move(board, kind, "Ungava", "Nunavut"))
            self.assertTrue(move(board, kind, "Michigan", "Upper Peninsula"))
        self.assertTrue(move(board, "fleet", "Hudson Bay", "Sea of Labrador"))
        self.assertTrue(move(board, "fleet", "Lake Michigan", "Lake Huron"))
        self.assertTrue(move(board, "fleet", "Panama", "Gulf of Panama"))
        self.assertTrue(move(board, "fleet", "Panama", "South Caribbean Sea"))
        self.assertIn(("peru", "fleet", "cali", "nc"), board.starting_units)

    def test_modern_canals_and_only_path_into_caspian_sea(self):
        board = load_variant("modern2")
        for a, b in (("Cairo", "Red Sea"), ("Cairo", "Eastern Mediterranean"),
                     ("Hamburg", "Bhm. Sea"), ("Hamburg", "Heligoland Bight"),
                     ("Istanbul", "Aegean Sea"), ("Istanbul", "Western Black Sea"),
                     ("Rostov", "Volga"), ("Volga", "Caspian Sea")):
            self.assertTrue(move(board, "fleet", a, b), (a, b))
        self.assertTrue(move(board, "army", "Rostov", "Volga"))
        self.assertFalse(move(board, "fleet", "Eastern Black Sea", "Caspian Sea"))

    def test_modern_home_free_setup_gibraltar_and_russian_five_units(self):
        board = load_variant("modern2")
        self.assertTrue(all(row[4] is None for row in board.provinces))
        self.assertEqual(dict(board.initial_owners)["gibraltar"], "britain")
        self.assertIn(("britain", "fleet", "gibraltar", None), board.starting_units)
        self.assertEqual(Counter(row[0] for row in board.starting_units)["russia"], 5)


class VariantPolicyTests(TestCase):
    def test_owned_foreign_center_builds_only_on_build_anywhere_maps(self):
        for key in INVENTORY:
            board = load_variant(key)
            country = board.countries[0][0]
            target = next(row for row in board.provinces if row[3] and row[4] != country)
            self.assertEqual(can_build(board, country=country, province=target[0], unit_type="army",
                owners={target[0]: country}, units=(), builds_remaining=1),
                key in {"known_world_901", "modern2"}, key)

    def test_builds_require_an_owned_empty_center_remaining_build_and_valid_coast(self):
        board = load_variant("modern2")
        options = dict(country="france", province="iran", unit_type="fleet", owners={"iran": "france"},
                       units=(), builds_remaining=1, coast="nc")
        self.assertTrue(can_build(board, **options))
        for changes in ({"coast": None}, {"coast": "wc"}, {"owners": {}}, {"builds_remaining": 0},
                        {"country": "unknown"}, {"units": (MapUnit("egypt", "army", "iran"),)},
                        {"province": "paris"}, {"province": "caspian_sea"}):
            self.assertFalse(can_build(board, **(options | changes)), changes)

    def test_known_world_neutrals_have_no_player_and_only_real_centers(self):
        board = load_variant("known_world_901")
        self.assertEqual(len(board.countries), 15)
        self.assertEqual(Counter(unit.country for unit in initial_units(board))[None], 49)
        self.assertEqual(set(dict(board.initial_owners)) | board.neutral_centers, board.supply_centers)
        self.assertFalse(set(dict(board.initial_owners)) & board.neutral_centers)
        self.assertTrue(all(unit.unit_type == "army" for unit in initial_units(board) if unit.country is None))
        self.assertEqual(set(Counter(unit.country for unit in initial_units(board) if unit.country).values()), {4})

    def test_known_world_transforms_both_directions_but_any_attack_blocks_them(self):
        board = load_variant("known_world_901")
        fleet = MapUnit("france", "fleet", "paris")
        army = transform(board, fleet, "army", attacked_provinces=set())
        self.assertEqual(army, MapUnit("france", "army", "paris"))
        self.assertEqual(transform(board, army, "fleet", attacked_provinces=set()), fleet)
        for unit, target in ((fleet, "army"), (army, "fleet")):
            with self.assertRaises(ValueError):
                transform(board, unit, target, attacked_provinces={"paris"})

    def test_transform_requires_a_coastal_center_valid_unit_owner_and_target_coast(self):
        board = load_variant("known_world_901")
        army = MapUnit("denmark", "army", "jorvik")
        with self.assertRaises(ValueError):
            transform(board, army, "fleet", attacked_provinces=set())
        fleet = transform(board, army, "fleet", attacked_provinces=set(), target_coast="ec")
        self.assertEqual(fleet.coast, "ec")
        self.assertEqual(transform(board, fleet, "army", attacked_provinces=set()), army)
        for invalid in (MapUnit("china", "army", "chang_an"), MapUnit(None, "army", "dublin"),
                        MapUnit("france", "army", "munster"), MapUnit("france", "army", "missing")):
            with self.assertRaises(ValueError):
                transform(board, invalid, "fleet", attacked_provinces=set())

    def test_other_maps_never_offer_transform_or_neutral_rebuilds(self):
        for key in INVENTORY:
            if key == "known_world_901":
                continue
            board = load_variant(key)
            unit = next(unit for unit in initial_units(board) if unit.unit_type == "fleet")
            with self.assertRaises(ValueError):
                transform(board, unit, "army", attacked_provinces=set())
            self.assertEqual(neutral_rebuild_locations(board, (), owners={}), ())
            self.assertEqual(rebuild_neutrals(board, (), owners={}, phase_type="adjustment"), ())

    def test_dislodged_neutral_disbands_without_retreat_and_player_units_are_preserved(self):
        board = load_variant("known_world_901")
        units = initial_units(board)
        self.assertEqual(remove_dislodged_neutrals(board, units, dislodged_provinces=set()), units)
        after = remove_dislodged_neutrals(board, units, dislodged_provinces={"dublin", "paris"})
        self.assertFalse(any(unit.province == "dublin" for unit in after))
        self.assertTrue(any(unit.province == "paris" for unit in after))
        self.assertEqual(len(after), len(units) - 1)

    def test_neutral_rebuild_requires_adjustments_vacancy_and_unowned_original_center(self):
        board = load_variant("known_world_901")
        units = tuple(unit for unit in initial_units(board) if unit.province not in {"dublin", "paris"})
        owners = dict(board.initial_owners)
        self.assertEqual(neutral_rebuild_locations(board, units, owners=owners), ("dublin",))
        # A winter phase is needed for this neutral rebuild even if all player deltas are zero.
        self.assertTrue(neutral_rebuild_locations(board, units, owners=owners))
        for phase in ("movement", "retreat"):
            self.assertEqual(rebuild_neutrals(board, units, owners=owners, phase_type=phase), units)
        after = rebuild_neutrals(board, units, owners=owners, phase_type="adjustment")
        self.assertIn(MapUnit(None, "army", "dublin"), after)
        self.assertFalse(any(unit.province == "paris" for unit in after))
        self.assertEqual(rebuild_neutrals(board, after, owners=owners, phase_type="adjustment"), after)
        for occupied, ownership in ((units + (MapUnit("france", "army", "dublin"),), owners),
                                     (units, owners | {"dublin": "france"})):
            self.assertEqual(rebuild_neutrals(board, occupied, owners=ownership, phase_type="adjustment"), occupied)
