"""Import the original variant data without running PHP or connecting to a DB.

Run from backend: python -m apps.maps.experimental.importer --source PATH --variant KEY
The original files and their license are retained alongside the normalized data.
"""
import argparse
from collections import Counter, defaultdict
from dataclasses import asdict
import hashlib
import json
from pathlib import Path
import re
import shutil
import struct
import subprocess
import unicodedata

from apps.maps.definitions.prototypes import PROFILES
from apps.maps.definitions.schema import MapDefinition

DATA_ROOT = Path(__file__).with_name("data")
COAST = re.compile(r"^(.+) \((.+ Coast)\)$")
# The source uses otherwise isolated territories to color the artwork's legend.
# They are not playable provinces (the published KW901 inventory is 269).
SOURCE_DECORATIONS = {
    "known_world_901": frozenset(("arabia", "byzantium", "china", "egypt", "france", "germany",
        "khazaria", "neutral", "russia", "spanyards", "srivijaya", "axum", "denmark", "india", "turan", "wagadu")),
}


class PhpLiteralReader:
    """Only strings, integers, booleans and literal arrays; never expressions/eval."""

    def __init__(self, source, position=0):
        self.source, self.position = source, position

    def skip(self):
        while self.position < len(self.source):
            match = re.match(r"\s+|/\*.*?\*/|//[^\n]*|\#[^\n]*", self.source[self.position:], re.S)
            if not match:
                return
            self.position += match.end()

    def take(self, token):
        self.skip()
        if self.source.startswith(token, self.position):
            self.position += len(token)
            return True
        return False

    def value(self):
        self.skip()
        if self.position >= len(self.source):
            raise ValueError("Truncated PHP literal.")
        quote = self.source[self.position]
        if quote in "\"'":
            self.position += 1
            result = []
            while self.position < len(self.source):
                char = self.source[self.position]
                self.position += 1
                if char == quote:
                    return "".join(result)
                if char == "\\":
                    if self.position >= len(self.source):
                        break
                    escaped = self.source[self.position]
                    self.position += 1
                    if escaped in (quote, "\\"):
                        char = escaped
                    elif quote == '"' and escaped in "nrt":
                        char = {"n": "\n", "r": "\r", "t": "\t"}[escaped]
                    else:
                        char = "\\" + escaped
                if quote == '"' and char == "$":
                    raise ValueError("Interpolated PHP strings are not literal data.")
                result.append(char)
            raise ValueError("Unterminated PHP string.")
        if self.take("array"):
            if not self.take("("):
                raise ValueError("Expected a literal PHP array.")
            values, pairs = [], []
            while not self.take(")"):
                item = self.value()
                if self.take("=>"):
                    pairs.append((item, self.value()))
                else:
                    values.append(item)
                if not self.take(","):
                    if not self.take(")"):
                        raise ValueError("Expected a comma or closing array parenthesis.")
                    break
            if values and pairs:
                raise ValueError("Mixed indexed/associative arrays are not supported.")
            if pairs:
                if len(dict(pairs)) != len(pairs):
                    raise ValueError("Duplicate PHP array key.")
                return dict(pairs)
            return values
        for token, value in (("true", True), ("false", False), ("null", None)):
            if self.take(token):
                return value
        match = re.match(r"-?\d+", self.source[self.position:])
        if match:
            self.position += match.end()
            return int(match.group())
        raise ValueError("Expected literal data, not a PHP expression.")


def assignment(source, name):
    matches = list(re.finditer(r"\$" + re.escape(name) + r"\s*=\s*", source))
    if len(matches) != 1:
        raise ValueError(f"Expected exactly one assignment to {name}.")
    reader = PhpLiteralReader(source, matches[0].end())
    value = reader.value()
    if not reader.take(";"):
        raise ValueError(f"Non-literal expression assigned to {name}.")
    return value


def slug(name):
    ascii_name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    result = re.sub(r"[^a-z0-9]+", "_", ascii_name.lower()).strip("_")
    if not result:
        raise ValueError(f"Cannot identify territory {name!r}.")
    return result


def installed_name(value):
    # Older installers pre-escape apostrophes for their generated SQL literals.
    # Decode that storage layer too, e.g. PHP "Chang\\'an" -> SQL name "Chang'an".
    return re.sub(r"\\(['\\])", lambda match: match[1], value)


def normalize(profile, variant_source, install_source, setup_source):
    countries = assignment(variant_source, "countries")
    country_codes = {index: slug(name) for index, name in enumerate(countries, 1)}
    territories = assignment(install_source, "territoryRawData")
    raw_borders = assignment(install_source, "bordersRawData")
    raw_territories = [(installed_name(row[0]), *row[1:]) for row in territories]
    raw_borders = [(installed_name(row[0]), installed_name(row[1]), *row[2:]) for row in raw_borders]
    units = assignment(setup_source, "countryUnits")
    neutral_id = len(countries) + 1 if profile.rules.neutral_armies else None
    if len(set(countries)) != len(countries) or len(set(country_codes.values())) != len(countries):
        raise ValueError("Duplicate country identity.")
    by_name = {row[0]: row for row in raw_territories}
    if len(by_name) != len(raw_territories) or any(len(row) != 8 for row in raw_territories):
        raise ValueError("Invalid or duplicated raw territory.")
    decorations = SOURCE_DECORATIONS.get(profile.key, frozenset())
    border_names = {row[0] for row in raw_borders} | {row[1] for row in raw_borders}
    if not decorations <= by_name.keys() or any(
        by_name[name][2] != "No" or name in border_names for name in decorations
    ):
        raise ValueError("Unexpected source legend/decorative territory.")
    territories = [row for row in raw_territories if row[0] not in decorations]
    base_names = [row[0] for row in territories if not COAST.fullmatch(row[0])]
    slug_counts = Counter(slug(name) for name in base_names)
    # Keep case-sensitive identities, disambiguating any normalized code collision
    # with a stable source ID. Decorative legend cells have been excluded above.
    province_codes = {row[0]: slug(row[0]) + (f"_{index}" if slug_counts[slug(row[0])] > 1 else "")
                      for index, row in enumerate(raw_territories, 1) if row[0] in base_names}
    locations, coasts, provinces, positions, owners, control = {}, [], {}, {}, [], {}
    for row in territories:
        name, terrain, center, country_id, x, y, sx, sy = row
        if terrain not in {"Land", "Coast", "Sea"} or center not in {"Yes", "No"}:
            raise ValueError("Unknown source terrain or center flag.")
        if country_id != 0 and country_id not in country_codes and country_id != neutral_id:
            raise ValueError("Unknown country ID in map data.")
        coast = COAST.fullmatch(name)
        if coast:
            parent, coast_name = coast.groups()
            if parent not in by_name or by_name[parent][1] != "Coast" or center != "No":
                raise ValueError("Invalid source coast.")
            code = province_codes[parent]
            coast_code = "".join(word[0].lower() for word in coast_name.split())
            locations[name] = f"{code}/{coast_code}"
            coasts.append((code, coast_code))
        else:
            code = province_codes[name]
            if code in provinces:
                raise ValueError("Province slug collision.")
            owner = country_codes.get(country_id)
            locations[name] = code
            provinces[code] = (code, name, {"Land": "inland", "Coast": "coastal", "Sea": "sea"}[terrain],
                               center == "Yes", owner if center == "Yes" and not profile.rules.build_anywhere else None)
            control[code] = owner
            if center == "Yes" and owner:
                owners.append((code, owner))
        positions[locations[name]] = [x, y, sx, sy]
    permissions = defaultdict(set)
    coast_parents = {code for code, _ in coasts}
    for a, b, fleet, army in raw_borders:
        if a not in locations or b not in locations or fleet not in {"Yes", "No"} or army not in {"Yes", "No"}:
            raise ValueError("Invalid raw border.")
        a, b = locations[a], locations[b]
        pair = tuple(sorted((a, b)))
        # Match InstallTerritory::coastalBordersRows, including parent/child filtering.
        if army == "Yes" and "/" not in a and "/" not in b:
            permissions[pair].add("A")
        if fleet == "Yes" and a not in coast_parents and b not in coast_parents:
            permissions[pair].add("F")
    edges = [(a, b, "".join(unit for unit in "AF" if unit in allowed))
             for (a, b), allowed in sorted(permissions.items())]
    placements = []
    for country, country_units in units.items():
        neutral = country == "Neutral units" and profile.rules.neutral_armies
        if country not in countries and not neutral:
            raise ValueError("Unknown starting country.")
        for location, unit_type in country_units.items():
            if location not in locations or unit_type not in {"Army", "Fleet"}:
                raise ValueError("Unknown starting location or unit type.")
            province, _, coast = locations[location].partition("/")
            owner = None if neutral else country_codes[countries.index(country) + 1]
            placements.append((owner, unit_type.lower(), province, coast or None))
    year = re.search(r"floor\(\$turn\s*/\s*2\)\s*\+\s*(\d+)", variant_source)
    if not year:
        raise ValueError("Cannot determine the source's initial year.")
    source_version = assignment(variant_source, "version")
    if source_version != profile.version or len(countries) != profile.players:
        raise ValueError("The source's variant version/player count differs from the profile.")
    target_match = re.search(r"\$this->supplyCenterTarget\s*=\s*(\d+)", variant_source)
    if target_match and int(target_match[1]) != profile.rules.solo_centers:
        raise ValueError("Unexpected source victory condition.")
    board = MapDefinition(key=profile.key, name=profile.name,
        countries=tuple((country_codes[index], name) for index, name in enumerate(countries, 1)),
        provinces=tuple(provinces.values()), coasts=coasts, edges=edges, starting_units=placements,
        rules=profile.rules, initial_year=int(year[1]), initial_owners=owners)
    return board, dict(positions=positions, initial_control=control,
        source_ids={locations[row[0]]: index for index, row in enumerate(raw_territories, 1) if row[0] in locations},
        decorations=[dict(name=row[0], country=country_codes.get(row[3]), position=list(row[4:]))
                     for row in raw_territories if row[0] in decorations],
        raw_territories=len(raw_territories), raw_borders=len(raw_borders))


def png_size(path):
    header = path.read_bytes()[:24]
    if header[:8] != b"\x89PNG\r\n\x1a\n" or header[12:16] != b"IHDR":
        raise ValueError("Expected original PNG artwork.")
    return struct.unpack(">II", header[16:24])


def import_variant(source_root, key, *, output_root=DATA_ROOT):
    profiles = {profile.key: profile for profile in PROFILES}
    if key not in profiles:
        raise ValueError("Unknown experimental variant.")
    profile = profiles[key]
    source_root = Path(source_root).resolve()
    source = source_root / "variants" / profile.source_directory
    texts = [path.read_text(encoding="utf-8-sig") for path in (
        source / "variant.php", source / "install.php", source / "classes/adjudicatorPreGame.php")]
    board, geometry = normalize(profile, *texts)
    revision = subprocess.check_output(["git", "-C", str(source_root), "rev-parse", "HEAD"], text=True).strip()
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("A pinned source revision is required.")
    destination = Path(output_root) / key
    original = destination / "upstream"
    # Validate before writing; never delete existing source directories or database rows.
    original.mkdir(parents=True, exist_ok=True)
    hashes = {}
    for path in sorted(source.rglob("*")):
        if path.is_symlink():
            raise ValueError("Symlinked source files are not supported.")
        if not path.is_file():
            continue
        relative = path.relative_to(source)
        target = original / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, target)
        hashes["upstream/" + relative.as_posix()] = hashlib.sha256(target.read_bytes()).hexdigest()
    license_path = source_root / "AGPL.txt"
    shutil.copyfile(license_path, destination / "AGPL-3.0.txt")
    hashes["AGPL-3.0.txt"] = hashlib.sha256(license_path.read_bytes()).hexdigest()
    engine_path = source_root / "variants/install.php"
    shutil.copyfile(engine_path, destination / "upstream-engine-install.php")
    hashes["upstream-engine-install.php"] = hashlib.sha256(engine_path.read_bytes()).hexdigest()
    colors = assignment((source / "classes/drawMap.php").read_text(encoding="utf-8-sig"), "countryColors")
    neutral_id = len(board.countries) + 1 if profile.rules.neutral_armies else None
    geometry["country_colors"] = {
        board.countries[index - 1][0] if index else "neutral": rgb
        for index, rgb in colors.items() if index != neutral_id}
    if neutral_id in colors and colors[neutral_id] != colors[0]:
        raise ValueError("Neutral standing armies require their own explicit display color.")
    geometry["map_size"] = png_size(source / "resources/map.png")
    small_map = source / "resources/smallmap.png"
    geometry["small_map_size"] = png_size(small_map) if small_map.exists() else None
    document = dict(format_version=1, map=asdict(board), geometry=geometry,
        provenance=dict(repository="https://github.com/Sleepcap/vDiplomacy" if profile.key == "known_world_901"
                        else "https://github.com/kestasjk/webDiplomacy", revision=revision,
                        directory=f"variants/{profile.source_directory}", variant_version=profile.version,
                        license="AGPL-3.0-or-later", sha256=hashes))
    for property_name, field in (("codeVersion", "code_version"), ("author", "author"), ("adapter", "adapter")):
        document["provenance"][field] = (assignment(texts[0], property_name)
            if re.search(r"\$" + property_name + r"\s*=", texts[0]) else None)
    (destination / "board.json").write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return board


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--variant", choices=[profile.key for profile in PROFILES], required=True)
    options = parser.parse_args()
    result = import_variant(options.source, options.variant)
    print(f"{result.key}: {len(result.countries)} countries, {len(result.provinces)} provinces, "
          f"{len(result.supply_centers)} centers, {len(result.edges)} edges, {len(result.starting_units)} units")
