from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest import skipUnless

from django.core.management import call_command
from django.db import connection, connections
from django.test import TransactionTestCase, override_settings

from apps.games import test_tokens as token_fixtures


@skipUnless(connection.vendor == "postgresql", "Requires real PostgreSQL row locks")
@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class GameModeConcurrencyTests(TransactionTestCase):
    user = token_fixtures.TokenTests.user
    game = token_fixtures.TokenTests.game
    client_for = token_fixtures.TokenTests.client_for

    def setUp(self):
        call_command("seed_map", verbosity=0)
        self.match, self.players = self.game(count=2, status="waiting")
        self.match.country_draft = True
        self.match.save(update_fields=["country_draft"])
        for player, order in zip(self.players, [
                ["AUS", "ENG", "FRA", "GER", "ITA", "RUS", "TUR"],
                ["ENG", "AUS", "FRA", "GER", "ITA", "RUS", "TUR"]]):
            player.country_preferences = order
            player.save(update_fields=["country_preferences"])

    def parallel(self, *actions):
        barrier = Barrier(len(actions))

        def run(action):
            connections.close_all()
            try:
                barrier.wait(timeout=10)
                return action()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=len(actions)) as executor:
            return list(executor.map(run, actions))

    def start(self):
        return self.client_for(self.players[0].user).post(f"/api/games/{self.match.pk}/start/").status_code

    def test_two_simultaneous_starts_create_one_phase_and_one_set_of_units(self):
        self.assertEqual(sorted(self.parallel(self.start, self.start)), [200, 400])
        self.assertEqual(self.match.phases.count(), 1)
        self.assertEqual(self.match.units.filter(owner__isnull=False).count(), 6)
        self.assertEqual(self.match.units.count(), len(self.match.map_definition.starting_units))
        self.assertEqual(self.match.players.values("country").distinct().count(), 2)

    def test_save_and_start_serialize_on_game_lock_and_use_the_saved_order(self):
        new_order = ["TUR", "ENG", "FRA", "GER", "ITA", "RUS", "AUS"]

        def save():
            return self.client_for(self.players[0].user).put(f"/api/games/{self.match.pk}/country-preferences/",
                {"preferences": new_order}, format="json").status_code

        started, saved = self.parallel(self.start, save)
        self.assertEqual(started, 200)
        self.assertIn(saved, [200, 400])
        self.players[0].refresh_from_db()
        self.assertEqual(self.players[0].country, self.players[0].country_preferences[0])
        self.assertEqual(self.players[0].country, "TUR" if saved == 200 else "AUS")
        self.assertEqual(self.match.phases.count(), 1)
