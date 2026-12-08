"""Authoritative solo detection and game completion for solo/shared results."""
import logging

from django.db import transaction
from django.db.models import Count, Exists, OuterRef, Subquery
from django.http import Http404
from django.utils import timezone
from django.utils.translation import gettext
from apps.games.models import Game, GamePlayer, SupplyCenterOwnership, Unit
from apps.notifications.services import send_game_finished_notifications
from apps.maps.definitions.standard import RULES as STANDARD_RULES

from .supply_centers import get_supply_center_count
from .tokens import settle_game
from .phase_lock import lock_game

SOLO_VICTORY_SUPPLY_CENTERS = STANDARD_RULES.solo_centers
logger = logging.getLogger(__name__)


def find_solo_winner(game):
    for player in game.players.order_by("pk"):
        if get_supply_center_count(player) >= game.map_definition.rules.solo_centers:
            return player
    return None


def surviving_players(game=None):
    """A player survives while they own a center or any unit, including a retreating unit."""
    centers = SupplyCenterOwnership.objects.filter(game_id=OuterRef("game_id"), owner_id=OuterRef("pk"))
    units = Unit.objects.filter(game_id=OuterRef("game_id"), owner_id=OuterRef("pk"))
    players = GamePlayer.objects.filter(surrendered_at__isnull=True).filter(
        Exists(centers) | Exists(units),
    ).select_related("user").order_by("pk")
    return players.filter(game=game) if game is not None else players


def finish_if_last_survivor(game, *, after_surrender=False):
    """Caller holds the game lock and has applied the change that may eliminate a player."""
    survivors = list(surviving_players(game)[:2])
    if len(survivors) == 1:
        finish_game(game, survivors[0], termination_reason="last_survivor")
    elif after_surrender and not survivors:
        finish_game(game, termination_reason="surrender")
    else:
        return False
    return True


def finish_existing_last_survivor_games():
    survivor_counts = surviving_players().filter(game_id=OuterRef("pk")).order_by().values("game_id").annotate(
        total=Count("pk"),
    ).values("total")
    candidates = Game.objects.filter(status="active").alias(
        survivor_count=Subquery(survivor_counts),
    ).filter(survivor_count=1).values_list("pk", flat=True)
    finished = 0
    for game_id in list(candidates):
        try:
            with transaction.atomic():
                game = lock_game(game_id)
                if game.status == "active" and finish_if_last_survivor(game):
                    finished += 1
        except Http404:
            continue
        except ValueError:
            logger.exception("Could not settle last-survivor game %s", game_id)
    return finished


@transaction.atomic
def finish_game(game, winner=None, *, draw_participants=None, termination_reason=""):
    """Caller holds the game lock inside an atomic transaction."""
    if lock_game(game.pk).status != "active":
        raise ValueError(gettext("Only an active game can finish."))
    participants = list(draw_participants or [])
    if termination_reason not in ("", "inactivity", "surrender", "last_survivor"):
        raise ValueError(gettext("Unknown termination reason."))
    if termination_reason == "last_survivor" and winner is None:
        raise ValueError(gettext("The last survivor must be the winner."))
    minimum = 0 if termination_reason in ("inactivity", "surrender") else 2
    if winner is None and (len(participants) < minimum or any(p.game_id != game.pk for p in participants)):
        raise ValueError(gettext("A draw requires at least two players of this game."))
    game.status = "finished"
    game.result_type = "solo" if winner is not None else "draw"
    game.winner = winner
    game.finished_at = timezone.now()
    game.termination_reason = termination_reason
    game.save(update_fields=["status", "result_type", "winner", "finished_at", "termination_reason"])
    game.draw_participants.set([] if winner is not None else participants)
    # An interrupted phase has no adjudication or public order snapshot.
    game.phases.filter(status="open").update(status="cancelled", resolved_at=game.finished_at)
    game.draw_proposals.filter(status="open").update(status="cancelled", resolved_at=game.finished_at)
    settled = settle_game(game.pk)
    game.tokens_settled_at = settled.tokens_settled_at
    transaction.on_commit(lambda game_id=game.pk: send_game_finished_notifications(game_id))
