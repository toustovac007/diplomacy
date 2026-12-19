from django.utils.translation import gettext
from apps.maps.models import Province, Coast

from apps.games.models import Unit


def create_starting_units(game):
    if game.units.exists():
        raise ValueError(
            gettext("Tato hra už obsahuje jednotky.")
        )

    board = game.map_definition
    countries = dict(board.countries)
    players = {}
    for player in game.players.all():
        if player.country not in countries:
            raise ValueError(
                gettext("Neznámý stát: %(country)s") % {"country": player.country}
            )
        players[player.country] = player

    provinces = {p.code: p for p in Province.objects.filter(
        map_key=game.map_key, code__in=[code for _, _, code, _ in board.starting_units]
    )}
    # Keep every starting position. Both native neutrals and unassigned powers
    # use the existing ownerless HOLD / automatic disband rules.
    for country, unit_type, code, coast_code in board.starting_units:
        province = provinces[code]
        coast = Coast.objects.get(province=province, code=coast_code) if coast_code else None
        Unit.objects.create(
            game=game,
            owner=players.get(country),
            unit_type=unit_type,
            province=province,
            coast=coast,
        )
