from datetime import timedelta

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from .models import GamePlayer, Unit
from .readiness_tests import fixture
from .services.supply_centers import initialize_supply_centers
from apps.maps.models import Province


class SeatTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.game, cls.players, cls.phase = fixture()
        initialize_supply_centers(cls.game)
        cls.old = cls.players[0]
        cls.army = Unit.objects.create(game=cls.game, owner=cls.old, unit_type="army",
                                      province=Province.objects.get(code="PAR"))
        cls.user = get_user_model().objects.create_user(username="reserve", email="reserve@example.test",
            email_verified_at=timezone.now(), email_verified_for="reserve@example.test")
        cls.url = f"/api/games/{cls.game.pk}/replace/{cls.old.pk}/"

    def setUp(self):
        self.client.force_authenticate(self.old.user)
        self.assertEqual(self.client.post(f"/api/games/{self.game.pk}/surrender/").status_code, 204)
        self.client.force_authenticate(self.user)

    def test_claim_once(self):
        seat, = self.client.get("/api/games/replacements/").data
        self.assertEqual(seat["units"], 1)
        self.assertEqual(self.client.post(self.url, {"stake": 0}).status_code, 409)
        self.assertEqual(self.client.post(self.url, {"stake": seat["stake"]}, format="json").status_code, 201)
        self.assertEqual(self.client.post(self.url, {"stake": seat["stake"]}, format="json").status_code, 404)
        player = self.game.players.get(user=self.user)
        self.army.refresh_from_db()
        self.assertEqual(self.army.owner, player)
        self.assertEqual(player.country, "FRA")
        self.assertEqual(player.owned_supply_centers.count(), 3)
        self.assertEqual(player.token_reservation.amount, seat["stake"])
        self.assertNotEqual(player.pk, self.old.pk)

    def test_permissions_and_expiry(self):
        self.client.force_authenticate(None)
        self.assertIn(self.client.get("/api/games/replacements/").status_code, (401, 403))
        self.client.force_authenticate(self.players[1].user)
        self.assertEqual(self.client.post(self.url).status_code, 409)
        self.client.force_authenticate(self.user)
        self.phase.deadline = timezone.now() - timedelta(seconds=1)
        self.phase.save()
        self.assertEqual(self.client.post(self.url).status_code, 404)
        self.assertEqual(self.client.get("/api/games/replacements/").data, [])

    def test_profile_privacy(self):
        self.client.force_authenticate(None)
        url = "/api/users/profile/?username=reserve"
        player = GamePlayer.objects.create(game=self.game, user=self.user, country="ITA")
        self.game.status = "finished"
        self.game.winner = player
        self.game.save()
        self.assertEqual(self.client.get(url).data, dict(username="reserve", games=1, wins=1, draws=0, surrenders=0))
        self.game.is_public = False
        self.game.save()
        self.assertEqual(self.client.get(url).data["games"], 0)

    def test_listing_query_budget(self):
        with self.assertNumQueries(1):
            self.assertEqual(len(self.client.get("/api/games/replacements/").data), 1)

    def test_insufficient_funds_preserve_offer(self):
        self.user.tokens_available = 0
        self.user.save(update_fields=["tokens_available"])
        response = self.client.post(self.url, {"stake": self.game.token_stake}, format="json")
        self.assertIn(response.status_code, (400, 402, 409))
        self.assertFalse(self.game.players.filter(user=self.user).exists())
        self.army.refresh_from_db()
        self.assertIsNone(self.army.owner_id)
        self.assertEqual(len(self.client.get("/api/games/replacements/").data), 1)

    def test_private_and_paused_hidden(self):
        for private in (True, False):
            self.game.is_public = not private
            self.game.save()
            if not private:
                self.phase.paused_at = timezone.now()
                self.phase.save()
            self.assertEqual(self.client.get("/api/games/replacements/").data, [])
            self.assertEqual(self.client.post(self.url, {"stake": self.game.token_stake}, format="json").status_code, 404)
