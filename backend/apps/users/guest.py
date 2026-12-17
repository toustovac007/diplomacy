"""Anonymous browser binding. Either private recovery code grants access."""
import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils.translation import get_language
from django.urls import reverse
from django.utils import timezone
from django.utils.crypto import salted_hmac
from django.views.decorators.debug import sensitive_variables
from rest_framework import serializers
from rest_framework.exceptions import APIException, PermissionDenied, Throttled
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from .authentication import require_session
from .email_verification import allow_request
from .guest_words import generate_phrase, normalize
from .models import GuestDevice, User
from .throttles import GuestCreationThrottle, GuestLoginThrottle

COOKIE = "diplomacie_guest"
LIFETIME = 30 * 24 * 60 * 60
INITIAL_TOKENS = 500


def digest(secret):
    return hashlib.sha256(secret.encode()).hexdigest()


def new_number():
    return str(100_000_000 + secrets.randbelow(900_000_000))


def create_guest(secret):
    for _ in range(5):
        try:
            with transaction.atomic():
                # Keep the public alias independent of the private profile number.
                guest = User(
                    username=f"Host-{secrets.token_hex(4)}",
                    guest_code=new_number(),
                    guest_resume_digest=digest(secret),
                    preferred_language=get_language(),
                    tokens_available=INITIAL_TOKENS,
                )
                guest.set_unusable_password()
                guest.save(force_insert=True)
                return guest
        except IntegrityError:
            # Unique constraints arbitrate concurrent alias / code collisions.
            continue
    raise APIException()


def session_response(guest, *, secret=None, device=None):
    refresh = RefreshToken.for_user(guest)
    refresh["guest"] = True
    if device:
        refresh["guest_device"] = device.pk
    response = Response({"access": str(refresh.access_token), "refresh": str(refresh)},
                        headers={"Cache-Control": "no-store"})
    if secret:
        response.set_signed_cookie(COOKIE, secret, max_age=LIFETIME, path=reverse("guest"),
                                   httponly=True, secure=not settings.DEBUG, samesite="Strict")
    return response


class GuestView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [GuestLoginThrottle]

    def post(self, request):
        if request.headers.get("X-Requested-With") != "XMLHttpRequest":
            return Response(status=403)
        secret = request.get_signed_cookie(COOKIE, default=None, max_age=LIFETIME)
        if secret:
            key = digest(secret)
            guest = User.objects.filter(guest_resume_digest=key, guest_code__isnull=False, is_active=True).first()
            if guest:
                return session_response(guest, secret=secret)
            device = GuestDevice.objects.select_related("user").filter(
                resume_digest=key, expires_at__gt=timezone.now(), user__is_active=True,
                user__guest_code__isnull=False,
            ).first()
            if device:
                # A concurrent logout or phrase replacement may have revoked this device.
                if not GuestDevice.objects.filter(pk=device.pk, expires_at__gt=timezone.now()).update(
                    expires_at=timezone.now() + timedelta(seconds=LIFETIME),
                ):
                    return Response(status=403)
                return session_response(device.user, secret=secret, device=device)

        throttle = GuestCreationThrottle()
        if not throttle.allow_request(request, self):
            self.throttled(request, throttle.wait())
        secret = secrets.token_urlsafe(32)
        return session_response(create_guest(secret), secret=secret)


def phrase_digest(guest_code, phrase):
    return salted_hmac("guest-recovery", f"{guest_code}:{normalize(phrase)}", algorithm="sha256").hexdigest()


def words_key(words):
    return "v2:" + salted_hmac("guest-words", normalize(words), algorithm="sha256").hexdigest()


def legacy_matches(words):
    # Old hashes included each guest's number. Only unconverted rows need checking.
    old = User.objects.filter(guest_recovery_digest__isnull=False, guest_code__isnull=False).exclude(
        guest_recovery_digest__startswith="v2:",
    ).values_list("pk", "guest_code", "guest_recovery_digest")
    return [pk for pk, code, key in old.iterator() if secrets.compare_digest(phrase_digest(code, words), key)]


def locked_guest_by_words(words):
    key = words_key(words)
    guests = User.objects.select_for_update().filter(guest_code__isnull=False, is_active=True)
    user = guests.filter(guest_recovery_digest=key).first()
    if user:
        return user
    matches = legacy_matches(words)
    if len(matches) != 1:
        return None
    user = guests.filter(pk=matches[0]).first()
    if not user or user.guest_recovery_digest != phrase_digest(user.guest_code, words):
        return None
    user.guest_recovery_digest = key
    user.save(update_fields=["guest_recovery_digest"])
    return user


def locked_guest(request):
    user = User.objects.select_for_update().get(pk=request.user.pk)
    if not user.is_guest or not user.is_active:
        raise PermissionDenied()
    require_session(user, request.auth)
    return user


class RecoveryWordsView(APIView):
    @transaction.atomic
    def post(self, request):
        user = locked_guest(request)
        previous = user.guest_code
        replacing = bool(user.guest_recovery_digest)
        for _ in range(5):
            words = generate_phrase()
            key = words_key(words)
            number = new_number() if replacing else previous
            if (replacing and number == previous) or key == user.guest_recovery_digest or legacy_matches(words):
                continue
            try:
                with transaction.atomic():
                    user.guest_code = number
                    user.guest_recovery_digest = key
                    user.save(update_fields=["guest_code", "guest_recovery_digest"])
                break
            except IntegrityError:
                continue
        else:
            raise APIException()
        # Replacing a lost phrase also disconnects other devices.
        device_id = request.auth.get("guest_device")
        others = user.guest_devices.all()
        if device_id is not None:
            others = others.exclude(pk=device_id)
            user.guest_resume_digest = None
        others.delete()
        user.save(update_fields=["guest_resume_digest"])
        return Response({"words": words, "guest_code": user.guest_code}, headers={"Cache-Control": "no-store"})


class RecoveryInput(serializers.Serializer):
    code = serializers.RegexField(r"^[1-9][0-9]{8}$", required=False, write_only=True)
    words = serializers.CharField(max_length=128, write_only=True, required=False)
    remember = serializers.BooleanField(default=False)

    def validate(self, attrs):
        if ("code" in attrs) == ("words" in attrs):
            raise serializers.ValidationError("invalid_recovery")
        if "words" in attrs and len(normalize(attrs["words"]).split()) != 4:
            raise serializers.ValidationError("invalid_recovery")
        return attrs


class RecoverGuestView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [GuestLoginThrottle]

    @sensitive_variables()
    def post(self, request):
        if request.headers.get("X-Requested-With") != "XMLHttpRequest":
            return Response(status=403)
        data = RecoveryInput(data=request.data)
        data.is_valid(raise_exception=True)
        code = data.validated_data.get("code")
        words = data.validated_data.get("words")
        remember = data.validated_data["remember"]
        ip = GuestLoginThrottle().get_ident(request)
        if not allow_request(ip, "recover_ip", 30):
            raise Throttled()
        if not allow_request(code or words_key(words), "recover_code", 12):
            raise Throttled()
        with transaction.atomic():
            if code:
                user = User.objects.select_for_update().filter(guest_code=code, is_active=True).first()
            else:
                user = locked_guest_by_words(words)
            if not user:
                return Response({"detail": "invalid_recovery"}, status=400)
            secret = secrets.token_urlsafe(32) if remember else None
            now = timezone.now()
            user.guest_devices.filter(expires_at__lte=now).delete()
            device = user.guest_devices.create(
                resume_digest=digest(secret) if secret else None,
                expires_at=now + (timedelta(seconds=LIFETIME) if remember else timedelta(hours=12)),
            )
            return session_response(user, device=device, secret=secret)
