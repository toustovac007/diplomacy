import stripe
from django.conf import settings
from django.http import Http404
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from .premium_checkout import InvalidCheckout, checkout_url, fulfill_checkout


class PremiumCheckoutThrottle(UserRateThrottle):
    scope = "premium_checkout"


class PremiumCheckoutView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [PremiumCheckoutThrottle]

    def post(self, request):
        if not settings.STRIPE_TEST_CHECKOUT_ENABLED:
            raise Http404
        if not request.user.is_email_verified:
            return Response(status=403)
        if request.data:
            return Response(status=400)
        if request.user.is_premium:
            return Response(status=409)
        try:
            url = checkout_url(request.user.pk)
        except (InvalidCheckout, stripe.StripeError):
            return Response(status=503)
        if url is None:
            return Response(status=409)
        return Response({"url": url}, headers={"Cache-Control": "no-store"})


class StripeWebhookView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = []

    def post(self, request):
        if not settings.STRIPE_TEST_CHECKOUT_ENABLED:
            raise Http404
        signature = request.headers.get("Stripe-Signature")
        if not signature:
            return Response(status=400)
        try:
            event = stripe.Webhook.construct_event(
                request.body, signature, settings.STRIPE_TEST_WEBHOOK_SECRET,
            ).to_dict()
        except (ValueError, stripe.SignatureVerificationError):
            return Response(status=400)
        if event.get("livemode") is not False:
            return Response(status=400)
        if event.get("type") == "checkout.session.completed":
            session = (event.get("data") or {}).get("object")
            if not isinstance(session, dict) or session.get("object") != "checkout.session":
                return Response(status=400)
            try:
                fulfill_checkout(session)
            except InvalidCheckout:
                return Response(status=400)
            except stripe.StripeError:
                return Response(status=503)
        return Response(status=204)
