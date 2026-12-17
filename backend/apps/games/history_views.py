from collections import Counter

from django.shortcuts import get_object_or_404
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .services.participation import visible_games
from .serializer import GamePhaseSerializer


def board_counts(snapshot):
    if snapshot is None:
        return None
    units = Counter(row["country"] for row in snapshot["units"] if row.get("country"))
    centers = Counter(row["owner_country"] for row in snapshot["supply_centers"] if row.get("owner_country"))
    return {
        country: {"units": units[country], "centers": centers[country]}
        for country in sorted(units.keys() | centers.keys())
    }


def history_phase(phase, *, include_counts=False):
    data = {
        **GamePhaseSerializer(phase).data,
        "orders_available": phase.resolved_orders_snapshot is not None,
        "state_available": phase.resolved_state_snapshot is not None,
    }
    if include_counts:
        data["counts"] = board_counts(phase.resolved_state_snapshot)
    return data


class GameHistoryView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, game_id, phase_id=None):
        game = get_object_or_404(
            visible_games(request.user), pk=game_id,
            status__in=["active", "finished"],
        )
        phases = game.phases.filter(status="resolved").order_by("sequence")
        if phase_id is None:
            include_counts = request.query_params.get("include") == "counts"
            return Response({
                "phases": [history_phase(phase, include_counts=include_counts) for phase in phases.iterator()],
            })
        phase = get_object_or_404(phases, pk=phase_id)
        return Response({
            "phase": history_phase(phase),
            "orders": phase.resolved_orders_snapshot,
            "state": phase.resolved_state_snapshot,
            "orders_available": phase.resolved_orders_snapshot is not None,
            "state_available": phase.resolved_state_snapshot is not None,
        })
