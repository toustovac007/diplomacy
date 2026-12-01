from unittest.mock import patch

from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.exceptions import PermissionDenied
from rest_framework.test import APIClient

from apps.chats.models import ChatConversation, ChatMembership
from apps.chats.services import create_conversation, send_message
from apps.games.models import Game, GamePlayer, GamePhase, GameStake, Unit
from apps.games.services.country_draft import assign_drafted_countries
from apps.games import test_tokens as token_fixtures


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend", GAME_CREATE_COOLDOWN_SECONDS=0)
class GameModeTests(TestCase):
    user = token_fixtures.TokenTests.user
    game = token_fixtures.TokenTests.game
    client_for = token_fixtures.TokenTests.client_for

    @classmethod
    def setUpTestData(cls):
        call_command("seed_map", verbosity=0)

    def waiting(self, *, draft=True, gunboat=False, count=2):
        game, players = self.game(count=count, status="waiting")
        game.country_draft, game.gunboat = draft, gunboat
        game.save(update_fields=["country_draft", "gunboat"])
        return game, players

    def save_preferences(self, player, preferences=None, **extra):
        return self.client_for(player.user).put(f"/api/games/{player.game_id}/country-preferences/",
            {"preferences": preferences if preferences is not None else [code for code, _ in GamePlayer.COUNTRY_CHOICES], **extra}, format="json")

    def test_creation_defaults_and_both_modes_persist_in_discovery(self):
        creator, other = self.user("creator"), self.user("observer")
        for flags in ({}, {"gunboat": True, "country_draft": True}):
            response = self.client_for(creator).post("/api/games/", {"name": "New modes", **flags}, format="json")
            self.assertEqual(response.status_code, 201, response.data)
            for field in ("gunboat", "country_draft"):
                self.assertEqual(response.data[field], flags.get(field, False))
            discovery = self.client_for(other).get("/api/games/public/").data
            row = next(item for item in discovery if item["id"] == response.data["id"])
            self.assertEqual(row["gunboat"], flags.get("gunboat", False))
            self.assertEqual(row["country_draft"], flags.get("country_draft", False))

    def test_invalid_mode_value_does_not_create_or_reserve_tokens(self):
        creator = self.user("creator")
        for flag in ("gunboat", "country_draft"):
            response = self.client_for(creator).post("/api/games/", {"name": "Bad flag", flag: "maybe"}, format="json")
            self.assertEqual(response.status_code, 400)
        self.assertFalse(Game.objects.exists())
        self.assertFalse(GameStake.objects.exists())
        creator.refresh_from_db()
        self.assertEqual(creator.tokens_available, 1000)

    def test_preferences_validate_exact_permutation_and_preserve_saved_order(self):
        game, players = self.waiting()
        order = ["FRA", "ENG", "RUS", "ITA", "AUS", "GER", "TUR"]
        self.assertEqual(self.save_preferences(players[0], order).status_code, 200)
        for invalid in ([], order[:-1], order + ["ENG"], ["ENG"] * 7,
                        ["ENG", "FRA", "GER", "ITA", "RUS", "TUR", "XXX"], "FRA", None):
            payload = {"preferences": invalid}
            response = self.client_for(players[0].user).put(f"/api/games/{game.pk}/country-preferences/", payload, format="json")
            self.assertEqual(response.status_code, 400, invalid)
        players[0].refresh_from_db()
        self.assertEqual(players[0].country_preferences, order)

    def test_preference_privacy_and_only_own_membership_can_be_changed(self):
        game, players = self.waiting()
        preferences = ["TUR", "RUS", "ITA", "GER", "FRA", "ENG", "AUS"]
        response = self.save_preferences(players[0], preferences, player_id=players[1].pk)
        self.assertEqual(response.status_code, 200)
        players[1].refresh_from_db()
        self.assertIsNone(players[1].country_preferences)
        own = self.client_for(players[0].user).get(f"/api/games/{game.pk}/").data
        peer = self.client_for(players[1].user).get(f"/api/games/{game.pk}/").data
        self.assertEqual(own["country_preferences"], preferences)
        self.assertIsNone(peer["country_preferences"])
        self.assertTrue(next(p for p in peer["players"] if p["id"] == players[0].pk)["preferences_submitted"])
        self.assertTrue(all("country_preferences" not in player for player in peer["players"]))
        public = self.client_for(self.user("outsider")).get("/api/games/public/").data[0]
        self.assertNotIn("country_preferences", public)
        self.assertTrue(all("country_preferences" not in player for player in public["players"]))

    def test_preferences_endpoint_requires_login_and_membership(self):
        game, players = self.waiting()
        url = f"/api/games/{game.pk}/country-preferences/"
        self.assertEqual(APIClient().get(url).status_code, 401)
        self.assertEqual(APIClient().put(url, {}, format="json").status_code, 401)
        outsider = self.client_for(self.user("outsider"))
        self.assertEqual(outsider.get(url).status_code, 404)
        self.assertEqual(outsider.put(url, {}, format="json").status_code, 404)
        response = self.client_for(players[0].user).get(url)
        self.assertEqual(response.data, {"preferences": None, "submitted": False})

    def test_preferences_disabled_without_draft_or_after_start(self):
        game, players = self.waiting(draft=False)
        self.assertEqual(self.save_preferences(players[0]).status_code, 400)
        game.country_draft = True
        for state in ("active", "finished"):
            game.status = state
            game.save(update_fields=["status", "country_draft"])
            self.assertEqual(self.save_preferences(players[0]).status_code, 400)
        players[0].refresh_from_db()
        self.assertIsNone(players[0].country_preferences)

    def test_draft_cannot_start_before_all_players_submit_and_start_is_atomic(self):
        game, players = self.waiting()
        self.save_preferences(players[0])
        client = self.client_for(players[0].user)
        response = client.post(f"/api/games/{game.pk}/start/")
        self.assertEqual(response.status_code, 400)
        game.refresh_from_db()
        self.assertEqual(game.status, "waiting")
        self.assertFalse(game.players.exclude(country=None).exists())
        self.assertFalse(Unit.objects.filter(game=game).exists())
        self.assertFalse(GamePhase.objects.filter(game=game).exists())
        self.assertEqual(self.save_preferences(players[1], ["ENG", "FRA", "GER", "AUS", "ITA", "TUR", "RUS"]).status_code, 200)
        response = client.post(f"/api/games/{game.pk}/start/")
        self.assertEqual(response.status_code, 200, response.data)
        assigned = list(game.players.values_list("country", flat=True))
        self.assertEqual(len(set(assigned)), 2)
        self.assertTrue(Unit.objects.filter(game=game).exists())
        self.assertEqual(GamePhase.objects.filter(game=game).count(), 1)
        self.assertNotIn("country_preferences", response.data)
        self.assertEqual(self.save_preferences(players[1]).status_code, 400)
        self.assertEqual(client.post(f"/api/games/{game.pk}/start/").status_code, 400)

    def test_only_creator_can_start_and_random_games_need_no_preferences(self):
        game, players = self.waiting(draft=False, gunboat=True)
        self.assertEqual(self.client_for(players[1].user).post(f"/api/games/{game.pk}/start/").status_code, 403)
        response = self.client_for(players[0].user).post(f"/api/games/{game.pk}/start/")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data["gunboat"])
        self.assertEqual(len(set(game.players.values_list("country", flat=True))), 2)

    def test_assignment_honors_distinct_first_choices_for_two_to_seven_players(self):
        countries = [code for code, _ in GamePlayer.COUNTRY_CHOICES]
        for count in range(2, 8):
            players = [GamePlayer(country_preferences=countries[index:] + countries[:index]) for index in range(count)]
            self.assertEqual(list(assign_drafted_countries(players)), countries[:count])

    def test_conflicting_first_choices_choose_global_minimum_not_creator_priority(self):
        orders = [["FRA", "ENG", "AUS", "GER", "ITA", "RUS", "TUR"],
                  ["FRA", "GER", "AUS", "ENG", "ITA", "RUS", "TUR"],
                  ["ENG", "RUS", "AUS", "GER", "FRA", "ITA", "TUR"]]
        assigned = assign_drafted_countries([GamePlayer(country_preferences=order) for order in orders])
        self.assertEqual(len(set(assigned)), 3)
        self.assertEqual(sum(order.index(code) for order, code in zip(orders, assigned)), 1)
        self.assertEqual(assigned, ("FRA", "GER", "ENG"))

    def test_identical_preferences_have_all_tied_assignments_available_to_lottery(self):
        countries = [code for code, _ in GamePlayer.COUNTRY_CHOICES]
        players = [GamePlayer(country_preferences=countries) for _ in countries]
        with patch("apps.games.services.country_draft.choice", side_effect=lambda options: options[-1]) as lottery:
            self.assertEqual(assign_drafted_countries(players), tuple(reversed(countries)))
        options = lottery.call_args.args[0]
        self.assertEqual(len(options), 5040)
        for index in range(7):
            for code in countries:
                self.assertEqual(sum(option[index] == code for option in options), 720)

    def test_all_gunboat_chat_endpoints_are_blocked_including_legacy_conversations(self):
        game, players = self.waiting(gunboat=True)
        game.status = "active"
        game.save(update_fields=["status"])
        conversation = ChatConversation.objects.create(game=game, conversation_type="direct", created_by=players[0],
            direct_key=":".join(map(str, sorted(player.pk for player in players))))
        ChatMembership.objects.create(conversation=conversation, player=players[0])
        client = self.client_for(players[0].user)
        base = f"/api/games/{game.pk}/chats/"
        for method, url, payload in [("get", base, None), ("post", base, {"conversation_type": "direct", "participant_ids": [players[1].pk]}),
                ("get", f"{base}{conversation.pk}/", None), ("get", f"{base}{conversation.pk}/messages/", None),
                ("post", f"{base}{conversation.pk}/messages/", {"text": "Bypass"}),
                ("post", f"{base}{conversation.pk}/read/", {})]:
            response = getattr(client, method)(url, payload, format="json")
            self.assertEqual(response.status_code, 403, (method, url, response.data))
        self.assertFalse(conversation.messages.exists())
        with self.assertRaises(PermissionDenied):
            create_conversation(players[0], "direct", [players[1].pk])
        with self.assertRaises(PermissionDenied):
            send_message(conversation, players[0], "Bypass")
        game.status = "finished"
        game.save(update_fields=["status"])
        self.assertEqual(client.get(base).status_code, 403)
