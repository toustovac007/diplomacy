from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.translation import gettext
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from django.db.models import F
from apps.users.tokens import lock_users, required_stake, reserve_stake
from .models import GamePlayer
from .services.participation import check_game_participation_limit
from .services.phase_lock import lock_game, phase_transaction
from .services.tokens import forfeit_stake
from .services.victory import finish_if_last_survivor, surviving_players


class SurrenderGameView(APIView):
    permission_classes = [IsAuthenticated]

    @phase_transaction
    def post(self, request, game_id):
        game = lock_game(game_id)
        player = get_object_or_404(game.players, user=request.user)
        if player.surrendered_at is not None:
            return Response(status=204)
        if game.status != "active" or not surviving_players(game).filter(pk=player.pk).exists():
            raise ValidationError({"detail": gettext("Vzdát se může pouze hráč, který je stále ve hře.")})

        phase = game.phases.select_for_update().filter(status="open").first()
        if phase is not None:
            phase.orders.filter(unit__owner=player).delete()
            phase.adjustment_orders.filter(player=player).delete()
            phase.readiness.filter(player=player).delete()
        if game.is_public and phase and phase.phase_type == "movement" and player.country:
            player.replacement_offer = {
                "phase": phase.pk,
                "units": list(player.units.filter(is_dislodged=False).values_list("pk", flat=True)),
                "centers": list(player.owned_supply_centers.values_list("pk", flat=True)),
            }
        player.units.filter(is_dislodged=True).delete()
        player.units.update(owner=None)
        player.owned_supply_centers.update(owner=None)

        now = timezone.now()
        player.surrendered_at = now
        player.save(update_fields=["surrendered_at", "replacement_offer"])
        game.draw_proposals.filter(status="open").update(status="cancelled", resolved_at=now)
        # A finished game's settlement locks all wallets in a stable order.
        if not finish_if_last_survivor(game, after_surrender=True):
            stake = getattr(player, "token_reservation", None)
            if stake is not None:
                lock_users([player.user_id])
                forfeit_stake(game, stake)
        return Response(status=204)


class ReplacementsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        seats = GamePlayer.objects.filter(
            game__is_public=True, game__status="active", surrendered_at__isnull=False,
            replacement_offer__isnull=False, game__phases__status="open",
            game__phases__paused_at__isnull=True, game__phases__deadline__gt=timezone.now(),
            game__phases__phase_type="movement",
        ).exclude(game_id__in=GamePlayer.objects.filter(user=request.user).values("game_id")).annotate(
            phase_id=F("game__phases__id"), deadline=F("game__phases__deadline")
        ).select_related("game").order_by("deadline", "pk")
        return Response([
            dict(id=p.pk, game=p.game_id, name=p.game.name, country=p.get_country_display(),
                 stake=required_stake(p.game, request.user), deadline=p.deadline,
                 units=len(p.replacement_offer["units"]), centers=len(p.replacement_offer["centers"]))
            for p in seats if p.replacement_offer["phase"] == p.phase_id
        ], headers={"Cache-Control": "private, no-store"})

    @phase_transaction
    def post(self, request, game_id, seat_id):
        game = lock_game(game_id, is_public=True, status="active")
        old = get_object_or_404(game.players, pk=seat_id, surrendered_at__isnull=False,
                                replacement_offer__isnull=False)
        offer = old.replacement_offer
        phase = get_object_or_404(game.phases.select_for_update(), pk=offer["phase"], status="open",
                                  paused_at__isnull=True, phase_type="movement", deadline__gt=timezone.now())
        if game.players.filter(user=request.user).exists():
            return Response(status=409)
        user = lock_users([request.user.pk])[request.user.pk]
        check_game_participation_limit(user)
        if not isinstance(request.data, dict) or request.data.get("stake") != required_stake(game, user):
            return Response(status=409)
        units = game.units.filter(pk__in=offer["units"], owner=None, is_dislodged=False)
        centers = game.supply_center_ownerships.filter(pk__in=offer["centers"], owner=None)
        if units.count() != len(offer["units"]) or centers.count() != len(offer["centers"]):
            return Response(status=409)
        if phase.deadline <= timezone.now():
            return Response(status=409)
        player = GamePlayer.objects.create(game=game, user=user, country=old.country)
        reserve_stake(game, player, locked_user=user)
        units.update(owner=player)
        centers.update(owner=player)
        old.replacement_offer = None
        old.country = None
        old.save(update_fields=["replacement_offer", "country"])
        game.draw_proposals.filter(status="open").update(status="cancelled", resolved_at=timezone.now())
        return Response({"id": game.pk}, status=201)
