"""Executable local variant rules, isolated from the ORM adjudicator.

The caller supplies resolved attacks/ownership/occupation. These helpers do not
resolve contested moves or enable a new order type in a production game.
"""
from dataclasses import dataclass, replace


@dataclass(frozen=True)
class MapUnit:
    country: str | None
    unit_type: str
    province: str
    coast: str | None = None


def initial_units(board):
    return tuple(MapUnit(*placement) for placement in board.starting_units)


def can_place(board, unit_type, province, coast=None):
    row = next((row for row in board.provinces if row[0] == province), None)
    if row is None:
        return False
    if unit_type == "army":
        return row[2] != "sea" and coast is None
    return unit_type == "fleet" and board._fleet_location(province, coast) is not None


def can_build(board, *, country, province, unit_type, owners, units, builds_remaining, coast=None):
    """Complete local build eligibility, including ownership and vacant/coast checks."""
    row = next((row for row in board.provinces if row[0] == province), None)
    return bool(
        row and builds_remaining > 0 and country in {code for code, _ in board.countries}
        and row[3] and owners.get(province) == country
        and board.rules.can_build_at(country, row[4])
        and not any(unit.province == province for unit in units)
        and can_place(board, unit_type, province, coast)
    )


def transform(board, unit, target_type, *, attacked_provinces, target_coast=None):
    """Return a transformed unit; contested adjudication/turn timing is the caller's job."""
    row = next((row for row in board.provinces if row[0] == unit.province), None)
    if (row is None or unit.country not in {code for code, _ in board.countries}
            or not can_place(board, unit.unit_type, unit.province, unit.coast)
            or not board.rules.can_transform(terrain=row[2], supply_center=row[3],
                unit_type=unit.unit_type, target_type=target_type, attacked=unit.province in attacked_provinces)
            or not can_place(board, target_type, unit.province, target_coast)):
        raise ValueError("This unit cannot transform in this location/turn.")
    return replace(unit, unit_type=target_type, coast=target_coast)


def remove_dislodged_neutrals(board, units, *, dislodged_provinces):
    if not board.rules.neutral_armies:
        return tuple(units)
    return tuple(unit for unit in units if not (
        unit.country is None and unit.province in dislodged_provinces
    ))


def neutral_rebuild_locations(board, units, *, owners):
    """Nonempty also means an adjustment phase is needed even if player builds balance."""
    if not board.rules.neutral_armies:
        return ()
    occupied = {unit.province for unit in units}
    return tuple(province for province in sorted(board.neutral_centers)
        if board.rules.should_rebuild_neutral(original_neutral_center=True,
            occupied=province in occupied, owned=owners.get(province) is not None))


def rebuild_neutrals(board, units, *, owners, phase_type):
    """Apply the neutral rebuild rule during adjustments after normal occupation updates."""
    units = tuple(units)
    if phase_type != "adjustment":
        return units
    return units + tuple(MapUnit(None, "army", province)
        for province in neutral_rebuild_locations(board, units, owners=owners))
