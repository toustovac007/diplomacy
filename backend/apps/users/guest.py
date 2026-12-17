"""Anonymous browser binding. The display number is never a credential."""
import hashlib
import secrets

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils.translation import get_language
from rest_framework.exceptions import APIException
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from .models import User
from .throttles import GuestCreationThrottle, GuestLoginThrottle

COOKIE = "diplomacie_guest"
LIFETIME = 30 * 24 * 60 * 60
INITIAL_TOKENS = 500


def digest(secret):
    return hashlib.sha256(secret.encode()).hexdigest()


def create_guest(secret):
    for _ in range(5):
        try:
            with transaction.atomic():
                # Keep the public alias independent of the private profile number.
                guest = User(
                    username=f"Host-{secrets.token_hex(4)}",
                    guest_code=str(100_000_000 + secrets.randbelow(900_000_000)),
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


class GuestView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [GuestLoginThrottle]

    def post(self, request):
        # Require a non-simple request so cross-origin forms cannot replace a binding.
        if request.headers.get("X-Requested-With") != "XMLHttpRequest":
            return Response(status=403)
        secret = request.get_signed_cookie(COOKIE, default=None, max_age=LIFETIME)
        guest = secret and User.objects.filter(
            guest_resume_digest=digest(secret), guest_code__isnull=False, is_active=True,
        ).first()
        if not guest:
            throttle = GuestCreationThrottle()
            if not throttle.allow_request(request, self):
                self.throttled(request, throttle.wait())
            secret = secrets.token_urlsafe(32)
            guest = create_guest(secret)

        refresh = RefreshToken.for_user(guest)
        refresh["guest"] = True
        response = Response({"access": str(refresh.access_token), "refresh": str(refresh)},
                            headers={"Cache-Control": "no-store"})
        response.set_signed_cookie(COOKIE, secret, max_age=LIFETIME, path=request.path,
                                   httponly=True, secure=not settings.DEBUG, samesite="Strict")
        return response
