import uuid
from datetime import timedelta

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from apps.games.models import GameStake
from apps.games.services.deadlines import resolve_now, AdjudicationError, RetreatError, AdjustmentError
from apps.games.services.lifecycle import cancel_waiting_game
from apps.games.services.phase_lock import lock_game
from apps.games.services.tokens import refund_stake
from apps.users.models import TokenEntry, User
from apps.users.tokens import lock_users
from .models import AdminEvent
from .views import PrivateView


class Command(serializers.Serializer):
    action = serializers.ChoiceField(choices=["tokens", "premium", "block", "unblock",
                                             "pause", "resume", "extend", "resolve", "cancel"])
    reason = serializers.CharField(min_length=3, max_length=500)
    request_id = serializers.UUIDField()
    amount = serializers.IntegerField(min_value=-1000000, max_value=1000000, default=0)
    phase = serializers.IntegerField(required=False, allow_null=True)
    balance = serializers.IntegerField(required=False)
    members = serializers.IntegerField(required=False)


def user_state(user):
    return {"tokens": user.tokens_available, "active": user.is_active, "account": user.account_type,
            "until": user.suspended_until.isoformat() if user.suspended_until else None}


def change_user(user, command):
    action, amount = command["action"], command["amount"]
    if user.is_staff or user.is_superuser:
        raise PermissionDenied()
    if action == "tokens" and amount and user.tokens_available == command.get("balance") and user.tokens_available + amount >= 0:
        user.tokens_available += amount
        user.save(update_fields=["tokens_available"])
        TokenEntry.objects.create(user=user, kind="admin", available_delta=amount)
    elif action == "premium" and not user.is_guest and not user.is_premium:
        user.account_type = "premium"
        user.save(update_fields=["account_type"])
    elif action == "block" and user.is_active and 0 <= amount <= 8760:
        user.is_active = False
        user.suspended_until = timezone.now() + timedelta(hours=amount) if amount else None
        user.save(update_fields=["is_active", "suspended_until"])
    elif action == "unblock" and not user.is_active:
        user.is_active, user.suspended_until = True, None
        user.save(update_fields=["is_active", "suspended_until"])
    else:
        raise ValidationError()


def expire_blocks():
    for pk in User.objects.filter(is_active=False, suspended_until__lte=timezone.now()).values_list("pk", flat=True):
        with transaction.atomic():
            user = User.objects.select_for_update().filter(pk=pk, is_active=False,
                                                          suspended_until__lte=timezone.now()).first()
            if user:
                before = user_state(user)
                user.is_active, user.suspended_until = True, None
                user.save(update_fields=["is_active", "suspended_until"])
                AdminEvent.objects.create(actor_name="System", action="expire", target="players", target_id=pk,
                                          name=user.username, reason="—", before=before, after=user_state(user),
                                          request_id=uuid.uuid4())


def cancel_active(game, phase, now):
    stakes = list(GameStake.objects.filter(player__game=game).select_related("player"))
    if (game.tokens_settled_at or sum(s.amount for s in stakes) != game.token_pot or
            any(s.status not in {"locked", "forfeited", "refunded"} for s in stakes)):
        raise ValidationError()
    users = lock_users([s.player.user_id for s in stakes])
    for stake in stakes:
        user = users[stake.player.user_id]
        if stake.status == "forfeited":
            # The frozen balance was already debited when the player was eliminated.
            user.tokens_available += stake.amount
            user.save(update_fields=["tokens_available"])
            TokenEntry.objects.create(user=user, game=game, kind="refund", available_delta=stake.amount)
            stake.status, stake.payout = "refunded", stake.amount
            stake.save(update_fields=["status", "payout"])
        else:
            refund_stake(game, stake, user)
    phase.status, phase.resolved_at = "cancelled", now
    phase.save(update_fields=["status", "resolved_at"])
    game.draw_proposals.filter(status="open").update(status="cancelled", resolved_at=now)
    game.status, game.termination_reason = "finished", "admin_cancel"
    game.finished_at = game.tokens_settled_at = now
    game.save(update_fields=["status", "termination_reason", "finished_at", "tokens_settled_at"])


def game_state(game, phase):
    return {"status": game.status, "pot": game.token_pot, "phase": phase.pk if phase else None,
            "deadline": phase.deadline.isoformat() if phase else None, "paused": bool(phase and phase.paused_at)}


def change_game(game, command):
    action, hours = command["action"], command["amount"]
    phase = game.phases.select_for_update().filter(status="open").first()
    before = game_state(game, phase)
    now = timezone.now()
    if action == "cancel" and game.players.count() != command.get("members"):
        raise ValidationError()
    if action == "cancel" and game.status == "waiting" and not command.get("phase"):
        cancel_waiting_game(game.pk)
        return before, {"status": "cancelled"}
    if game.status != "active" or not phase or phase.pk != command.get("phase"):
        raise ValidationError()
    if action == "pause" and not phase.paused_at and phase.deadline > now:
        phase.paused_at = now
        phase.save(update_fields=["paused_at"])
    elif action == "resume" and phase.paused_at:
        phase.deadline += now - phase.paused_at
        phase.paused_at = None
        phase.save(update_fields=["deadline", "paused_at"])
    elif action == "extend" and 1 <= hours <= 720:
        phase.deadline = max(phase.deadline, phase.paused_at or now) + timedelta(hours=hours)
        phase.save(update_fields=["deadline"])
    elif action == "resolve" and not phase.paused_at:
        resolve_now(phase)
    elif action == "cancel":
        cancel_active(game, phase, now)
    else:
        raise ValidationError()
    game.refresh_from_db()
    return before, game_state(game, game.phases.filter(status="open").first())


class AdminAction(PrivateView):
    staff = True

    @transaction.atomic
    def post(self, request, section, pk):
        payload = Command(data=request.data)
        payload.is_valid(raise_exception=True)
        cmd = payload.validated_data
        obj = lock_game(pk) if section == "games" else get_object_or_404(User.objects.select_for_update(), pk=pk)
        if AdminEvent.objects.filter(request_id=cmd["request_id"]).exists():
            raise ValidationError()
        if section == "players":
            name, before = obj.username, user_state(obj)
            change_user(obj, cmd)
            after = user_state(obj)
        else:
            name = obj.name
            try:
                before, after = change_game(obj, cmd)
            except (AdjudicationError, AdjustmentError, RetreatError, ValueError) as error:
                raise ValidationError() from error
        event = AdminEvent.objects.create(actor=request.user, actor_name=request.user.username,
                                          action=cmd["action"], target=section, target_id=pk, name=name,
                                          reason=cmd["reason"], before=before, after=after, request_id=cmd["request_id"])
        return Response({"id": event.pk})
