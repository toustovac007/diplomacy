from datetime import timedelta

from django.db.models import Count, Prefetch, Q
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.games.models import Game, GamePhase, GamePlayer
from apps.users.models import User
from .models import Ticket, AdminEvent
from .views import PrivateView


def number(value):
    if not value.isascii() or not value.isdecimal() or len(value) > 18 or int(value) < 1:
        raise ValidationError()
    return int(value)


class Administration(PrivateView):
    staff = True

    def get(self, request, section):
        now = timezone.now()
        online = Q(is_active=True, last_seen_at__gte=now - timedelta(minutes=5))
        overdue = Q(status="active", phases__status="open", phases__paused_at__isnull=True, phases__deadline__lt=now)
        if section == "overview":
            return Response({
                **User.objects.aggregate(players=Count("pk"), online=Count("pk", filter=online),
                                         guests=Count("pk", filter=Q(guest_code__isnull=False))),
                **Game.objects.aggregate(**{
                    status: Count("pk", filter=Q(status=status))
                    for status in ("active", "waiting", "finished")
                }),
                "pausedGames": Game.objects.filter(status="active", phases__status="open", phases__paused_at__isnull=False).count(),
                "overdue": Game.objects.filter(overdue).distinct().count(),
                "reports": Ticket.objects.filter(state="new").count(),
            })

        params = request.query_params
        page = number(params.get("page", "1"))
        if page > 1000000:
            raise ValidationError()
        term = params.get("q", "").strip()
        if len(term) > 100:
            raise ValidationError()
        mode = params.get("filter", "")
        if section == "audit":
            events = AdminEvent.objects.all()
            if term:
                events = events.filter(Q(name__icontains=term) | Q(actor_name__icontains=term) |
                                       Q(reason__icontains=term) | Q(action__icontains=term))
            return Response({"total": events.count(), "items": list(events.values(
                "id", "created", "actor_name", "name", "target_id", "target", "action", "reason",
                "before", "after")[(page - 1) * 20:page * 20])})
        if section == "players":
            filters = {"online": online, "guests": Q(guest_code__isnull=False),
                       "staff": Q(is_staff=True), "disabled": Q(is_active=False)}
            rows = User.objects.all()
            search = Q(username__icontains=term)
        else:
            filters = {s: Q(status=s) for s in ("waiting", "active", "finished")}
            filters["overdue"] = overdue
            filters["pausedGames"] = Q(status="active", phases__status="open", phases__paused_at__isnull=False)
            rows = Game.objects.all()
            if params.get("player"):
                rows = rows.filter(players__user_id=number(params["player"]))
            search = Q(name__icontains=term) | Q(creator__username__icontains=term) | Q(map_key__icontains=term)
        if mode:
            if mode not in filters:
                raise ValidationError()
            rows = rows.filter(filters[mode])
        if term.startswith("#"):
            rows = rows.filter(pk=number(term[1:]))
        elif term:
            rows = rows.filter(search)
        rows = rows.distinct().order_by("-pk")
        total = rows.count()
        rows = rows[(page - 1) * 20:page * 20]
        if section == "players":
            items = list(rows.annotate(
                active_games=Count("game_memberships", filter=Q(game_memberships__game__status="active",
                                                                 game_memberships__surrendered_at__isnull=True)),
            ).values("id", "username", "last_seen_at", "date_joined", "is_staff", "is_active",
                     "tokens_available", "account_type", "suspended_until", "is_superuser", "active_games", guest=Q(guest_code__isnull=False)))
        else:
            rows = rows.select_related("creator").only(
                "name", "status", "map_key", "creator__username", "is_public", "gunboat",
                "max_players", "created_at",
            ).prefetch_related(
                Prefetch("players", queryset=GamePlayer.objects.select_related("user").only(
                    "game_id", "user__username", "surrendered_at",
                ).order_by("pk")),
                Prefetch("phases", queryset=GamePhase.objects.filter(status="open").only(
                    "game_id", "deadline", "paused_at").order_by("-sequence"), to_attr="current"),
            )
            items = []
            for game in rows:
                deadline = game.current[0].deadline if game.current and game.status == "active" else None
                items.append(dict(id=game.pk, name=game.name, status=game.status, map=game.map_key,
                                  creator=game.creator.username, public=game.is_public, gunboat=game.gunboat,
                                  deadline=deadline, overdue=bool(deadline and not game.current[0].paused_at and deadline < now),
                                  paused=bool(game.current and game.current[0].paused_at),
                                  phase=game.current[0].pk if game.current else None,
                                  maximum=game.max_players, created=game.created_at,
                                  players=[dict(id=p.user_id, name=p.user.username, left=bool(p.surrendered_at))
                                           for p in game.players.all()]))
        return Response({"items": items, "total": total})
