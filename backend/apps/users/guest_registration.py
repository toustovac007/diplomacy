"""Convert the same guest after proof of email ownership, without a second token grant."""
from datetime import timedelta
import secrets

from django.conf import settings
from django.core.mail import send_mail
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.crypto import salted_hmac
from django.utils.translation import gettext, override
from django.views.decorators.debug import sensitive_variables
from rest_framework import serializers
from rest_framework.exceptions import Throttled
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from .email_verification import allow_request, mark_verified
from .guest import locked_guest
from .models import EmailVerification, User
from .serializers import RegisterSerializer
from .throttles import VerificationRequestThrottle


def pin_digest(user, email, pin):
    return salted_hmac("guest-registration", f"{user.pk}:{email}:{pin}", algorithm="sha256").hexdigest()


class EmailInput(serializers.Serializer):
    email = serializers.EmailField(max_length=254)


class GuestOnly(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and request.user.is_guest


class GuestEmailView(APIView):
    permission_classes = [GuestOnly]
    throttle_classes = [VerificationRequestThrottle]

    @sensitive_variables()
    def post(self, request):
        data = EmailInput(data=request.data)
        data.is_valid(raise_exception=True)
        email = data.validated_data["email"].lower()
        if not allow_request(email, "guest_email", 5):
            raise Throttled()
        with transaction.atomic():
            user = locked_guest(request)
            proof, _ = EmailVerification.objects.select_for_update().get_or_create(user=user)
            now = timezone.now()
            if proof.last_sent_at and proof.last_sent_at > now - timedelta(minutes=1):
                raise Throttled(wait=60)
            # Reveal email availability only after the recipient proves ownership.
            pin = f"{secrets.randbelow(100_000_000):08d}"
            try:
                with override(user.email_language):
                    sent = send_mail(
                        gettext("[Diplomacie] Registrace hosta"),
                        gettext("Potvrď registraci hosta kódem %(pin)s. Platí 15 minut. "
                                "Kód nikomu nesděluj. Pokud jsi o registraci nežádal, zprávu ignoruj.") % {"pin": pin},
                        settings.DEFAULT_FROM_EMAIL, [email],
                    )
            except Exception:
                sent = 0
            if sent != 1:
                return Response({"detail": "delivery_failed"}, status=503)
            proof.email = email
            proof.token_digest = pin_digest(user, email, pin)
            proof.expires_at = now + timedelta(minutes=15)
            proof.last_sent_at = now
            proof.save()
        return Response(status=204)


class GuestRegistrationView(APIView):
    permission_classes = [GuestOnly]

    @sensitive_variables()
    def post(self, request):
        if not allow_request(request.user.pk, "guest_registration", 10):
            raise Throttled()
        data = RegisterSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        email = data.validated_data["email"]
        pin = request.data.get("pin")
        if not isinstance(pin, str) or len(pin) != 8 or not pin.isascii() or not pin.isdigit():
            return Response({"detail": "invalid_pin"}, status=400)
        try:
            with transaction.atomic():
                user = locked_guest(request)
                proof = EmailVerification.objects.select_for_update().filter(user=user, email=email).first()
                if (not proof or not proof.expires_at or proof.expires_at <= timezone.now()
                        or proof.consumed_at or not secrets.compare_digest(
                            proof.token_digest or "", pin_digest(user, email, pin))):
                    return Response({"detail": "invalid_pin"}, status=400)
                if User.objects.filter(email__iexact=email).exists():
                    return Response({"detail": "email_unavailable"}, status=409)
                user.username = data.validated_data["username"]
                user.email = email
                user.set_password(data.validated_data["password"])
                user.guest_code = user.guest_resume_digest = user.guest_recovery_digest = None
                user.save(update_fields=["username", "email", "password", "guest_code",
                                         "guest_resume_digest", "guest_recovery_digest"])
                mark_verified(user)
                user.guest_devices.all().delete()
                proof.delete()
                refresh = RefreshToken.for_user(user)
        except IntegrityError:
            return Response({"detail": "account_conflict"}, status=409)
        return Response({"access": str(refresh.access_token), "refresh": str(refresh)},
                        headers={"Cache-Control": "no-store"})
