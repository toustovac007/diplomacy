from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from django.db.models import Q
from django.utils.translation import gettext
from rest_framework import generics
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.settings import api_settings
from .throttles import LoginThrottle, RegisterThrottle, RefreshThrottle
from rest_framework.response import Response
from rest_framework.views import APIView

from .serializers import LanguagePreferenceSerializer, RegisterSerializer
from .authentication import VerifiedTokenObtainPairSerializer, VerifiedTokenRefreshSerializer
from .throttles import VerificationRequestThrottle
from .email_verification import REQUEST_MESSAGE, request_verification


class RegisterView(generics.CreateAPIView):
    serializer_class = RegisterSerializer
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [RegisterThrottle, VerificationRequestThrottle]

    def create(self, request, *args, **kwargs):
        data = self.get_serializer(data=request.data)
        data.is_valid(raise_exception=True)
        user = data.save()
        request_verification(user.pk)
        return Response({"detail": str(REQUEST_MESSAGE)}, status=201,
                        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


class LoginView(TokenObtainPairView):
    throttle_classes = [LoginThrottle]
    serializer_class = VerifiedTokenObtainPairSerializer


class RefreshView(TokenRefreshView):
    throttle_classes = [RefreshThrottle]
    serializer_class = VerifiedTokenRefreshSerializer


class LogoutInput(serializers.Serializer):
    refresh = serializers.CharField(write_only=True)


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if request.user.is_guest:
            device = request.auth.get("guest_device")
            if device is None:
                request.user.guest_resume_digest = None
                request.user.save(update_fields=["guest_resume_digest"])
            else:
                request.user.guest_devices.filter(pk=device).delete()
            return Response(status=204)
        data = LogoutInput(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            token = RefreshToken(data.validated_data["refresh"])
        except TokenError:
            # Idempotent logout for expired/already-revoked tokens.
            return Response(status=204)
        if str(token[api_settings.USER_ID_CLAIM]) != str(request.user.pk):
            raise PermissionDenied(gettext("Cannot revoke another user's session."))
        token.blacklist()
        return Response(status=204)


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response({
            "username": request.user.username,
            "email": request.user.email,
            "is_staff": request.user.is_staff and not request.user.is_guest,
            "account_type": "guest" if request.user.is_guest else request.user.account_type,
            **({"guest_code": request.user.guest_code,
                "has_recovery": bool(request.user.guest_recovery_digest)} if request.user.is_guest else {}),
            "preferred_language": request.user.preferred_language,
            **({"premium_test_price_czk": settings.STRIPE_TEST_PREMIUM_CZK}
               if settings.STRIPE_TEST_CHECKOUT_ENABLED and request.user.is_email_verified else {}),
        }, headers={"Cache-Control": "no-store"})

    def patch(self, request):
        data = LanguagePreferenceSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        request.user.preferred_language = data.validated_data["preferred_language"]
        request.user.save(update_fields=["preferred_language"])
        return self.get(request)


class TokensView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from .tokens import wallet_snapshot
        return Response(wallet_snapshot(request.user.pk), headers={"Cache-Control": "no-store"})


class PresenceView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        from .models import User

        now = timezone.now()
        # Multiple tabs share one timestamp. Avoid a write on every tab switch.
        User.objects.filter(pk=request.user.pk).filter(
            Q(last_seen_at__isnull=True) | Q(last_seen_at__lt=now - timedelta(seconds=45))
        ).update(last_seen_at=now)
        return Response(status=204)


class PublicStatsView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        from apps.games.models import Game
        from apps.maps.definitions.catalog import available_maps
        from .models import User

        maps = available_maps()
        return Response({
            "games": Game.objects.exclude(status="finished").count(),
            "online": User.objects.filter(
                is_active=True, last_seen_at__gte=timezone.now() - timedelta(minutes=5)
            ).count(),
            "maps": len(maps),
            "max_players": max(len(board.countries) for board in maps),
        }, headers={"Cache-Control": "public, max-age=30"})


class RankingView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        from django.db.models import F
        from .tokens import account_balances
        leaders = account_balances().filter(is_active=True, email_verified_at__isnull=False,
                                             email__iexact=F("email_verified_for"))
        leaders = leaders.order_by("-tokens_total", "pk")[:10]
        return Response([{"rank": rank, "username": user.username,
                          "available": user.tokens_available, "frozen": user.tokens_frozen,
                          "total": user.tokens_total}
                         for rank, user in enumerate(leaders, 1)], headers={"Cache-Control": "no-store"})


class PublicProfileView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def get(self, request):
        from django.db.models import Count, F, Q
        from django.shortcuts import get_object_or_404
        from .models import User
        user = get_object_or_404(User, username=request.query_params.get("username", ""),
                                 is_active=True, guest_code__isnull=True, email_verified_at__isnull=False,
                                 email__iexact=F("email_verified_for"))
        stats = user.game_memberships.filter(game__is_public=True, game__status="finished").aggregate(
            games=Count("pk", distinct=True),
            wins=Count("pk", filter=Q(game__winner_id=F("pk")), distinct=True),
            draws=Count("pk", filter=Q(draw_results__id=F("game_id")), distinct=True),
            surrenders=Count("pk", filter=Q(surrendered_at__isnull=False), distinct=True),
        )
        return Response({"username": user.username, **stats}, headers={"Cache-Control": "no-store"})
