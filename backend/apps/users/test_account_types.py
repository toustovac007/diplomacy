from datetime import timedelta

from django.core.cache import cache
from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.games.models import Game, GamePlayer, GameStake

from .email_verification import mark_verified
from .models import TokenEntry, User
from .tokens import process_token_refills, refill_or_schedule, wallet_snapshot


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class AccountTypeTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)

    def test_registration_cannot_grant_premium_and_new_users_default_to_basic(self):
        response = self.client.post("/api/users/register/", {
            "username": "basic-player", "email": "basic@example.test", "password": "Bamboo!river83-moon",
            "account_type": "premium", "is_premium": True,
        })
        self.assertEqual(response.status_code, 201)
        user = User.objects.get(username="basic-player")
        self.assertEqual(user.account_type, User.AccountType.BASIC)
        self.assertFalse(user.is_premium)
        self.assertEqual(User.objects.create_user(username="direct", email="direct@example.test").account_type,
                         User.AccountType.BASIC)

    def test_account_type_is_read_only_in_authenticated_profile(self):
        for account_type in User.AccountType.values:
            user = User.objects.create_user(username=account_type, email=f"{account_type}@example.test",
                                           account_type=account_type)
            mark_verified(user)
            self.client.force_authenticate(user)
            self.assertEqual(self.client.get("/api/users/me/").data["account_type"], account_type)
            self.assertEqual(self.client.patch("/api/users/me/", {"account_type": "premium"}).status_code, 400)
            user.refresh_from_db()
            self.assertEqual(user.account_type, account_type)
            self.assertEqual(user.is_premium, account_type == "premium")

    def test_database_rejects_unknown_account_types(self):
        user = User.objects.create_user(username="valid", email="valid@example.test")
        with self.assertRaises(IntegrityError), transaction.atomic():
            User.objects.filter(pk=user.pk).update(account_type="staff")

    def test_account_minimum_is_reported_and_refilled_without_repeating_the_grant(self):
        for account_type, minimum in (("basic", 300), ("premium", 500)):
            user = User.objects.create_user(username=account_type, email=f"{account_type}@example.test",
                                           account_type=account_type, tokens_available=100)
            self.assertEqual(wallet_snapshot(user.pk)["minimum"], minimum)
            now = timezone.now()
            with transaction.atomic():
                locked = User.objects.select_for_update().get(pk=user.pk)
                refill_or_schedule(locked, now)
                refill_or_schedule(locked, now)
            self.assertEqual(wallet_snapshot(user.pk)["total"], minimum)
            self.assertEqual(TokenEntry.objects.get(user=user, kind="refill").available_delta, minimum - 100)

    def test_premium_refill_counts_frozen_stakes_and_preserves_48_hour_cooldown(self):
        now = timezone.now()
        user = User.objects.create_user(username="premium", email="premium@example.test", account_type="premium",
                                       tokens_available=100, last_token_refill_at=now)
        game = Game.objects.create(name="Frozen premium balance", creator=user)
        player = GamePlayer.objects.create(game=game, user=user)
        GameStake.objects.create(player=player, amount=300)
        with transaction.atomic():
            refill_or_schedule(User.objects.select_for_update().get(pk=user.pk), now)
        self.assertEqual(wallet_snapshot(user.pk)["total"], 400)
        self.assertEqual(wallet_snapshot(user.pk)["refill_due_at"], now + timedelta(days=2))
        self.assertEqual(process_token_refills(now=now + timedelta(hours=47)), 0)
        self.assertEqual(process_token_refills(now=now + timedelta(days=2)), 1)
        self.assertEqual(process_token_refills(now=now + timedelta(days=2)), 0)
        self.assertEqual(wallet_snapshot(user.pk)["total"], 500)
        self.assertEqual(TokenEntry.objects.get(user=user, kind="refill").available_delta, 100)

    def test_delayed_refill_uses_current_account_type(self):
        now = timezone.now()
        user = User.objects.create_user(username="changed", email="changed@example.test", account_type="premium",
                                       tokens_available=350, last_token_refill_at=now)
        with transaction.atomic():
            refill_or_schedule(User.objects.select_for_update().get(pk=user.pk), now)
        User.objects.filter(pk=user.pk).update(account_type="basic")
        self.assertEqual(process_token_refills(now=now + timedelta(days=2)), 0)
        self.assertEqual(wallet_snapshot(user.pk)["minimum"], 300)
        self.assertEqual(wallet_snapshot(user.pk)["total"], 350)
        self.assertIsNone(wallet_snapshot(user.pk)["refill_due_at"])


class AccountTypeMigrationTests(TransactionTestCase):
    def test_existing_users_become_premium_once_and_later_users_remain_basic(self):
        executor = MigrationExecutor(connection)
        latest = executor.loader.graph.leaf_nodes()
        before = [("users", "0006_alter_tokenentry_kind")]
        executor.migrate(before)
        try:
            old_user = executor.loader.project_state(before).apps.get_model("users", "User")
            users = [old_user.objects.create(username=f"legacy-{index}", email=f"legacy-{index}@example.test",
                                            is_active=active, is_staff=staff, tokens_available=321 + index)
                     for index, (active, staff) in enumerate(((True, False), (False, False), (True, True)))]
            MigrationExecutor(connection).migrate(latest)
            for index, old in enumerate(users):
                user = User.objects.get(pk=old.pk)
                self.assertEqual(user.account_type, User.AccountType.PREMIUM)
                self.assertEqual(user.tokens_available, 321 + index)
                self.assertEqual(user.is_active, old.is_active)
                self.assertEqual(user.is_staff, old.is_staff)
            new = User.objects.create_user(username="after-migration", email="after@example.test")
            self.assertEqual(new.account_type, User.AccountType.BASIC)
            MigrationExecutor(connection).migrate(latest)
            new.refresh_from_db()
            self.assertEqual(new.account_type, User.AccountType.BASIC)
        finally:
            MigrationExecutor(connection).migrate(latest)

