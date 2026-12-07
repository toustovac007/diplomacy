from apps.games.models import (
    GamePlayer,
    SupplyCenterOwnership,
    Unit,
)
from apps.maps.models import Province


def initialize_supply_centers(game):
    players = {
        player.country: player
        for player in GamePlayer.objects.filter(
            game=game, surrendered_at__isnull=True
        )
        if player.country is not None
    }

    supply_centers = (
        Province.objects
        .filter(map_key=game.map_key, is_supply_center=True)
        .select_related("home_country")
    )

    initial_owners = dict(game.map_definition.initial_owners)
    for province in supply_centers:
        owner = None

        owner = players.get(initial_owners.get(province.code,
            province.home_country.code if province.home_country else None))

        SupplyCenterOwnership.objects.get_or_create(
            game=game,
            province=province,
            defaults={
                "owner": owner,
            },
        )


def update_supply_center_ownership(game):
    # Pro jistotu doplní chybějící SC záznamy.
    initialize_supply_centers(game)

    units_on_centers = (
        Unit.objects
        .filter(
            game=game,
            is_dislodged=False,
            province__is_supply_center=True,
        )
        .select_related(
            "province",
            "owner",
        )
    )

    for unit in units_on_centers:
        SupplyCenterOwnership.objects.filter(
            game=game,
            province=unit.province,
        ).update(
            owner=unit.owner
        )


def get_supply_center_count(player):
    return SupplyCenterOwnership.objects.filter(
        game=player.game,
        owner=player,
    ).count()


def get_adjustment_delta(player):
    """Owned centers minus active units: positive builds, negative disbands."""
    units = Unit.objects.filter(
        game=player.game,
        owner=player,
        is_dislodged=False,
    ).count()
    return get_supply_center_count(player) - units
