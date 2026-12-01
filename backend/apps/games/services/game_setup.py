from apps.maps.models import Province, Coast
from apps.maps.definitions.standard import STARTING_UNITS

from apps.games.models import Unit


def create_starting_units(game):
    if game.units.exists():
        raise ValueError(
            "Tato hra už obsahuje jednotky."
        )

    players = game.players.all()

    for player in players:
        placements = STARTING_UNITS.get(player.country)

        if placements is None:
            raise ValueError(
                f"Neznámý stát: {player.country}"
            )

        for unit_type, province_code, coast_code in placements:
            province = Province.objects.get(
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
