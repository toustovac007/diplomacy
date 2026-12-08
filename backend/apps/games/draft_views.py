from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils.translation import gettext
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Game, GamePlayer
from .services.country_draft import valid_preferences


class CountryPreferencesSerializer(serializers.Serializer):
    preferences = serializers.ListField(child=serializers.CharField(), min_length=2, max_length=15)

    def validate_preferences(self, value):
        if not valid_preferences(value, self.context.get("game")):
            raise serializers.ValidationError(gettext("Seřaď všechny národy této mapy právě jednou."))
        return value


class CountryPreferencesView(APIView):
    permission_classes = [IsAuthenticated]

    def player(self, request, game_id, *, lock=False):
        games = Game.objects.select_for_update() if lock else Game.objects.all()
        game = get_object_or_404(games, pk=game_id)
        player = get_object_or_404(GamePlayer, game=game, user=request.user)
        if game.status != "waiting" or not game.country_draft:
            raise ValidationError({
                "detail": gettext("Preference lze upravit jen v čekajícím lobby s draftováním národů."),
            })
        return player

    def get(self, request, game_id):
        player = self.player(request, game_id)
        return Response({"preferences": player.country_preferences,
                         "submitted": valid_preferences(player.country_preferences, player.game)})

    @transaction.atomic
    def put(self, request, game_id):
        # Same game-row lock as start/join/delete: a saved draft cannot race the start.
        player = self.player(request, game_id, lock=True)
        serializer = CountryPreferencesSerializer(data=request.data, context={"game": player.game})
        serializer.is_valid(raise_exception=True)
        player.country_preferences = serializer.validated_data["preferences"]
        player.save(update_fields=["country_preferences"])
        return Response({"preferences": player.country_preferences, "submitted": True})
