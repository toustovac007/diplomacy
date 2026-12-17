from datetime import timedelta
import re
from unittest.mock import patch

from django.core import mail
from django.core.cache import cache
from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.games.models import Game, GamePlayer
from apps.games.services.tokens import settle_game
from .guest import COOKIE
from .guest_words import WORDS, normalize
from .models import EmailVerification, TokenEntry, User
from .tokens import process_token_refills, reserve_stake, wallet_snapshot


def enter(client, **data):
    response = client.post("/api/users/guest/", data, format="json", HTTP_X_REQUESTED_WITH="XMLHttpRequest")
    assert response.status_code == 200, response.data
    client.credentials(HTTP_AUTHORIZATION="Bearer " + response.data["access"])
    return response


class GuestTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.login = enter(self.client, tokens_available=99999, account_type="premium")
        self.guest = User.objects.get(guest_code__isnull=False)
        self.owner = User.objects.create_user(username="owner", email="owner@example.test")

    def game(self, stake=200, public=True):
        game = Game.objects.create(name="Game", creator=self.owner, is_public=public, token_stake=stake)
        reserve_stake(game, GamePlayer.objects.create(game=game, user=self.owner))
        return game

    def join(self, game):
        return self.client.post(f"/api/games/{game.pk}/join/")

    def test_guest_credentials_resume_rotation_and_logout(self):
        self.assertFalse(self.guest.has_usable_password())
        self.assertIsNone(self.guest.email)
        self.assertTrue(self.login.cookies[COOKIE]["httponly"])
        self.assertEqual(self.login["Cache-Control"], "no-store")
        profile = self.client.get("/api/users/me/").data
        self.assertEqual(profile["account_type"], "guest")
        self.assertRegex(profile["guest_code"], r"^[1-9][0-9]{8}$")
        self.assertNotIn("guest_resume_digest", profile)
        self.assertNotIn("premium_test_price_czk", profile)
        self.assertEqual(self.client.get("/api/users/tokens/").data["available"], 500)
        self.assertEqual(self.client.get("/api/users/tokens/").data["minimum"], 0)
        self.assertEqual(self.join(self.game()).status_code, 200)
        self.client.credentials()
        second = enter(self.client)
        self.assertEqual(self.client.get("/api/users/me/").data, profile)
        self.assertEqual(self.client.get("/api/users/tokens/").data["available"], 300)
        rotation = self.client.post("/api/token/refresh/", {"refresh": second.data["refresh"]})
        self.assertEqual(rotation.status_code, 200)
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + rotation.data["access"])
        self.assertEqual(self.client.get("/api/users/me/").data, profile)
        other = APIClient()
        enter(other, guest_code=profile["guest_code"])
        self.assertNotEqual(other.get("/api/users/me/").data["guest_code"], profile["guest_code"])
        self.assertEqual(self.client.post("/api/users/logout/", {}).status_code, 204)
        self.assertEqual(self.client.get("/api/users/me/").status_code, 401)
        self.assertEqual(self.client.post("/api/token/refresh/", {"refresh": self.login.data["refresh"]}).status_code, 401)
        enter(self.client)
        self.assertNotEqual(self.client.get("/api/users/me/").data["guest_code"], profile["guest_code"])

    def test_account_actions_and_creation_forbidden(self):
        self.assertEqual(self.client.post("/api/users/guest/").status_code, 403)
        for key in ("standard", "cold_war"):
            self.assertEqual(self.client.post("/api/games/", {"name": "New", "map_key": key}).status_code, 403)
        self.assertFalse(Game.objects.exists())
        self.assertFalse(any(m["can_create"] for m in self.client.get("/api/games/maps/").data))
        self.assertEqual(self.client.get("/api/users/oauth/identities/").status_code, 403)
        self.assertEqual(self.client.post("/api/users/oauth/google/link/start/").status_code, 403)
        self.assertEqual(self.client.get("/api/notifications/preferences/").status_code, 403)
        self.assertEqual(self.client.patch("/api/notifications/preferences/", {}).status_code, 403)
        self.assertEqual(self.client.patch("/api/users/me/", {"guest_code": "123"}).status_code, 400)
        self.assertEqual(self.client.post("/api/users/register/", {
            "username": "no_mail", "password": "Guest72!StrongPassword",
        }).status_code, 400)

    @override_settings(GAME_MAX_OPEN_PARTICIPATIONS=18)
    def test_shared_limit_for_public_and_private_games(self):
        first, second, third = self.game(100), self.game(100, False), self.game(100)
        self.assertEqual(self.join(first).status_code, 200)
        by_code = "/api/games/join-by-code/"
        self.assertEqual(self.client.post(by_code, {"invite_code": str(second.invite_code)}).status_code, 200)
        self.assertEqual(self.join(third).status_code, 409)
        first.status = "active"
        first.save()
        self.assertEqual(self.client.post(by_code, {"invite_code": str(third.invite_code)}).status_code, 409)
        self.assertEqual(wallet_snapshot(self.guest.pk)["available"], 300)
        self.assertEqual({game["id"] for game in self.client.get("/api/games/").data}, {first.pk, second.pk})
        self.assertEqual(self.client.get(f"/api/games/{first.pk}/history/").status_code, 200)
        first.players.filter(user=self.guest).update(surrendered_at=timezone.now())
        self.assertEqual(self.join(third).status_code, 200)
        self.assertEqual({game["id"] for game in self.client.get("/api/games/").data}, {third.pk, second.pk})

    def test_guest_can_play_and_return_to_the_same_country(self):
        call_command("seed_map", verbosity=0)
        game = self.game()
        self.assertEqual(self.join(game).status_code, 200)
        owner = APIClient()
        owner.force_authenticate(self.owner)
        self.assertEqual(owner.post(f"/api/games/{game.pk}/start/").status_code, 200)
        player = game.players.get(user=self.guest)
        self.assertTrue(player.country)
        unit = player.units.first()
        orders_url = f"/api/orders/games/{game.pk}/"
        self.assertEqual(self.client.post(orders_url, {"unit_id": unit.pk, "order_type": "hold"}).status_code, 201)
        self.client.credentials()
        enter(self.client)
        details = self.client.get(f"/api/games/{game.pk}/").data
        self.assertEqual(details["status"], "active")
        self.assertNotIn(self.guest.guest_code, str(details["players"]))
        self.assertEqual(next(p["country"] for p in details["players"] if p["id"] == player.pk), player.country)
        self.assertEqual(self.client.get(orders_url).data[0]["order_type"], "hold")

    def test_finished_game_settles_without_guest_archive_or_minimum(self):
        game = self.game(500)
        self.assertEqual(self.join(game).status_code, 200)
        game.refresh_from_db()
        game.status, game.result_type, game.winner = "finished", "solo", game.players.get(user=self.owner)
        game.save()
        settle_game(game.pk)
        self.assertEqual(wallet_snapshot(self.guest.pk)["total"], 0)
        self.assertIsNone(wallet_snapshot(self.guest.pk)["refill_due_at"])
        User.objects.filter(pk=self.guest.pk).update(token_refill_due_at=timezone.now())
        process_token_refills()
        self.assertFalse(TokenEntry.objects.filter(user=self.guest, kind="refill").exists())
        self.assertEqual(self.client.get("/api/games/").data, [])
        for url in (f"/api/games/{game.pk}/", f"/api/games/{game.pk}/history/",
                    f"/api/games/{game.pk}/chats/", f"/api/orders/games/{game.pk}/previous/"):
            self.assertEqual(self.client.get(url).status_code, 404)
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.get(f"/api/games/{game.pk}/").status_code, 200)
        self.assertEqual(wallet_snapshot(self.owner.pk)["available"], 1500)

    def recover(self, other, words, remember=False):
        result = other.post("/api/users/guest/recover/", {
            "words": words, "remember": remember,
        }, format="json", HTTP_X_REQUESTED_WITH="XMLHttpRequest")
        if result.status_code == 200:
            other.credentials(HTTP_AUTHORIZATION="Bearer " + result.data["access"])
        return result

    def test_number_only_and_old_words_only(self):
        from .guest import phrase_digest
        url = "/api/users/guest/recover/"
        other = APIClient()
        def restore(**fields):
            return other.post(url, fields, format="json", HTTP_X_REQUESTED_WITH="XMLHttpRequest")
        code = self.guest.guest_code
        self.assertEqual(restore().status_code, 400)
        self.assertEqual(restore(code=code).status_code, 200)
        words = "vlak dům pole kolo"
        self.guest.guest_recovery_digest = phrase_digest(code, words)
        self.guest.save(update_fields=["guest_recovery_digest"])
        self.assertEqual(restore(words="vlak dum pole kolo").status_code, 200)
        self.guest.refresh_from_db()
        self.assertTrue(self.guest.guest_recovery_digest.startswith("v2:"))
        replacement = self.client.post("/api/users/guest/words/").data
        self.assertEqual(restore(code=code).status_code, 400)
        self.assertEqual(restore(words=words).status_code, 400)
        self.assertEqual(restore(code=replacement["guest_code"]).status_code, 200)
        self.assertEqual(restore(words=replacement["words"]).status_code, 200)
        self.assertEqual(self.client.patch("/api/users/me/", {"preferred_language": "en"}).status_code, 200)
        self.assertEqual(self.client.get("/api/users/me/").data["preferred_language"], "en")

    def test_device_recovery_without_signing_out_home(self):
        self.assertGreaterEqual(len(set(map(normalize, WORDS))), 512)
        self.assertEqual(self.join(self.game()).status_code, 200)
        words = self.client.post("/api/users/guest/words/").data["words"]
        self.assertEqual(len(words.split()), 4)
        self.assertNotIn(words, str(self.client.get("/api/users/me/").data))
        other = APIClient()
        self.assertEqual(self.recover(other, "wrong wrong wrong wrong").status_code, 400)
        temporary = self.recover(other, "  " + normalize(words).upper() + "  ")
        self.assertEqual(temporary.status_code, 200)
        self.assertNotIn(COOKIE, temporary.cookies)
        self.assertEqual(other.get("/api/users/tokens/").data["available"], 300)
        self.assertEqual(len(other.get("/api/games/").data), 1)
        self.assertEqual(other.post("/api/users/logout/").status_code, 204)
        self.assertEqual(other.get("/api/users/me/").status_code, 401)
        self.assertEqual(self.client.get("/api/users/me/").status_code, 200)
        remembered = self.recover(other, words, remember=True)
        self.assertTrue(remembered.cookies[COOKIE]["httponly"])
        other.credentials()
        enter(other)
        self.assertEqual(other.get("/api/users/me/").data["guest_code"], self.guest.guest_code)
        self.assertEqual(self.client.post("/api/users/logout/").status_code, 204)
        self.assertEqual(other.get("/api/users/me/").status_code, 200)
        self.assertEqual(User.objects.filter(guest_code__isnull=False).count(), 1)

    def test_temporary_switch_preserves_previously_saved_guest(self):
        words = self.client.post("/api/users/guest/words/").data["words"]
        shared = APIClient()
        enter(shared)
        previous = shared.get("/api/users/me/").data["guest_code"]
        self.assertNotEqual(previous, self.guest.guest_code)
        self.assertEqual(self.recover(shared, words).status_code, 200)
        self.assertEqual(shared.get("/api/users/me/").data["guest_code"], self.guest.guest_code)
        self.assertEqual(shared.post("/api/users/logout/").status_code, 204)
        enter(shared)
        self.assertEqual(shared.get("/api/users/me/").data["guest_code"], previous)

    def test_new_guest_budget_survives_cache_restart_but_allows_resume(self):
        for _ in range(19):
            enter(APIClient())
        cache.clear()
        result = APIClient().post("/api/users/guest/", HTTP_X_REQUESTED_WITH="XMLHttpRequest")
        self.assertEqual(result.status_code, 429)
        enter(self.client)
        self.assertEqual(self.client.get("/api/users/me/").data["guest_code"], self.guest.guest_code)

    def test_rotation_and_expiry_revoke_access_and_refresh(self):
        words = self.client.post("/api/users/guest/words/").data["words"]
        other = APIClient()
        old = self.recover(other, words, True)
        new_words = self.client.post("/api/users/guest/words/").data["words"]
        self.assertEqual(other.get("/api/users/me/").status_code, 401)
        self.assertEqual(other.post("/api/token/refresh/", {"refresh": old.data["refresh"]}).status_code, 401)
        self.assertEqual(self.recover(other, words).status_code, 400)
        self.assertEqual(self.recover(other, new_words).status_code, 200)
        self.guest.guest_devices.update(expires_at=timezone.now()-timedelta(seconds=1))
        self.assertEqual(other.get("/api/users/me/").status_code, 401)
        self.assertEqual(self.client.get("/api/users/me/").status_code, 200)

    def test_recovery_budget_survives_cache_restart(self):
        other = APIClient()
        for _ in range(12):
            self.assertEqual(self.recover(other, "x x x x").status_code, 400)
        cache.clear()
        self.assertEqual(self.recover(other, "x x x x").status_code, 429)

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
    def test_verified_upgrade_preserves_games_and_balance_and_closes_guest_devices(self):
        game = self.game()
        self.assertEqual(self.join(game).status_code, 200)
        member = game.players.get(user=self.guest)
        words = self.client.post("/api/users/guest/words/").data["words"]
        other = APIClient()
        self.assertEqual(self.recover(other, words, True).status_code, 200)
        url = "/api/users/guest/register/"
        data = {"email": "new@example.test", "username": "admiral", "password": "Strong!46CoastTree"}
        self.assertEqual(self.client.post("/api/users/guest/email/", {"email": data["email"]}).status_code, 204)
        pin = re.search(r"\b[0-9]{8}\b", mail.outbox[0].body)[0]
        self.assertEqual(self.client.post(url, {**data, "pin": f"{(int(pin)+1)%100000000:08d}"}).status_code, 400)
        self.assertEqual(self.client.post(url, {**data, "pin": pin, "email": "other@example.test"}).status_code, 400)
        self.assertEqual(self.client.post(url, {**data, "pin": pin, "username": "owner"}).status_code, 400)
        self.assertEqual(self.client.post(url, {**data, "pin": pin, "password": "bad"}).status_code, 400)
        self.assertTrue(self.client.get("/api/users/me/").data["has_recovery"])
        result = self.client.post(url, {**data, "pin": pin, "account_type": "premium"})
        self.assertEqual(result.status_code, 200, result.data)
        self.guest.refresh_from_db()
        self.assertTrue(self.guest.is_email_verified)
        self.assertFalse(self.guest.is_guest or self.guest.is_premium)
        self.assertEqual(game.players.get(user=self.guest).pk, member.pk)
        self.assertEqual(wallet_snapshot(self.guest.pk)["available"], 300)
        self.assertEqual(wallet_snapshot(self.guest.pk)["frozen"], 200)
        self.assertEqual(other.get("/api/users/me/").status_code, 401)
        self.assertEqual(self.client.get("/api/users/me/").status_code, 401)
        self.assertEqual(self.client.post("/api/token/refresh/", {"refresh": self.login.data["refresh"]}).status_code, 401)
        self.client.credentials(HTTP_AUTHORIZATION="Bearer " + result.data["access"])
        self.assertEqual(self.client.get("/api/users/me/").data["username"], "admiral")
        self.assertEqual(self.client.post("/api/users/guest/words/").status_code, 403)
        self.assertEqual(self.client.post("/api/token/", data).status_code, 200)
        self.assertFalse(EmailVerification.objects.filter(user=self.guest).exists())

    @override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
    def test_existing_address_disclosed_only_to_email_owner(self):
        url = "/api/users/guest/email/"
        email = self.owner.email.upper()
        self.assertEqual(self.client.post(url, {"email": email}).status_code, 204)
        pin = re.search(r"\b[0-9]{8}\b", mail.outbox[0].body)[0]
        self.assertEqual(self.client.post("/api/users/guest/register/", {
            "email": email, "username": "admiral", "password": "Strong!46CoastTree", "pin": pin,
        }).status_code, 409)
        self.assertEqual(self.client.get("/api/users/me/").data["account_type"], "guest")
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.client.post(url, {"email": email}).status_code, 403)

    def test_failed_delivery_keeps_guest(self):
        url = "/api/users/guest/email/"
        with patch("apps.users.guest_registration.send_mail", side_effect=RuntimeError):
            self.assertEqual(self.client.post(url, {"email": "guest@example.test"}).status_code, 503)
        self.assertEqual(self.client.get("/api/users/me/").data["account_type"], "guest")
