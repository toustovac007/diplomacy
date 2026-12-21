from django.db import transaction
from django.http import Http404
from django.utils import timezone

from apps.games.models import GamePhase
from apps.games.services.phase_lock import lock_phase

from apps.orders.services.adjudication import (
    AdjudicationError,
    resolve_movement_phase,
)

from apps.orders.services.retreat import (
    RetreatError,
    resolve_retreat_phase,
)

from apps.orders.services.adjustments import (
    AdjustmentError,
    resolve_adjustment_phase,
)


def resolve_now(phase):
    if phase.phase_type == "movement":
        return resolve_movement_phase(phase)
    if phase.phase_type == "retreat":
        return resolve_retreat_phase(phase)
    if phase.phase_type == "adjustment":
        return resolve_adjustment_phase(phase, allow_automatic_disbands=True)
    raise AdjudicationError("Unknown phase type")


def process_expired_phases(now=None):
    if now is None:
        now = timezone.now()

    phases = list(
        GamePhase.objects
        .filter(
            status="open",
            deadline__lte=now, paused_at__isnull=True,
        )
        .only("id", "game_id", "phase_type")
        .order_by("deadline", "id")
    )

    results = []

    for phase in phases:
        try:
            with transaction.atomic():
                locked = lock_phase(phase)
                if locked.status != "open" or locked.paused_at or locked.deadline > now:
                    continue
                resolve_now(locked)

            results.append(
                {
                    "phase_id": phase.id,
                    "game_id": phase.game_id,
                    "phase_type": phase.phase_type,
                    "status": "resolved",
                }
            )

        except (
            Http404, GamePhase.DoesNotExist, AdjudicationError,
            RetreatError,
            AdjustmentError,
        ) as error:
            results.append(
                {
                    "phase_id": phase.id,
                    "game_id": phase.game_id,
                    "phase_type": phase.phase_type,
                    "status": "error",
                    "detail": str(error),
                }
            )

    return results