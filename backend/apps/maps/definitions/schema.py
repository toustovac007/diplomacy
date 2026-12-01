"""Immutable map data and local rule policies; no database or HTTP dependencies.

Loading a definition never installs a map or makes it selectable in a game.
Edges are undirected and use ``PROVINCE`` or ``PROVINCE/coast`` locations.
"""
from dataclasses import dataclass


@dataclass(frozen=True)
class RuleSet:
    solo_centers: int
    build_anywhere: bool = False
    neutral_armies: bool = False
    transform_units: bool = False

    def __post_init__(self):
        if type(self.solo_centers) is not int or self.solo_centers < 1:
            raise ValueError("A solo victory requires a positive number of centers.")
        if any(type(value) is not bool for value in (
            self.build_anywhere, self.neutral_armies, self.transform_units,
        )):
            raise ValueError("Rule switches must be booleans.")

    def can_build_at(self, country, home_country):
        """Ownership, available builds, occupation and terrain are checked separately."""
        return bool(country) and (self.build_anywhere or home_country == country)

    def can_transform(self, *, terrain, supply_center, unit_type, target_type, attacked):
        """A transformation is blocked by any attack, including a failed attack."""
        return (
            self.transform_units and terrain == "coastal" and supply_center
            and not attacked and {unit_type, target_type} == {"army", "fleet"}
        )

    def should_rebuild_neutral(self, *, original_neutral_center, occupied, owned):
        """Call only during adjustments, after resolving ownership and occupation."""
        return self.neutral_armies and original_neutral_center and not occupied and not owned

    @staticmethod
    def can_convoy_from(terrain):
        # This also excludes the Baleares in the webDiplomacy Ancient Med rules.
        return terrain == "sea"


@dataclass(frozen=True)
class MapDefinition:
    key: str
    name: str
    countries: tuple  # (code, name)
    provinces: tuple  # (code, name, terrain, supply_center, home_country)
    coasts: tuple  # (province, coast)
    edges: tuple  # (location_a, location_b, A/F/AF)
    starting_units: tuple  # (country, army/fleet, province, coast)
    rules: RuleSet
    initial_year: int
    initial_owners: tuple | None = None  # (province, country); defaults to the home centers

    def __post_init__(self):
        # Normalize nested sequences too: a caller cannot mutate the catalog via a list.
        for field in ("countries", "provinces", "coasts", "edges", "starting_units"):
            object.__setattr__(self, field, tuple(tuple(row) for row in getattr(self, field)))
        owners = self.initial_owners
        if owners is None:
            owners = ((row[0], row[4]) for row in self.provinces if len(row) == 5 and row[4] is not None)
        object.__setattr__(self, "initial_owners", tuple(tuple(row) for row in owners))
        self.validate()

    @property
    def province_codes(self):
        return frozenset(row[0] for row in self.provinces)

    @property
    def supply_centers(self):
        return frozenset(row[0] for row in self.provinces if row[3])

    @property
    def neutral_centers(self):
        return frozenset(code for country, _, code, _ in self.starting_units if country is None)

    def _province(self, code):
        return next((row for row in self.provinces if row[0] == code), None)

    def _fleet_location(self, province, coast):
        row = self._province(province)
        if row is None or row[2] == "inland":
            return None
        coasts = {value for code, value in self.coasts if code == province}
        if coasts:
            return f"{province}/{coast}" if coast in coasts else None
        return province if coast is None else None

    def can_move(self, unit_type, origin, target, *, from_coast=None, to_coast=None):
        if origin == target or self._province(origin) is None or self._province(target) is None:
            return False
        if unit_type == "army":
            if from_coast is not None or to_coast is not None:
                return False
            unit, source, destination = "A", origin, target
        elif unit_type == "fleet":
            unit = "F"
            source = self._fleet_location(origin, from_coast)
            destination = self._fleet_location(target, to_coast)
            if source is None or destination is None:
                return False
        else:
            return False
        return any(unit in units and (
            (source == a and destination == b) or (source == b and destination == a)
        ) for a, b, units in self.edges)

    def validate(self):
        if not self.key or not self.name or not isinstance(self.rules, RuleSet):
            raise ValueError("A map requires an identity and rules.")
        if type(self.initial_year) is not int or self.initial_year < 1:
            raise ValueError("A map requires a positive initial year.")
        for rows, size, label in ((self.countries, 2, "countries"), (self.provinces, 5, "provinces"),
                                  (self.coasts, 2, "coasts"), (self.edges, 3, "edges"),
                                  (self.starting_units, 4, "starting units"),
                                  (self.initial_owners, 2, "initial owners")):
            if any(len(row) != size for row in rows):
                raise ValueError(f"Invalid {label} row.")
        countries = {code for code, _ in self.countries}
        provinces = {row[0]: row for row in self.provinces}
        if not countries or len(countries) != len(self.countries):
            raise ValueError("Country codes must be unique and nonempty.")
        if not provinces or len(provinces) != len(self.provinces):
            raise ValueError("Province codes must be unique and nonempty.")
        if any(not isinstance(code, str) or not code or "/" in code for code in countries | provinces.keys()):
            raise ValueError("Codes must be nonempty strings without a slash.")
        for code, name, terrain, center, home in self.provinces:
            if not name or terrain not in {"inland", "coastal", "sea"} or type(center) is not bool:
                raise ValueError(f"Invalid province: {code}.")
            if (home is not None and (home not in countries or not center)) or (terrain == "sea" and center):
                raise ValueError(f"Invalid center: {code}.")
        if self.rules.solo_centers > len(self.supply_centers):
            raise ValueError("Solo threshold exceeds the map's supply centers.")
        owners = dict(self.initial_owners)
        if len(owners) != len(self.initial_owners) or any(
            code not in self.supply_centers or country not in countries for code, country in self.initial_owners
        ):
            raise ValueError("Invalid initial center ownership.")
        if len(set(self.coasts)) != len(self.coasts):
            raise ValueError("Duplicate coast.")
        coast_counts = {}
        for code, coast in self.coasts:
            if code not in provinces or provinces[code][2] != "coastal" or not coast or "/" in coast:
                raise ValueError("A coast must belong to a coastal province.")
            coast_counts[code] = coast_counts.get(code, 0) + 1
        if any(count < 2 for count in coast_counts.values()):
            raise ValueError("Explicit coasts require a multi-coast province.")
        locations = set(provinces) | {f"{code}/{coast}" for code, coast in self.coasts}
        edge_permissions = set()
        for a, b, units in self.edges:
            if a not in locations or b not in locations or a.split("/")[0] == b.split("/")[0]:
                raise ValueError("An edge must connect two different existing provinces.")
            if units not in {"A", "F", "AF"}:
                raise ValueError("An edge must allow armies, fleets or both.")
            for unit in units:
                signature = (frozenset((a, b)), unit)
                if signature in edge_permissions:
                    raise ValueError("Duplicate movement permission.")
                edge_permissions.add(signature)
                for location in (a, b):
                    code, _, coast = location.partition("/")
                    terrain = provinces[code][2]
                    if unit == "A" and (terrain == "sea" or coast):
                        raise ValueError("An army edge cannot use a sea or a coast.")
                    if unit == "F" and (terrain == "inland" or (code in coast_counts and not coast)):
                        raise ValueError("A fleet edge needs a reachable, unambiguous coast.")
        occupied = set()
        for country, unit_type, code, coast in self.starting_units:
            if code not in provinces or code in occupied or (
                country not in countries and not (country is None and self.rules.neutral_armies)
            ):
                raise ValueError("Invalid or duplicated starting placement.")
            occupied.add(code)
            if unit_type == "army":
                valid = provinces[code][2] != "sea" and coast is None
            elif unit_type == "fleet":
                valid = self._fleet_location(code, coast) is not None
            else:
                valid = False
            if not valid or (code in owners and owners[code] != country):
                raise ValueError("A starting unit must fit the province and its initial ownership.")
            if country is None and (unit_type != "army" or code not in self.supply_centers or code in owners):
                raise ValueError("A neutral standing army requires an unowned supply center.")
