from django.db import transaction
from django.db.models import Count, F, OuterRef, Prefetch, Q, Subquery
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils.translation import gettext

from rest_framework import generics, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Game, GamePlayer, GamePhase
from .serializer import GameSerializer, MyGameListSerializer, PublicGameSerializer, JoinByCodeSerializer
from apps.chats.models import ChatMessage
from apps.users.tokens import lock_users, reserve_stake
from .services.lifecycle import cancel_waiting_game
from .services.participation import check_game_participation_limit, visible_games
from apps.users.permissions import RegisteredOnly
from .services.phase_lock import lock_game, phase_transaction
from .services.country_draft import assign_drafted_countries

import random


from .services.game_setup import create_starting_units

from apps.games.services.supply_centers import (
    initialize_supply_centers,
)

from .services.phase_manager import (
    create_phase,
)

class GameListCreateView(generics.ListCreateAPIView):
    serializer_class = GameSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        if self.request.method == "POST":
            return [RegisteredOnly()]
        return super().get_permissions()

    def get_serializer_class(self):
        return MyGameListSerializer if self.request.method in ("GET", "HEAD") else GameSerializer

    def get_queryset(self):
        user = self.request.user
        unread = (
            ChatMessage.objects.filter(
                Q(conversation__memberships__last_read_at__isnull=True)
                | Q(created_at__gt=F("conversation__memberships__last_read_at")),
                conversation__memberships__player__user=user,
                conversation__memberships__player__surrendered_at__isnull=True,
                conversation__game_id=OuterRef("pk"),
                conversation__game__gunboat=False,
                conversation__game__status__in=("active", "finished"),
            )
            .exclude(sender__user=user)
            .order_by().values("conversation__game_id").annotate(total=Count("pk")).values("total")
        )
        return (
            visible_games(user).distinct()
            .annotate(unread_count=Coalesce(Subquery(unread), 0))
            .prefetch_related("players__user", "players__token_reservation", Prefetch(
                "phases", queryset=GamePhase.objects.filter(status="open").order_by("-sequence"), to_attr="open_phases",
            ))
            .order_by("-created_at")
        )


class MapCatalogView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from apps.maps.definitions.catalog import MAP_CHOICES, map_summary
        return Response([{**map_summary(key), "can_create": not request.user.is_guest and (key == "standard" or request.user.is_premium)}
                         for key, _ in MAP_CHOICES])


class PublicGameListView(generics.ListAPIView):
    serializer_class = PublicGameSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return (
            Game.objects
            .filter(status="waiting", is_public=True)
            .exclude(players__user=self.request.user)
            .distinct()
            .prefetch_related("players__user", "players__token_reservation")
            .order_by("-created_at")
        )


class JoinGameView(APIView):
    permission_classes = [IsAuthenticated]

    def get_game(self, request, game_id):
        return lock_game(game_id, is_public=True)

    @phase_transaction
    def post(self, request, game_id=None):
        game = self.get_game(request, game_id)

        if game.status != "waiting":
            return Response(
                {"detail": gettext("Do této hry už se nelze připojit.")},
                status=status.HTTP_400_BAD_REQUEST
            )

        if GamePlayer.objects.filter(
            game=game,
            user=request.user
        ).exists():
            return Response(
                {"detail": gettext("V této hře už jsi.")},
                status=status.HTTP_400_BAD_REQUEST
            )

        if game.players.count() >= game.max_players:
            return Response(
                {"detail": gettext("Hra je plná.")},
                status=status.HTTP_400_BAD_REQUEST
            )

        user = lock_users([request.user.pk])[request.user.pk]
        check_game_participation_limit(user)
        player = GamePlayer.objects.create(game=game, user=user)
        reserve_stake(game, player, locked_user=user)

        serializer = GameSerializer(game, context={"request": request})

        return Response(
            serializer.data,
            status=status.HTTP_200_OK
        )


class JoinByCodeView(JoinGameView):
    def get_game(self, request, game_id):
        serializer = JoinByCodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return lock_game(**serializer.validated_data)


class GameDetailView(generics.RetrieveDestroyAPIView):
    def retrieve(self, request, *args, **kwargs):
        response = super().retrieve(request, *args, **kwargs)
        data = response.data
        if data.get("status") in ("active", "finished"):
            from apps.maps.rules import map_geography
            data["geography"] = map_geography(data["map_key"], data.get("current_phase"))
        return response

    serializer_class = GameSerializer
    permission_classes = [IsAuthenticated]

    @phase_transaction
    def destroy(self, request, *args, **kwargs):
        cancel_waiting_game(kwargs["pk"], actor=request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)

    def get_queryset(self):
        return (
            visible_games(self.request.user)
            .distinct()
            .prefetch_related("players__user", "players__token_reservation")
        )


class StartGameView(APIView):
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request, game_id):
        game = get_object_or_404(
            Game.objects.select_for_update(),
            id=game_id
        )

        if game.creator != request.user:
            return Response(
                {
                    "detail": gettext("Hru může spustit pouze její zakladatel.")
                },
                status=status.HTTP_403_FORBIDDEN
            )

        if game.status != "waiting":
            return Response(
                {
                    "detail": gettext("Tuto hru už nelze spustit.")
                },
                status=status.HTTP_400_BAD_REQUEST
            )

        players = list(
            game.players.select_for_update().all()
        )

        if len(players) < 2:
            return Response(
                {
                    "detail": gettext("Pro spuštění hry jsou potřeba alespoň 2 hráči.")
                },
                status=status.HTTP_400_BAD_REQUEST
            )

        if len(players) > game.max_players:
            return Response({"detail": gettext("Počet hráčů přesahuje kapacitu hry.")}, status=status.HTTP_400_BAD_REQUEST)

        available_countries = [code for code, _ in game.map_definition.countries]

        assigned_countries = assign_drafted_countries(players) if game.country_draft else random.sample(
            available_countries,
            len(players)
        )

        for player, country in zip(
            players,
            assigned_countries
        ):
            player.country = country
            player.save(update_fields=["country"])

        game.status = "active"
        game.save(update_fields=["status"])

        create_starting_units(game)

        initialize_supply_centers(game)

        create_phase(
            game=game,
            sequence=1,
            year=game.map_definition.initial_year,
            season="spring",
            phase_type="movement",
        )

        serializer = GameSerializer(game, context={"request": request})

        return Response(
            serializer.data,
            status=status.HTTP_200_OK
        )
