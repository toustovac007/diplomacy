from collections import Counter

from django.db.models import Q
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


def center_summary(phase):
    state = phase.resolved_state_snapshot
    if state is None:
        return None
    previous = phase.game.phases.filter(
        status="resolved", sequence__lt=phase.sequence
    ).order_by("-sequence").values_list("resolved_state_snapshot", flat=True).first()
    changes = []
    if previous is not None:
        owners = {c.get("province_code"): c.get("owner_country") for c in previous["supply_centers"]}
        for center in state["supply_centers"]:
            code = center.get("province_code")
            owner = center.get("owner_country")
            if code and code in owners and owners[code] != owner:
                changes.append({"code": code, "name": center.get("province_name"),
                                "before": owners[code], "after": owner})
    return {"before": board_counts(previous), "after": board_counts(state), "changes": changes}


def history_phase(phase, *, include_counts=False):
    data = {
        **GamePhaseSerializer(phase).data,
        "orders_available": phase.has_orders if hasattr(phase, "has_orders") else phase.resolved_orders_snapshot is not None,
        "state_available": phase.has_state if hasattr(phase, "has_state") else phase.resolved_state_snapshot is not None,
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
            phases = phases.annotate(
                has_orders=Q(resolved_orders_snapshot__isnull=False),
                has_state=Q(resolved_state_snapshot__isnull=False),
            ).defer("resolved_orders_snapshot")
            if not include_counts:
                phases = phases.defer("resolved_state_snapshot")
            return Response({
                "phases": [history_phase(phase, include_counts=include_counts) for phase in phases.iterator()],
            })
        phase = get_object_or_404(phases, pk=phase_id)
        return Response({
            "phase": history_phase(phase),
            "centers": center_summary(phase),
            "orders": phase.resolved_orders_snapshot,
            "state": phase.resolved_state_snapshot,
            "orders_available": phase.resolved_orders_snapshot is not None,
            "state_available": phase.resolved_state_snapshot is not None,
        })
