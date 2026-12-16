import hashlib
import hmac
import json
import time
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest import skipUnless
from unittest.mock import patch

import stripe
from django.core.cache import cache
from django.db import connection, connections
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from .models import PremiumPurchase, User
from .premium_checkout import fulfill_checkout, open_purchase


def session_payload(order, **overrides):
    return {
        "id": "cs_test_checkout", "object": "checkout.session", "mode": "payment", "livemode": False,
        "client_reference_id": str(order.pk), "amount_total": order.amount, "currency": "czk",
        "status": "complete", "payment_status": "paid", **overrides,
    }


def stripe_session(payload):
    return stripe.checkout.Session.construct_from(payload, "sk_test_fixture")


@override_settings(STRIPE_TEST_CHECKOUT_ENABLED=True, STRIPE_TEST_PREMIUM_CZK=79,
                   STRIPE_TEST_WEBHOOK_SECRET="whsec_unit_test")
class PremiumCheckoutTests(APITestCase):
    checkout = "/api/users/premium/checkout/"
    webhook = "/api/users/premium/webhook/"

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        email = "checkout@example.test"
        self.user = User.objects.create_user(username="checkout", email=email, email_verified_at=timezone.now(),
                                             email_verified_for=email)
        self.client.force_authenticate(self.user)

    def deliver(self, session, *, secret="whsec_unit_test", age=0):
        body = json.dumps({"id": "evt_test", "livemode": False, "type": "checkout.session.completed",
                           "data": {"object": session}}).encode()
        timestamp = int(time.time()) - age
        signature = hmac.new(secret.encode(), str(timestamp).encode() + b"." + body, hashlib.sha256).hexdigest()
        return self.client.post(self.webhook, body, content_type="application/json",
                                HTTP_STRIPE_SIGNATURE=f"t={timestamp},v1={signature}")

    @override_settings(STRIPE_TEST_CHECKOUT_ENABLED=False)
    def test_feature_disabled_by_default_configuration(self):
        self.assertNotIn("premium_test_price_czk", self.client.get("/api/users/me/").data)
        self.assertEqual(self.client.post(self.checkout).status_code, 404)
        self.assertEqual(self.client.post(self.webhook).status_code, 404)

    @patch("apps.users.premium_checkout.stripe_sessions")
    def test_checkout_uses_server_price_and_reuses_one_order(self, factory):
        self.assertEqual(self.client.get("/api/users/me/").data["premium_test_price_czk"], 79)
        self.assertEqual(self.client.post(self.checkout, {"amount": 1}, format="json").status_code, 400)
        self.assertFalse(PremiumPurchase.objects.exists())
        sessions = factory.return_value
        url = "https://checkout.stripe.com/c/pay/cs_test_checkout"

        def open_session(order):
            return stripe_session(session_payload(order, url=url, status="open", payment_status="unpaid"))

        def create(params, *, options):
            order = PremiumPurchase.objects.get(user=self.user)
            self.assertEqual(params["allowed_payment_method_types"], ["card"])
            self.assertEqual(params["line_items"][0]["price_data"]["unit_amount"], 7900)
            self.assertEqual(options["idempotency_key"], str(order.pk))
            return open_session(order)

        sessions.create.side_effect = create
        sessions.retrieve.side_effect = lambda _: open_session(PremiumPurchase.objects.get(user=self.user))
        self.assertEqual(self.client.post(self.checkout).data, {"url": url})
        self.assertEqual(self.client.post(self.checkout).data, {"url": url})
        sessions.create.assert_called_once()
        self.user.refresh_from_db()
        self.assertFalse(self.user.is_premium)

    @patch("apps.users.premium_checkout.stripe_sessions")
    def test_signed_webhook_checks_provider_state_and_grants_once(self, factory):
        order = PremiumPurchase.objects.create(user=self.user, amount=7900, stripe_session_id="cs_test_checkout")
        session = session_payload(order)
        retrieve = factory.return_value.retrieve
        self.client.force_authenticate(None)
        self.assertEqual(self.deliver(session, secret="wrong").status_code, 400)
        self.assertEqual(self.deliver(session, age=400).status_code, 400)
        self.assertEqual(self.deliver({**session, "livemode": True}).status_code, 400)
        self.assertEqual(self.deliver({**session, "id": "cs_test_other"}).status_code, 400)
        retrieve.assert_not_called()
        for invalid in ({"payment_status": "unpaid"}, {"currency": "usd"}, {"amount_total": 1}):
            retrieve.return_value = stripe_session({**session, **invalid})
            self.assertEqual(self.deliver(session).status_code, 400)
        self.user.refresh_from_db()
        self.assertFalse(self.user.is_premium)

        retrieve.return_value = stripe_session(session)
        self.assertEqual(self.deliver(session).status_code, 204)
        order.refresh_from_db()
        confirmed_at = order.paid_at
        self.assertIsNotNone(confirmed_at)
        retrieve.reset_mock()
        self.assertEqual(self.deliver(session).status_code, 204)
        retrieve.assert_not_called()
        order.refresh_from_db()
        self.user.refresh_from_db()
        self.assertEqual(order.paid_at, confirmed_at)
        self.assertTrue(self.user.is_premium)
        self.assertEqual(self.user.tokens_available, 1000)


@skipUnless(connection.vendor == "postgresql", "Requires PostgreSQL row locking")
@override_settings(STRIPE_TEST_PREMIUM_CZK=79)
class PremiumCheckoutConcurrencyTests(TransactionTestCase):
    def test_two_requests_share_one_purchase_and_grant_premium_once(self):
        user = User.objects.create_user(username="parallel-checkout", email="parallel@example.test")
        start = Barrier(2)

        def reserve():
            try:
                start.wait(timeout=10)
                return open_purchase(user.pk).pk
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            ids = [pool.submit(reserve) for _ in range(2)]
            self.assertEqual(ids[0].result(timeout=15), ids[1].result(timeout=15))
        order = PremiumPurchase.objects.get(user=user)
        order.stripe_session_id = "cs_test_checkout"
        order.save(update_fields=["stripe_session_id"])
        session = session_payload(order)
        confirmed = Barrier(2)
        writes = []
        save_user = User.save

        def retrieve(_):
            confirmed.wait(timeout=10)
            return stripe_session(session)

        def record_save(account, *args, **kwargs):
            writes.append(account.pk)
            return save_user(account, *args, **kwargs)

        def deliver():
            try:
                fulfill_checkout(session)
            finally:
                connections.close_all()

        with patch("apps.users.premium_checkout.stripe_sessions") as factory, patch.object(User, "save", record_save):
            factory.return_value.retrieve.side_effect = retrieve
            with ThreadPoolExecutor(max_workers=2) as pool:
                deliveries = [pool.submit(deliver) for _ in range(2)]
                for delivery in deliveries:
                    delivery.result(timeout=15)
        self.assertEqual(writes, [user.pk])
        user.refresh_from_db()
        self.assertTrue(user.is_premium)
