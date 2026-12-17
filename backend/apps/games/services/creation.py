"""Creation, membership, stake and cooldown are recorded in one transaction."""
from datetime import timedelta
from math import ceil

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import connection, OperationalError, transaction
from django.db.models import F
from django.utils import timezone
from django.utils.translation import gettext, gettext_lazy
from rest_framework.exceptions import APIException, Throttled, PermissionDenied, ValidationError

from apps.games.models import Game, GamePlayer
from apps.users.tokens import lock_users, reserve_stake

from .participation import check_game_participation_limit


class GameCreationBusy(APIException):
    status_code = 503
    default_detail = gettext_lazy("Zakládání hry právě probíhá. Zkuste to prosím znovu.")
    default_code = "game_creation_busy"
    wait = 1


def create_game(creator, validated_data):
    try:
        with transaction.atomic():
            if connection.vendor == "sqlite":
                # Acquire SQLite's write lock before reading the quota.
                get_user_model().objects.filter(pk=creator.pk).update(last_game_created_at=F("last_game_created_at"))
            user = lock_users([creator.pk])[creator.pk]
            if user.is_guest:
                raise PermissionDenied()
            from apps.maps.definitions.catalog import get_map
            from apps.maps.installation import install_variant
            key = validated_data.get("map_key", "standard")
            board = get_map(key)
            if key != "standard" and not user.is_premium:
                raise PermissionDenied(gettext("Variantní hry může zakládat pouze prémiový účet."))
            capacity = validated_data.get("max_players", len(board.countries))
            if not 2 <= capacity <= len(board.countries):
                raise ValidationError({
                    "max_players": gettext("Tato mapa podporuje 2 až %(max_players)s hráčů.")
                    % {"max_players": len(board.countries)},
                })
            validated_data["max_players"] = capacity
            check_game_participation_limit(user)
            now = timezone.now()
            last = user.last_game_created_at
            # Also respect recent games created before this field existed.
            latest = Game.objects.filter(creator=user).order_by("-created_at").values_list("created_at", flat=True).first()
            if latest is not None and (last is None or latest > last):
                last = latest
            if last is not None:
                remaining = (last + timedelta(seconds=settings.GAME_CREATE_COOLDOWN_SECONDS) - now).total_seconds()
                if remaining > 0:
                    raise Throttled(
                        wait=ceil(remaining),
                        detail=gettext("Další hru zatím nelze vytvořit."),
                        code="game_create_cooldown",
                    )
            install_variant(key)
            game = Game.objects.create(creator=user, **validated_data)
            player = GamePlayer.objects.create(game=game, user=user)
            reserve_stake(game, player, locked_user=user)
            # Durable even after a game is finished/deleted; failed inserts roll back.
            user.last_game_created_at = game.created_at
            user.save(update_fields=["last_game_created_at"])
            return game
    except OperationalError as error:
        if connection.vendor == "sqlite" and "locked" in str(error).lower():
            raise GameCreationBusy() from error
        raise
