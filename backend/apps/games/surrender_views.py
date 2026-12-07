from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.users.tokens import lock_users
from .services.draws import surviving_players
from .services.phase_lock import lock_game, phase_transaction
from .services.tokens import forfeit_stake
from .services.victory import finish_game


class SurrenderGameView(APIView):
    permission_classes = [IsAuthenticated]

    @phase_transaction
    def post(self, request, game_id):
        game = lock_game(game_id)
        player = get_object_or_404(game.players, user=request.user)
        if player.surrendered_at is not None:
            return Response(status=204)
        if game.status != "active" or not surviving_players(game).filter(pk=player.pk).exists():
            raise ValidationError({"detail": "Vzdát se může pouze hráč, který je stále ve hře."})

        phase = game.phases.select_for_update().filter(status="open").first()
        if phase is not None:
            phase.orders.filter(unit__owner=player).delete()
            phase.adjustment_orders.filter(player=player).delete()
            phase.readiness.filter(player=player).delete()
        player.units.filter(is_dislodged=True).delete()
        player.units.update(owner=None)
        player.owned_supply_centers.update(owner=None)

        now = timezone.now()
        player.surrendered_at = now
        player.save(update_fields=["surrendered_at"])
        game.draw_proposals.filter(status="open").update(status="cancelled", resolved_at=now)
        if not surviving_players(game).exists():
            # Settlement locks all wallets in a stable order.
            finish_game(game, termination_reason="surrender")
        else:
            stake = getattr(player, "token_reservation", None)
            if stake is not None:
                lock_users([player.user_id])
                forfeit_stake(game, stake)
        return Response(status=204)
