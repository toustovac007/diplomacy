from django.utils.translation import gettext
from apps.maps.models import Province, Coast

from apps.games.models import Unit


def create_starting_units(game):
    if game.units.exists():
        raise ValueError(
            gettext("Tato hra už obsahuje jednotky.")
        )

    players = game.players.all()
    board = game.map_definition

    for player in players:
        placements = [(kind, code, coast) for country, kind, code, coast in board.starting_units
                      if country == player.country]

        if player.country not in dict(board.countries):
            raise ValueError(
                gettext("Neznámý stát: %(country)s") % {"country": player.country}
            )

        for unit_type, province_code, coast_code in placements:
            province = Province.objects.get(
                map_key=game.map_key,
                code=province_code
            )

            coast = None

            if coast_code is not None:
                coast = Coast.objects.get(
                    province=province,
                    code=coast_code,
                )

            Unit.objects.create(
                game=game,
                owner=player,
                unit_type=unit_type,
                province=province,
                coast=coast,
            )

    for country, kind, code, _ in board.starting_units:
        if country is None:
            Unit.objects.create(game=game, owner=None, unit_type=kind,
                                province=Province.objects.get(map_key=game.map_key, code=code))
