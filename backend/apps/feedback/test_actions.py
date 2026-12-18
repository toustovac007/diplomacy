import uuid
from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.games.models import Game, GamePlayer, GamePhase, GameStake
from apps.games.services.deadlines import process_expired_phases
from apps.users.models import User, TokenEntry
from .actions import expire_blocks
from .models import AdminEvent


class ActionTests(APITestCase):
    def setUp(self):
        self.staff = User.objects.create_user(username="moderator", email="staff@example.test", is_staff=True)
        self.player = User.objects.create_user(username="player")
        self.client.force_authenticate(self.staff)
        self.game = Game.objects.create(name="Europe", creator=self.player, status="active")
        self.phase = GamePhase.objects.create(game=self.game, year=1901, sequence=1, phase_type="movement",
                                              season="spring", status="open", deadline=timezone.now()+timedelta(days=1))

    def send(self, action, **data):
        game = action in ("resolve", "pause", "resume", "extend", "cancel")
        target = f"games/{self.game.pk}" if game else f"players/{self.player.pk}"
        payload = {"action": action, "reason": "Test action", "request_id": str(uuid.uuid4()),
                   "phase": self.phase.pk, **data}
        return self.client.post(f"/api/feedback/admin/{target}/", payload, format="json").status_code

    def test_staff_only_and_replay(self):
        self.client.force_authenticate(self.player)
        self.assertEqual(self.send("premium"), 403)
        self.client.force_authenticate(self.staff)
        self.assertEqual(self.send("premium", reason=" "), 400)
        self.assertEqual(self.send("premium"), 200)
        key = str(uuid.uuid4())
        self.assertEqual(self.send("tokens", balance=1000, amount=-20, request_id=key), 200)
        self.assertEqual(self.send("tokens", balance=980, amount=-20, request_id=key), 400)
        self.assertEqual(self.send("tokens", balance=980, amount=-1000), 400)
        self.assertEqual(TokenEntry.objects.get(kind="admin").available_delta, -20)
        self.assertEqual(self.client.get("/api/feedback/admin/audit/").data["total"], 2)

    def test_block_expiry(self):
        self.assertEqual(self.send("block", amount=2), 200)
        expire_blocks()
        self.player.refresh_from_db()
        self.assertFalse(self.player.is_active)
        User.objects.filter(pk=self.player.pk).update(suspended_until=timezone.now())
        expire_blocks()
        self.player.refresh_from_db()
        self.assertTrue(self.player.is_active)
        self.assertEqual(AdminEvent.objects.first().action, "expire")
        self.assertEqual(self.send("block"), 200)
        self.assertEqual(self.send("unblock"), 200)

    def test_phase_guard(self):
        self.assertEqual(self.send("resolve", phase=self.phase.pk+1), 400)
        self.assertEqual(self.send("pause"), 200)
        GamePlayer.objects.create(game=self.game, user=self.player, country="FRA")
        self.client.force_authenticate(self.player)
        state = self.client.get(f"/api/games/{self.game.pk}/readiness/").data
        self.assertTrue(state["paused"])
        self.assertFalse(state["readiness_supported"])
        self.client.force_authenticate(self.staff)
        self.assertEqual(self.send("resolve"), 400)
        self.assertEqual(process_expired_phases(self.phase.deadline+timedelta(days=2)), [])
        self.assertEqual(self.send("extend", amount=3), 200)
        self.assertEqual(self.send("resume"), 200)
        deadline = self.phase.deadline
        self.phase.refresh_from_db()
        self.assertGreaterEqual(self.phase.deadline, deadline+timedelta(hours=3))

    def test_cancel_refunds_once(self):
        self.game.token_pot = 300
        self.game.save()
        for index, status in enumerate(["locked", "forfeited", "refunded"]):
            user = User.objects.create_user(username=f"user{index}", email=f"u{index}@example.test")
            player = GamePlayer.objects.create(game=self.game, user=user)
            GameStake.objects.create(player=player, amount=100, status=status)
        self.assertEqual(self.send("cancel", members=3), 200)
        self.assertEqual(self.send("cancel", members=3), 400)
        self.assertEqual(TokenEntry.objects.filter(kind="refund").count(), 2)
        self.assertEqual(GameStake.objects.filter(status="refunded").count(), 3)
        self.assertEqual(AdminEvent.objects.count(), 1)

    def test_force_resolves_only_the_confirmed_phase(self):
        from apps.games.readiness_tests import fixture
        from apps.games.models import Unit
        from apps.maps.models import Province
        self.game, players, self.phase = fixture()
        for player, code in zip(players, ["PAR", "LON", "MUN"]):
            Unit.objects.create(game=self.game, owner=player, province=Province.objects.get(code=code),
                                unit_type="army")
        self.assertEqual(self.send("resolve"), 200)
        self.phase.refresh_from_db()
        self.assertEqual(self.phase.status, "resolved")
        self.assertEqual(self.send("resolve"), 400)
        self.assertEqual(AdminEvent.objects.count(), 1)

    def test_cancel_waiting_audited_after_deletion(self):
        self.game = Game.objects.create(name="Lobby", creator=self.player)
        self.assertEqual(self.send("cancel", phase=None, members=0), 200)
        self.assertFalse(Game.objects.filter(pk=self.game.pk).exists())
        self.assertEqual(AdminEvent.objects.get().target_id, self.game.pk)
