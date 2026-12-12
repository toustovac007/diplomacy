from django.conf import settings
from django.utils.translation import gettext
import unicodedata
from rest_framework import serializers

from .models import Game, GamePlayer, GamePhase, Unit
from .services.supply_centers import get_supply_center_count

from apps.games.models import (
    Game,
    GamePlayer,
    GamePhase,
    Unit,
    SupplyCenterOwnership,
)


class GamePlayerSerializer(serializers.ModelSerializer):
    preferences_submitted = serializers.SerializerMethodField()

    def get_preferences_submitted(self, player):
        from .services.country_draft import valid_preferences
        return valid_preferences(player.country_preferences, player.game)

    token_stake = serializers.IntegerField(source="token_reservation.amount", read_only=True, default=None)
    token_status = serializers.CharField(source="token_reservation.status", read_only=True, default=None)
    token_payout = serializers.IntegerField(source="token_reservation.payout", read_only=True, default=None)
    username = serializers.CharField(
        source="user.username",
        read_only=True
    )

    country_name = serializers.CharField(
        source="get_country_display",
        read_only=True
    )

    class Meta:
        model = GamePlayer
        fields = (
            "id",
            "username",
            "country",
            "country_name",
            "joined_at",
            "surrendered_at",
            "token_stake", "token_status", "token_payout", "preferences_submitted",
        )




class GamePhaseSerializer(serializers.ModelSerializer):
    season_name = serializers.CharField(
        source="get_season_display",
        read_only=True
    )

    phase_type_name = serializers.CharField(
        source="get_phase_type_display",
        read_only=True
    )

    class Meta:
        model = GamePhase
        fields = (
            "id",
            "sequence",
            "year",
            "season",
            "season_name",
            "phase_type",
            "phase_type_name",
            "status",
            "deadline",
            "started_at",
            "resolved_at",
        )


class UnitSerializer(serializers.ModelSerializer):
    is_supply_center = serializers.BooleanField(source="province.is_supply_center", read_only=True)
    province_type = serializers.CharField(source="province.province_type", read_only=True)
    is_dislodged = serializers.BooleanField(read_only=True)

    owner_username = serializers.CharField(
        source="owner.user.username",
        read_only=True,
        default=None,
    )

    country = serializers.CharField(
        source="owner.country",
        read_only=True,
        default=None,
    )

    country_name = serializers.SerializerMethodField()

    def get_country_name(self, unit):
        if unit.owner_id is not None:
            return unit.owner.get_country_display()
        return gettext("Neutrální armáda") if unit.unit_type == "army" else gettext("Neutrální flotila")

    province = serializers.CharField(
        source="province.code",
        read_only=True,
    )

    province_name = serializers.CharField(
        source="province.name",
        read_only=True,
    )

    province_code = serializers.CharField(
        source="province.code",
        read_only=True,
    )

    coast = serializers.CharField(
        source="coast.code",
        read_only=True,
        allow_null=True,
    )

    unit_type_name = serializers.CharField(
        source="get_unit_type_display",
        read_only=True,
    )

    class Meta:
        model = Unit
        fields = (
            "id",
            "owner_username",
            "country",
            "country_name",
            "unit_type",
            "unit_type_name",
            "is_dislodged",
            "province",
            "province_name",
            "province_code",
            "province_type",
            "is_supply_center",
            "coast",
        )


class SupplyCenterOwnershipSerializer(serializers.ModelSerializer):
    province_code = serializers.CharField(
        source="province.code",
        read_only=True,
    )

    province_name = serializers.CharField(
        source="province.name",
        read_only=True,
    )

    owner_country = serializers.SerializerMethodField()

    def get_owner_country(self, obj):
        if obj.owner_id is None:
            return None

        return obj.owner.country

    class Meta:
        model = SupplyCenterOwnership

        fields = (
            "province_code",
            "province_name",
            "owner_country",
        )


class GameSerializer(serializers.ModelSerializer):
    map_info = serializers.SerializerMethodField()
    join_token_stake = serializers.SerializerMethodField()

    def get_map_info(self, game):
        from apps.maps.definitions.catalog import map_summary
        return map_summary(game.map_key)

    def get_join_token_stake(self, game):
        from apps.users.tokens import required_stake
        request = self.context.get("request")
        return required_stake(game, request.user) if request and request.user.is_authenticated else game.token_stake

    waiting_expires_at = serializers.SerializerMethodField()
    token_pot_remaining = serializers.SerializerMethodField()

    def get_waiting_expires_at(self, game):
        from .services.lifecycle import lobby_expires_at
        return lobby_expires_at(game).isoformat() if game.status == "waiting" else None

    def get_token_pot_remaining(self, game):
        from django.db.models import Sum
        from .models import GameStake
        if game.tokens_settled_at is not None:
            return 0
        return GameStake.objects.filter(player__game=game, status__in=["locked", "forfeited"]).aggregate(
            total=Sum("amount"))["total"] or 0
    turn_duration_minutes = serializers.IntegerField(min_value=1, max_value=10080, required=False)

    def validate_name(self, value):
        if any(unicodedata.category(character).startswith("C") for character in value):
            raise serializers.ValidationError(
                gettext("Název hry nesmí obsahovat řídicí ani neviditelné formátovací znaky.")
            )
        return value

    def validate_token_stake(self, value):
        if value < Game.MIN_NEW_GAME_STAKE:
            raise serializers.ValidationError(
                gettext("Minimální vklad do nové hry je %(minimum)s tokenů.")
                % {"minimum": Game.MIN_NEW_GAME_STAKE}
            )
        return value

    def to_representation(self, instance):
        data = super().to_representation(instance)
        request = self.context.get("request")
        membership = instance.players.filter(user=request.user).first() if request and request.user.is_authenticated else None
        if membership:
            data["invite_code"] = str(instance.invite_code)
            if instance.country_draft and instance.status == "waiting":
                data["country_preferences"] = membership.country_preferences
            data["manual_resolve_allowed"] = bool(
                settings.ALLOW_MANUAL_PHASE_RESOLVE and instance.creator_id == request.user.id
                and membership.surrendered_at is None
                and instance.status == "active" and data["current_phase"]
                and data["current_phase"]["status"] == "open"
            )
        return data

    winner = GamePlayerSerializer(read_only=True)
    result_type = serializers.CharField(read_only=True, allow_null=True)
    draw_participants = GamePlayerSerializer(many=True, read_only=True)
    finished_at = serializers.DateTimeField(read_only=True)
    winner_supply_center_count = serializers.SerializerMethodField()

    def get_winner_supply_center_count(self, obj):
        return get_supply_center_count(obj.winner) if obj.winner_id else None

    creator = serializers.CharField(
        source="creator.username",
        read_only=True
    )

    players = GamePlayerSerializer(
        many=True,
        read_only=True
    )

    units = UnitSerializer(
        many=True,
        read_only=True,
    )

    supply_centers = SupplyCenterOwnershipSerializer(
        source="supply_center_ownerships",
        many=True,
        read_only=True,
    )

    current_phase = serializers.SerializerMethodField()

    class Meta:
        model = Game
        fields = (
            "id",
            "name",
            "map_key", "map_info", "join_token_stake",
            "creator",
            "status",
            "turn_duration_minutes",
            "max_players",
            "is_public",
            "gunboat", "country_draft",
            "token_stake", "scoring", "token_pot", "tokens_settled_at",
            "token_pot_remaining", "waiting_expires_at", "inactive_phase_count", "termination_reason",
            "movement_duration_minutes",
            "retreat_duration_minutes",
            "adjustment_duration_minutes",
            "created_at",
            "players",
            "units",
            "supply_centers",
            "current_phase",
            "winner",
            "winner_supply_center_count",
            "finished_at",
            "result_type",
            "draw_participants",
        )

        read_only_fields = (
            "id",
            "creator",
            "status",
            "created_at",
            "players",
            "token_pot", "tokens_settled_at",
            "inactive_phase_count", "termination_reason",
        )

    def create(self, validated_data):
        from .services.creation import create_game
        user = self.context["request"].user
        # Legacy API clients may still submit one duration; deadlines use only
        # the three phase settings after creation.
        legacy_duration = validated_data.get("turn_duration_minutes")
        if legacy_duration is not None:
            for phase_type in ("movement", "retreat", "adjustment"):
                validated_data.setdefault(f"{phase_type}_duration_minutes", legacy_duration)

        return create_game(user, validated_data)

    @staticmethod
    def open_phase(game):
        if hasattr(game, "open_phases"):
            return next(iter(game.open_phases), None)
        return game.phases.filter(status="open").order_by("-sequence").first()

    def get_current_phase(self, game):
        phase = self.open_phase(game)
        return GamePhaseSerializer(phase).data if phase else None


class MyGameListSerializer(GameSerializer):
    pending_action = serializers.SerializerMethodField()
    unread_count = serializers.IntegerField(read_only=True)

    class Meta(GameSerializer.Meta):
        fields = (*GameSerializer.Meta.fields, "pending_action", "unread_count")

    def get_pending_action(self, game):
        from .services.readiness import pending_player_action

        phase = self.open_phase(game)
        if game.status != "active" or not phase:
            return None
        member = next((p for p in game.players.all() if p.user_id == self.context["request"].user.pk), None)
        return pending_player_action(phase, member) if member and member.surrendered_at is None else None


class PublicGameSerializer(serializers.ModelSerializer):
    map_info = serializers.SerializerMethodField()
    join_token_stake = serializers.SerializerMethodField()
    get_map_info = GameSerializer.get_map_info
    get_join_token_stake = GameSerializer.get_join_token_stake
    creator = serializers.CharField(source="creator.username", read_only=True)
    players = GamePlayerSerializer(many=True, read_only=True)

    class Meta:
        model = Game
        fields = ("id", "name", "map_key", "map_info", "join_token_stake", "creator", "status", "players", "max_players", "is_public",
                  "movement_duration_minutes", "retreat_duration_minutes", "adjustment_duration_minutes",
                  "token_stake", "scoring", "token_pot", "gunboat", "country_draft")


class JoinByCodeSerializer(serializers.Serializer):
    invite_code = serializers.UUIDField()

