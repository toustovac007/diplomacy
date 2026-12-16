from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.games.models import Game
from .models import User


class PublicStatsTests(APITestCase):
    def test_public_totals_include_private_lobbies_but_exclude_finished_games(self):
        creator = User.objects.create_user(username="alice", email="alice@example.org")
        for status in ("waiting", "active", "finished"):
            Game.objects.create(name=status, status=status, creator=creator, is_public=status != "waiting")
        response = self.client.get("/api/users/public-stats/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"games": 2, "online": 0, "maps": 6, "max_players": 15})

    def test_presence_requires_login_counts_once_and_expires(self):
        url = "/api/users/presence/"
        self.assertIn(self.client.post(url).status_code, (401, 403))
        user = User.objects.create_user(username="bob", email="bob@example.org")
        self.client.force_authenticate(user)
        for _ in range(2):
            self.assertEqual(self.client.post(url).status_code, 204)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get("/api/users/public-stats/").json()["online"], 1)
        User.objects.filter(pk=user.pk).update(last_seen_at=timezone.now() - timedelta(minutes=6))
        self.assertEqual(self.client.get("/api/users/public-stats/").json()["online"], 0)
