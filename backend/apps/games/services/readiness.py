from django.utils import timezone
from django.utils.translation import gettext
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.games.models import PhaseReadiness
from apps.orders.models import Order
from apps.orders.services.adjustments import get_adjustment_delta, get_available_build_centers, get_remaining_adjustments


def required_player_ids(phase):
    if phase.phase_type == "movement":
        return set(phase.game.units.filter(is_dislodged=False, owner__isnull=False).values_list("owner_id", flat=True))
    if phase.phase_type == "adjustment":
        return {p.pk for p in phase.game.players.all() if get_adjustment_delta(p) != 0}
    return set()


def units_missing_orders(phase, player):
    orders = Order.objects.filter(phase=phase)
    if phase.phase_type == "retreat":
        orders = orders.filter(order_type__in=("retreat", "disband"))
    return player.units.filter(is_dislodged=phase.phase_type == "retreat").exclude(
        pk__in=orders.values("unit_id"),
    )


def pending_player_action(phase, player):
    if phase.paused_at:
        return None
    if phase.phase_type != "retreat" and PhaseReadiness.objects.filter(
        phase=phase, player=player, is_ready=True,
    ).exists():
        return None
    if phase.phase_type in ("movement", "retreat"):
        return phase.phase_type if units_missing_orders(phase, player).exists() else None
    if phase.phase_type == "adjustment":
        remaining = get_remaining_adjustments(phase, player)
        if remaining["disbands_remaining"]:
            return "disband"
        if remaining["builds_remaining"] and get_available_build_centers(phase, player).exists():
            return "build"
    return None


def readiness_status(game, phase, player):
    supported = bool(phase and not phase.paused_at and game.status == "active" and phase.status == "open"
                     and phase.phase_type in ("movement", "adjustment"))
    required = required_player_ids(phase) if supported else set()
    ready = set(PhaseReadiness.objects.filter(phase=phase, player_id__in=required,
                                             is_ready=True).values_list("player_id", flat=True))
    data = {
        "game_status": game.status,
        "paused": bool(phase and phase.paused_at),
        "deadline": phase.deadline if phase else None,
        "surrendered_count": game.players.filter(surrendered_at__isnull=False).count(),
        "phase": {"id": phase.pk, "sequence": phase.sequence, "phase_type": phase.phase_type} if phase else None,
        "readiness_supported": supported, "is_required": player.pk in required,
        "is_ready": player.pk in ready, "ready_count": len(ready), "required_count": len(required),
        "missing_order_count": 0, "builds_remaining": 0, "disbands_remaining": 0,
        "phase_resolved": False, "next_phase_id": None,
    }
    if supported and phase.phase_type == "movement":
        data["missing_order_count"] = units_missing_orders(phase, player).count()
    elif supported and phase.phase_type == "adjustment":
        data.update(get_remaining_adjustments(phase, player))
    return data


def ensure_player_orders_editable(phase, player):
    """Caller holds game/phase locks through validation AND the order write."""
    if player.surrendered_at is not None:
        raise PermissionDenied(gettext("Po vzdání hry už nemůžeš zadávat rozkazy."))
    if phase.paused_at or phase.game.status != "active" or phase.status != "open":
        raise ValidationError({"detail": gettext("Tato fáze již není otevřená.")})
    if phase.phase_type != "retreat" and PhaseReadiness.objects.filter(
        phase=phase, player=player, is_ready=True,
    ).exists():
        raise ValidationError({"detail": gettext("Nejdřív zruš připravenost, potom můžeš rozkazy změnit.")})


def set_ready(game, phase, player, ready):
    """Caller holds the game/phase locks for the complete transaction."""
    data = readiness_status(game, phase, player)
    if not data["readiness_supported"] or not data["is_required"]:
        raise ValidationError({"detail": gettext("V této fázi nemůžeš označit rozkazy jako hotové.")})
    if phase.deadline <= timezone.now():
        raise ValidationError({"detail": gettext("Lhůta pro tuto fázi již uplynula.")})
    if ready and data["disbands_remaining"]:
        raise ValidationError({"detail": gettext("Nejdřív zadej všechny povinné DISBAND rozkazy.")})
    PhaseReadiness.objects.update_or_create(phase=phase, player=player, defaults={
        "is_ready": ready, "ready_at": timezone.now() if ready else None,
    })
    data = readiness_status(game, phase, player)
    if ready and data["required_count"] > 0 and data["ready_count"] == data["required_count"]:
        # Import lazily: these remain the same adjudicators used by deadlines.
        from apps.orders.services.adjudication import resolve_movement_phase
        from apps.orders.services.adjustments import resolve_adjustment_phase
        resolver = resolve_movement_phase if phase.phase_type == "movement" else resolve_adjustment_phase
        resolver(phase)
        game.refresh_from_db()
        next_phase = game.phases.filter(status="open").first()
        data.update(phase_resolved=True, resolved_phase_id=phase.pk,
                    next_phase_id=next_phase.pk if next_phase else None, game_status=game.status)
    return data
