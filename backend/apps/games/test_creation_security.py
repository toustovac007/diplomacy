from datetime import timedelta
from unittest import skipUnless
from unittest.mock import patch
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from django.core.cache import cache
from django.db import connection, connections
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APITestCase, APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.users.models import User
from apps.users.email_verification import mark_verified
from apps.maps.models import Province
from .models import Game, GamePlayer, GameStake, SupplyCenterOwnership, Unit


def make_user(username):
    user = User.objects.create_user(username=username, email=f"{username}@example.test", password="Bamboo!river83-moon")
    mark_verified(user)
    return user


def existing_games(user, count, status="waiting", **settings):
    games = [Game.objects.create(name=f"Existing {number}", creator=user, status=status, **settings)
             for number in range(count)]
    GamePlayer.objects.bulk_create([GamePlayer(game=game, user=user) for game in games])
    Game.objects.filter(pk__in=[game.pk for game in games]).update(created_at=timezone.now()-timedelta(days=1))
    return games


@override_settings(GAME_CREATE_COOLDOWN_SECONDS=10, GAME_MAX_OPEN_PARTICIPATIONS=20)
class GameCreationSecurityTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.user = make_user("creator")
        self.client.credentials(HTTP_AUTHORIZATION="Bearer "+str(RefreshToken.for_user(self.user).access_token))

    def create(self, **data):
        return self.client.post("/api/games/", {"name":"Test", **data}, format="json")

    def test_success_then_cooldown_with_retry_after_and_exact_boundary(self):
        start = timezone.now()
        with patch("apps.games.services.creation.timezone.now", return_value=start):
            first = self.create()
            second = self.create()
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 429)
        self.assertEqual(second["Retry-After"], "10")
        self.assertEqual(Game.objects.count(), 1)
        self.assertEqual(GamePlayer.objects.get().user, self.user)
        cache.clear()
        with patch("apps.games.services.creation.timezone.now", return_value=start+timedelta(seconds=9.5)):
            response = self.create()
        self.assertEqual(response.status_code,429)
        self.assertEqual(response["Retry-After"],"1")
        with patch("apps.games.services.creation.timezone.now", return_value=start+timedelta(seconds=10)):
            self.assertEqual(self.create().status_code,201)

    def test_waiting_and_surviving_active_memberships_count_together(self):
        existing_games(self.user, 17)
        center_only, retreat_only, eliminated, surrendered = existing_games(self.user, 4, "active")
        existing_games(self.user, 3, "finished")
        province = Province.objects.create(code="QCT", name="Quota test", province_type="inland", is_supply_center=True)
        for game in (center_only, surrendered):
            SupplyCenterOwnership.objects.create(game=game, province=province, owner=game.players.get())
        Unit.objects.create(game=retreat_only, province=province, owner=retreat_only.players.get(),
                            unit_type="army", is_dislodged=True)
        surrendered.players.update(surrendered_at=timezone.now())
        other = make_user("other")
        joined, _ = existing_games(other, 2)
        GamePlayer.objects.create(game=joined, user=self.user)

        response = self.create()
        self.assertEqual(response.status_code, 409)
        self.assertIn("20", str(response.data))
        Game.objects.filter(pk=center_only.pk).update(status="finished")
        created = self.create(status="finished", creator=other.username)
        self.assertEqual(created.status_code, 201)
        self.assertEqual((created.data["status"], created.data["creator"]), ("waiting", self.user.username))
        self.assertTrue(GamePlayer.objects.filter(game=eliminated, user=self.user).exists())

    @override_settings(GAME_CREATE_COOLDOWN_SECONDS=0)
    def test_script_of_one_hundred_requests_cannot_create_more_than_twenty_games(self):
        User.objects.filter(pk=self.user.pk).update(tokens_available=10000)
        statuses = [self.create(name=f"Burst {number}").status_code for number in range(100)]
        self.assertEqual(statuses.count(201), 20)
        self.assertEqual(statuses.count(409), 80)
        self.assertEqual(Game.objects.count(), 20)
        self.assertEqual(GamePlayer.objects.count(), 20)

    @override_settings(GAME_MAX_OPEN_PARTICIPATIONS=2)
    def test_existing_over_limit_account_keeps_data_and_both_join_routes_enforce_limit(self):
        existing_games(self.user, 3)
        other = make_user("other")
        public, = existing_games(other, 1)
        private, = existing_games(other, 1, is_public=False)
        public_url = f"/api/games/{public.pk}/join/"
        code_url = "/api/games/join-by-code/"
        code = {"invite_code": str(private.invite_code)}

        rejected = [
            self.create(),
            self.client.post(public_url),
            self.client.post(code_url, code),
        ]
        self.assertEqual([response.status_code for response in rejected], [409, 409, 409])
        self.assertTrue(all("2" in str(response.data) for response in rejected))
        self.assertEqual(GamePlayer.objects.filter(user=self.user).count(), 3)
        self.assertFalse(GameStake.objects.exists())
        self.user.refresh_from_db()
        self.assertEqual(self.user.tokens_available, 1000)

        waiting_ids = list(Game.objects.filter(creator=self.user).order_by("pk").values_list("pk", flat=True))
        Game.objects.filter(pk__in=waiting_ids[:2]).update(status="finished")
        self.assertEqual(self.client.post(public_url).status_code, 200)
        self.assertEqual(self.client.post(code_url, code).status_code, 409)
        Game.objects.filter(pk=waiting_ids[2]).update(status="finished")
        self.assertEqual(self.client.post(code_url, code).status_code, 200)

    def test_completed_or_deleted_game_does_not_reset_cooldown(self):
        self.assertEqual(self.create().status_code,201)
        Game.objects.all().delete()
        self.assertEqual(self.create().status_code,429)
        self.assertEqual(Game.objects.count(),0)

    def test_recent_legacy_game_without_timestamp_is_respected(self):
        Game.objects.create(name="Legacy",creator=self.user)
        self.assertIsNone(self.user.last_game_created_at)
        self.assertEqual(self.create().status_code,429)

    def test_cooldown_is_per_creator_not_shared_between_accounts(self):
        self.assertEqual(self.create().status_code,201)
        other=make_user("independent")
        self.client.credentials(HTTP_AUTHORIZATION="Bearer "+str(RefreshToken.for_user(other).access_token))
        self.assertEqual(self.create().status_code,201)

    def test_membership_failure_rolls_back_game_and_cooldown(self):
        with patch("apps.games.services.creation.GamePlayer.objects.create",side_effect=RuntimeError("test failure")):
            with self.assertRaises(RuntimeError):
                self.create()
        self.user.refresh_from_db()
        self.assertIsNone(self.user.last_game_created_at)
        self.assertEqual(Game.objects.count(),0)
        self.assertEqual(self.create().status_code,201)

    def test_invalid_inputs_do_not_consume_creation_budget(self):
        for name in ("", " "*5, "x"*101, "A\nB", "A\x00B", "A\u202eB"):
            response=self.create(name=name)
            self.assertEqual(response.status_code,400)
            self.assertIn("name",response.data)
        self.assertEqual(self.create(name="Žluťoučká aliance " + "x"*82).status_code,201)


@skipUnless(connection.vendor=="postgresql","Requires a live PostgreSQL test database")
@override_settings(GAME_CREATE_COOLDOWN_SECONDS=10, GAME_MAX_OPEN_PARTICIPATIONS=10)
class CreationConcurrencyTests(TransactionTestCase):
    def parallel(self, user, requests=None):
        barrier=Barrier(2)
        def post(request):
            try:
                url, data = request
                client=APIClient()
                client.force_authenticate(user)
                barrier.wait(timeout=10)
                return client.post(url, data, format="json").status_code
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            return list(pool.map(post, requests or [("/api/games/", {"name": "Parallel"})] * 2))

    def test_two_requests_cannot_spend_the_last_slot(self):
        user=make_user("parallel")
        existing_games(user,9)
        self.assertEqual(sorted(self.parallel(user)),[201,409])
        self.assertEqual(Game.objects.filter(creator=user).count(),10)
        self.assertEqual(GamePlayer.objects.filter(user=user).count(),10)

    def test_concurrent_public_and_invitation_joins_use_one_remaining_slot(self):
        user, other = make_user("parallel"), make_user("other")
        existing_games(user, 9)
        public, = existing_games(other, 1)
        private, = existing_games(other, 1, is_public=False)
        requests = [(f"/api/games/{public.pk}/join/", {}),
                    ("/api/games/join-by-code/", {"invite_code": str(private.invite_code)})]
        self.assertEqual(sorted(self.parallel(user, requests)), [200, 409])
        self.assertEqual(GamePlayer.objects.filter(user=user).count(), 10)
        self.assertEqual(GameStake.objects.filter(player__user=user).count(), 1)

    def test_concurrent_creation_and_join_use_one_remaining_slot(self):
        user, other = make_user("parallel"), make_user("other")
        existing_games(user, 9)
        public, = existing_games(other, 1)
        requests = [("/api/games/", {"name": "Parallel"}), (f"/api/games/{public.pk}/join/", {})]
        success, rejected = sorted(self.parallel(user, requests))
        self.assertIn(success, (200, 201))
        self.assertEqual(rejected, 409)
        self.assertEqual(GamePlayer.objects.filter(user=user).count(), 10)
        self.assertEqual(GameStake.objects.filter(player__user=user).count(), 1)

    def test_two_requests_cannot_bypass_cooldown(self):
        user=make_user("parallel")
        self.assertEqual(sorted(self.parallel(user)),[201,429])
        self.assertEqual(Game.objects.count(),1)
