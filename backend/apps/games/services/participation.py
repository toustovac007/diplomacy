from django.conf import settings
from django.db.models import Q
from django.utils.translation import gettext
from rest_framework.exceptions import APIException

from apps.games.models import GamePlayer

from .victory import surviving_players


class GameParticipationLimit(APIException):
    status_code = 409
    default_code = "game_participation_limit"


def check_game_participation_limit(user):
    """Caller holds the user lock until the new membership is committed."""
    limit = settings.GAME_MAX_OPEN_PARTICIPATIONS
    active_memberships = surviving_players().filter(user=user, game__status="active").order_by().values("pk")
    open_memberships = GamePlayer.objects.filter(user=user, surrendered_at__isnull=True).filter(
        Q(game__status="waiting") | Q(pk__in=active_memberships),
    )
    if open_memberships.count() >= limit:
        raise GameParticipationLimit(
            gettext("Můžeš být nejvýše v %(limit)s čekajících nebo probíhajících hrách současně.")
            % {"limit": limit}
        )
