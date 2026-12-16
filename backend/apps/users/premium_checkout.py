from datetime import timedelta
from urllib.parse import urlsplit
from uuid import UUID

import stripe
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from .models import PremiumPurchase, User

CURRENCY = "czk"
CHECKOUT_LIFETIME = timedelta(hours=2)


class InvalidCheckout(Exception):
    pass


def stripe_sessions():
    client = stripe.StripeClient(
        settings.STRIPE_TEST_SECRET_KEY, max_network_retries=1, http_client=stripe.RequestsClient(timeout=10),
    )
    return client.v1.checkout.sessions


@transaction.atomic
def open_purchase(user_id):
    user = User.objects.select_for_update().get(pk=user_id)
    if user.is_premium:
        return None
    order = PremiumPurchase.objects.filter(user=user, closed_at__isnull=True).first()
    now = timezone.now()
    if order and order.stripe_session_id is None and now >= order.created_at + CHECKOUT_LIFETIME:
        # A session without a stored ID was never handed to the browser.
        PremiumPurchase.objects.filter(pk=order.pk, stripe_session_id__isnull=True).update(closed_at=now)
        order = PremiumPurchase.objects.filter(user=user, closed_at__isnull=True).first()
    return order or PremiumPurchase.objects.create(user=user, amount=settings.STRIPE_TEST_PREMIUM_CZK * 100)


def verify_session(order, session):
    session_id = session.get("id")
    if (not isinstance(session_id, str) or not session_id.startswith("cs_test_") or len(session_id) > 255
            or session.get("livemode") is not False or session.get("mode") != "payment"
            or session.get("client_reference_id") != str(order.pk)
            or session.get("amount_total") != order.amount or session.get("currency") != CURRENCY
            or (order.stripe_session_id is not None and order.stripe_session_id != session_id)):
        raise InvalidCheckout


def checkout_url(user_id):
    sessions = stripe_sessions()
    for _ in range(2):
        order = open_purchase(user_id)
        if order is None:
            return None
        if order.stripe_session_id is None:
            frontend = settings.EMAIL_VERIFICATION_FRONTEND_URL
            session = sessions.create({
                "mode": "payment",
                "allowed_payment_method_types": ["card"],
                "adaptive_pricing": {"enabled": False},
                "client_reference_id": str(order.pk),
                "expires_at": int((order.created_at + CHECKOUT_LIFETIME).timestamp()),
                "success_url": f"{frontend}/?premium=returned",
                "cancel_url": f"{frontend}/?premium=cancelled",
                "line_items": [{
                    "quantity": 1,
                    "price_data": {
                        "currency": CURRENCY,
                        "unit_amount": order.amount,
                        "product_data": {"name": "Diplomacie Premium (test)"},
                    },
                }],
            }, options={"idempotency_key": str(order.pk)}).to_dict()
            verify_session(order, session)
            PremiumPurchase.objects.filter(pk=order.pk, closed_at__isnull=True, stripe_session_id__isnull=True).update(
                stripe_session_id=session["id"],
            )
            order.refresh_from_db()
            if order.closed_at is not None or order.stripe_session_id != session["id"]:
                raise InvalidCheckout
        session = sessions.retrieve(order.stripe_session_id).to_dict()
        verify_session(order, session)
        if session.get("status") == "expired" and session.get("payment_status") == "unpaid":
            PremiumPurchase.objects.filter(pk=order.pk, closed_at__isnull=True).update(closed_at=timezone.now())
            continue
        if session.get("status") == "complete":
            return None
        url = session.get("url")
        parsed = urlsplit(url or "")
        if session.get("status") != "open" or parsed.scheme != "https" or parsed.netloc != "checkout.stripe.com":
            raise InvalidCheckout
        return url
    raise InvalidCheckout


def fulfill_checkout(event_session):
    try:
        order_id = UUID(event_session.get("client_reference_id", ""))
    except (ValueError, TypeError, AttributeError):
        return
    order = PremiumPurchase.objects.filter(pk=order_id).first()
    if not order or order.paid_at is not None:
        return
    verify_session(order, event_session)
    if not order.stripe_session_id:
        # The ID must be durably associated before the Checkout URL is returned.
        raise InvalidCheckout
    session = stripe_sessions().retrieve(order.stripe_session_id).to_dict()
    verify_session(order, session)
    if session.get("status") != "complete" or session.get("payment_status") != "paid":
        raise InvalidCheckout

    with transaction.atomic():
        user = User.objects.select_for_update().filter(pk=order.user_id).first()
        if user is None:
            return
        order = PremiumPurchase.objects.select_for_update().get(pk=order_id)
        if order.paid_at is not None:
            return
        if order.closed_at is not None:
            raise InvalidCheckout
        verify_session(order, session)
        user.account_type = User.AccountType.PREMIUM
        user.save(update_fields=["account_type"])
        order.closed_at = order.paid_at = timezone.now()
        order.save(update_fields=["closed_at", "paid_at"])
