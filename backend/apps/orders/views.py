from apps.games.services.participation import visible_games
from apps.games.services.phase_lock import lock_game, lock_phase, phase_transaction
from apps.games.services.readiness import ensure_player_orders_editable
from .services.adjustments import get_remaining_adjustments
from django.shortcuts import render
from django.db import transaction
from django.utils import timezone

from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from django.shortcuts import get_object_or_404
from django.utils.translation import gettext

from rest_framework import generics
from rest_framework.permissions import IsAuthenticated

from apps.games.models import Game, GamePhase, GamePlayer

from .models import AdjustmentOrder, Order
from .services.adjustments import (
    get_adjustment_delta,
    get_build_count,
    get_disband_count,
    get_available_build_centers,
    can_build_unit,
)

from .serializers import (
    OrderSerializer,
    RetreatOrderSerializer,
    AdjustmentOrderSerializer,
)

from .services.retreat import resolve_retreat_phase



class EditableOrdersMixin:
    @phase_transaction
    def create(self, request, *args, **kwargs):
        game = lock_game(kwargs["game_id"])
        phase = lock_phase(self.get_phase())
        player = get_object_or_404(GamePlayer, game=game, user=request.user)
        ensure_player_orders_editable(phase, player)
        response = super().create(request, *args, **kwargs)
        GamePhase.objects.filter(pk=phase.pk).update(has_submitted_orders=True)
        return response


def previous_order_phase(phase):
    return {
        "phase": {
            "id": phase.pk, "sequence": phase.sequence, "year": phase.year,
            "season": phase.season, "season_name": phase.get_season_display(),
            "phase_type": phase.phase_type, "phase_type_name": phase.get_phase_type_display(),
            "resolved_at": phase.resolved_at,
        },
        "orders": phase.resolved_orders_snapshot,
    }


class PreviousResolvedOrdersView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, game_id):
        game = get_object_or_404(visible_games(request.user), pk=game_id,
                                 status__in=["active", "finished"])
        from apps.games.history_views import center_summary

        phases = game.phases.filter(status="resolved")
        if game.status == "active":
            current = game.phases.filter(status="open").order_by("-sequence").first()
            phases = phases.filter(sequence__lt=current.sequence) if current else phases.none()
        # A turn contains movement, optional retreats and (in fall) optional winter.
        recent = list(phases.order_by("-sequence")[:3])
        phase = recent[0] if recent else None
        if phase is None or phase.resolved_orders_snapshot is None:
            return Response({"phase": None, "orders": [], "history_available": False})
        season = "fall" if phase.season == "winter" else phase.season
        earlier = []
        following = phase
        for candidate in recent[1:]:
            if (following.phase_type == "movement" or candidate.year != phase.year
                    or candidate.season != season or candidate.sequence + 1 != following.sequence):
                break
            earlier.append(previous_order_phase(candidate))
            following = candidate
        return Response({
            **previous_order_phase(phase), "history_available": True,
            "earlier_phases": earlier[::-1],
            "centers": center_summary(phase),
        })


class OrderListCreateView(EditableOrdersMixin, generics.ListCreateAPIView):
    serializer_class = OrderSerializer
    permission_classes = [IsAuthenticated]

    def get_game(self):
        return get_object_or_404(
            Game,
            id=self.kwargs["game_id"],
            players__user=self.request.user,
            status="active",
        )

    def get_phase(self):
        game = self.get_game()

        return get_object_or_404(
            GamePhase,
            game=game,
            status="open",
        )

    def get_queryset(self):
        phase = self.get_phase()

        return (
            Order.objects
            .filter(
                phase=phase,
                unit__owner__user=self.request.user,
            )
            .select_related(
                "unit",
                "origin_province",
                "origin_coast",
                "target_province",
                "target_coast",
            )
            .order_by("unit_id")
        )

    def get_serializer_context(self):
        context = super().get_serializer_context()

        game = self.get_game()
        phase = self.get_phase()

        context["game"] = game
        context["phase"] = phase

        return context

class MovementOrderCancelView(OrderListCreateView):
    http_method_names = ["delete", "options"]

    @phase_transaction
    def delete(self, request, game_id, order_id):
        game = lock_game(game_id)
        phase = get_object_or_404(
            GamePhase.objects.select_for_update(), pk=self.get_phase().pk,
            phase_type="movement", status="open", deadline__gt=timezone.now(),
        )
        player = get_object_or_404(GamePlayer, game=game, user=request.user)
        ensure_player_orders_editable(phase, player)
        order = get_object_or_404(Order, pk=order_id, phase=phase, unit__owner=player)
        order.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class RetreatOrderListCreateView(generics.ListCreateAPIView):
    serializer_class = RetreatOrderSerializer
    permission_classes = [IsAuthenticated]

    @phase_transaction
    def create(self, request, *args, **kwargs):
        lock_game(kwargs["game_id"])
        # Serialize submissions with each other and with manual/deadline
        # resolution. Recheck status after acquiring the phase lock.
        phase = get_object_or_404(
            GamePhase.objects.select_for_update(),
            pk=self.get_phase().pk, paused_at__isnull=True,
            status="open",
        )
        context = self.get_serializer_context()
        context["phase"] = phase
        serializer = self.get_serializer(data=request.data, context=context)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        GamePhase.objects.filter(pk=phase.pk).update(has_submitted_orders=True)

        # DISBAND (or a retreat collision) deletes the unit and its orders.
        # Return the saved decision snapshot, not a deleted model instance.
        data = dict(serializer.data)
        dislodged_ids = set(
            phase.game.units.filter(is_dislodged=True).values_list("id", flat=True)
        )
        decided_ids = set(
            Order.objects.filter(
                phase=phase, unit_id__in=dislodged_ids,
                order_type__in=("retreat", "disband"),
            ).values_list("unit_id", flat=True)
        )
        complete = bool(dislodged_ids) and decided_ids == dislodged_ids
        if complete:
            resolve_retreat_phase(phase)
        data["phase_resolved"] = complete
        return Response(data, status=status.HTTP_201_CREATED)

    def get_game(self):
        return get_object_or_404(
            Game,
            id=self.kwargs["game_id"],
            players__user=self.request.user,
            status="active",
        )

    def get_phase(self):
        game = self.get_game()

        return get_object_or_404(
            GamePhase,
            game=game,
            status="open",
            phase_type="retreat",
        )

    def get_queryset(self):
        phase = self.get_phase()

        return (
            Order.objects
            .filter(
                phase=phase,
                unit__owner__user=self.request.user,
            )
            .select_related(
                "unit",
                "origin_province",
                "origin_coast",
                "target_province",
                "target_coast",
            )
            .order_by("unit_id")
        )

    def get_serializer_context(self):
        context = super().get_serializer_context()

        context["game"] = self.get_game()
        context["phase"] = self.get_phase()

        return context


class AdjustmentOrderListCreateView(
    EditableOrdersMixin, generics.ListCreateAPIView
):
    serializer_class = AdjustmentOrderSerializer
    permission_classes = [IsAuthenticated]

    def get_game(self):
        return get_object_or_404(
            Game,
            id=self.kwargs["game_id"],
            players__user=self.request.user,
            status="active",
        )

    def get_player(self):
        game = self.get_game()

        return get_object_or_404(
            GamePlayer,
            game=game,
            user=self.request.user,
        )

    def get_phase(self):
        game = self.get_game()

        return get_object_or_404(
            GamePhase,
            game=game,
            status="open",
            phase_type="adjustment",
            season="winter",
        )

    def get_queryset(self):
        return (
            AdjustmentOrder.objects
            .filter(
                phase=self.get_phase(),
                player=self.get_player(),
            )
            .select_related(
                "province",
                "coast",
                "unit",
                "unit__province",
            )
            .order_by("id")
        )

    def get_serializer_context(self):
        context = super().get_serializer_context()

        context["game"] = self.get_game()
        context["phase"] = self.get_phase()
        context["player"] = self.get_player()

        return context

class AdjustmentStatusView(AdjustmentOrderListCreateView):
    http_method_names = ["get", "head", "options"]

    def get(self, request, *args, **kwargs):
        phase = self.get_phase()
        player = self.get_player()
        build_count = get_build_count(player)
        disband_count = get_disband_count(player)
        unit_count = player.units.filter(is_dislodged=False).count()
        delta = get_adjustment_delta(player)
        centers = []
        for province in get_available_build_centers(phase, player).prefetch_related("coasts"):
            coasts = list(province.coasts.all())
            fleet_coasts = [coast.code for coast in coasts if can_build_unit(player, province, "fleet", coast)]
            centers.append({
                "code": province.code, "name": province.name,
                "province_type": province.province_type,
                "coast_codes": [coast.code for coast in coasts],
                "army_allowed": can_build_unit(player, province, "army"),
                "fleet_allowed": bool(fleet_coasts) or can_build_unit(player, province, "fleet"),
                "fleet_coast_codes": fleet_coasts,
            })
        return Response({
            "phase_id": phase.id, "delta": delta,
            "supply_center_count": unit_count + delta, "unit_count": unit_count,
            "build_count": build_count, "disband_count": disband_count,
            **get_remaining_adjustments(phase, player),
            "buildable_home_centers": centers,
        })


class AdjustmentOrderCancelView(AdjustmentOrderListCreateView):
    http_method_names = ["delete", "options"]

    @phase_transaction
    def delete(self, request, *args, **kwargs):
        lock_game(kwargs["game_id"])
        # Use the same phase lock as resolution, then recheck its status.
        phase = get_object_or_404(
            GamePhase.objects.select_for_update(), pk=self.get_phase().pk,
            status="open", deadline__gt=timezone.now(),
        )
        ensure_player_orders_editable(phase, self.get_player())
        order = get_object_or_404(
            AdjustmentOrder, pk=kwargs["order_id"], phase=phase,
            player=self.get_player(),
        )
        order.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
