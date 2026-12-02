from apps.games.models import SupplyCenterOwnership, Unit
from apps.maps.models import Province


def neutral_rebuild_provinces(game):
    board = game.map_definition
    if not board.rules.neutral_armies:
        return Province.objects.none()
    occupied = game.units.values_list("province_id", flat=True)
    unowned = SupplyCenterOwnership.objects.filter(game=game, owner__isnull=True).values_list("province_id", flat=True)
    return Province.objects.filter(map_key=game.map_key, code__in=board.neutral_centers,
                                   pk__in=unowned).exclude(pk__in=occupied)


def rebuild_neutrals(game):
    for province in neutral_rebuild_provinces(game):
        Unit.objects.create(game=game, owner=None, unit_type="army", province=province)
