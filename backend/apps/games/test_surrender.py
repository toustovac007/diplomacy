from io import StringIO

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from apps.games.models import DrawProposal, Game, GamePlayer, PhaseReadiness, SupplyCenterOwnership, Unit
from apps.games.services.phase_manager import create_phase
from apps.games.services.supply_centers import initialize_supply_centers
from apps.maps.models import Province
from apps.orders.models import Order
from apps.orders.services.adjudication import resolve_movement_phase
from apps.orders.services.retreat import resolve_retreat_phase
from apps.users.models import TokenEntry, User
from apps.users.tokens import reserve_stake, wallet_snapshot


class SurrenderTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_map", stdout=StringIO())
        cls.eng = User.objects.create_user(username="eng", email="eng@example.test")
        cls.fra = User.objects.create_user(username="fra", email="fra@example.test")

    def create_game(self, scoring="dss"):
        game = Game.objects.create(name="Surrender", creator=self.eng, scoring=scoring, status="active", token_stake=100)
        eng = GamePlayer.objects.create(game=game, user=self.eng, country="ENG")
        fra = GamePlayer.objects.create(game=game, user=self.fra, country="FRA")
        for player in (eng, fra):
            reserve_stake(game, player)
        london = self.unit(game, eng, "LON")
        north = self.unit(game, fra, "NTH")
        SupplyCenterOwnership.objects.create(game=game, province=london.province, owner=eng)
        phase = create_phase(game, 1, 1901, "spring", "movement")
        return game, eng, fra, london, north, phase

    def unit(self, game, player, code, **kwargs):
        return Unit.objects.create(game=game, owner=player, unit_type="fleet",
                                   province=Province.objects.get(map_key=game.map_key, code=code), **kwargs)

    def surrender(self, game, user):
        client = APIClient()
        client.force_authenticate(user)
        return client, client.post(f"/api/games/{game.pk}/surrender/")

    def test_surrender_is_idempotent_and_neutral_fleet_holds_until_dislodged(self):
        game, eng, fra, london, north, phase = self.create_game()
        austria = User.objects.create_user(username="austria", email="austria@example.test")
        third = GamePlayer.objects.create(game=game, user=austria, country="AUS")
        reserve_stake(game, third)
        vienna = Province.objects.get(map_key=game.map_key, code="VIE")
        SupplyCenterOwnership.objects.create(game=game, province=vienna, owner=third)
        south = self.unit(game, fra, "ENG")
        Order.objects.create(phase=phase, unit=london, order_type="move",
                             origin_province=london.province, target_province=south.province)
        PhaseReadiness.objects.create(phase=phase, player=eng, is_ready=True)
        proposal = DrawProposal.objects.create(game=game, proposer=fra)
        outsider = User.objects.create_user(username="outsider", email="outsider@example.test")
        self.assertEqual(self.surrender(game, outsider)[1].status_code, 404)

        client, response = self.surrender(game, self.eng)
        self.assertEqual(response.status_code, 204)
        self.assertEqual(self.surrender(game, self.eng)[1].status_code, 204)
        game.refresh_from_db()
        eng.refresh_from_db()
        london.refresh_from_db()
        proposal.refresh_from_db()
        self.assertEqual(game.status, "active")
        self.assertIsNotNone(eng.surrendered_at)
        self.assertIsNone(london.owner_id)
        london.full_clean()
        self.assertIsNone(game.supply_center_ownerships.get(province=london.province).owner_id)
        game.supply_center_ownerships.filter(province=london.province).delete()
        initialize_supply_centers(game)
        self.assertIsNone(game.supply_center_ownerships.get(province=london.province).owner_id)
        self.assertFalse(phase.orders.filter(unit=london).exists())
        self.assertFalse(phase.readiness.filter(player=eng).exists())
        self.assertEqual(proposal.status, "cancelled")
        self.assertEqual(wallet_snapshot(self.eng.pk)["frozen"], 0)
        self.assertEqual(wallet_snapshot(self.eng.pk)["available"], 900)
        self.assertEqual(eng.token_reservation.status, "forfeited")
        self.assertEqual(TokenEntry.objects.filter(user=self.eng, game=game, kind="forfeit").count(), 1)
        self.assertEqual(client.get(f"/api/games/{game.pk}/").data["token_pot_remaining"], 300)
        client.force_authenticate(self.fra)
        readiness = client.get(f"/api/games/{game.pk}/readiness/").data
        self.assertEqual((readiness["surrendered_count"], readiness["required_count"]), (1, 1))
        client.force_authenticate(self.eng)
        self.assertEqual(client.post(f"/api/orders/games/{game.pk}/", {
            "unit_id": london.pk, "order_type": "hold",
        }).status_code, 403)

        def attack(current_phase):
            Order.objects.create(phase=current_phase, unit=north, order_type="move",
                                 origin_province=north.province, target_province=london.province)

        attack(phase)
        resolve_movement_phase(phase)
        self.assertTrue(Unit.objects.filter(pk=london.pk, is_dislodged=False).exists())
        self.assertTrue(phase.orders.filter(unit=london, order_type="hold", is_default=True).exists())
        next_phase = game.phases.get(status="open")
        attack(next_phase)
        Order.objects.create(phase=next_phase, unit=south, order_type="support", origin_province=south.province,
                             supported_unit=north, supported_origin_province=north.province,
                             support_target_province=london.province)
        resolve_movement_phase(next_phase)
        self.assertFalse(Unit.objects.filter(pk=london.pk).exists())
        self.assertFalse(game.phases.filter(status="open", phase_type="retreat").exists())

    def test_already_dislodged_unit_is_removed_and_unranked_winner_receives_forfeit(self):
        game, eng, fra, london, north, phase = self.create_game(scoring="unranked")
        london.is_dislodged = True
        london.save(update_fields=["is_dislodged"])
        self.assertEqual(self.surrender(game, self.eng)[1].status_code, 204)
        self.assertFalse(Unit.objects.filter(pk=london.pk).exists())
        game.refresh_from_db()
        eng.refresh_from_db()
        phase.refresh_from_db()
        self.assertEqual((game.status, game.result_type, game.termination_reason, game.winner_id),
                         ("finished", "solo", "last_survivor", fra.pk))
        self.assertEqual((phase.status, eng.token_reservation.payout), ("cancelled", 0))
        self.assertEqual(wallet_snapshot(self.eng.pk)["available"], 900)
        self.assertEqual(wallet_snapshot(self.fra.pk)["available"], 1100)

    def test_last_surrender_ends_game_once_without_returning_surrendered_stakes(self):
        game, eng, fra, london, north, phase = self.create_game()
        north.delete()
        self.assertEqual(self.surrender(game, self.eng)[1].status_code, 204)
        self.assertEqual(self.surrender(game, self.eng)[1].status_code, 204)
        game.refresh_from_db()
        self.assertEqual(game.status, "finished")
        self.assertEqual(game.termination_reason, "surrender")
        self.assertIsNone(game.winner_id)
        self.assertEqual(eng.token_reservation.payout, 0)
        self.assertEqual(wallet_snapshot(self.eng.pk)["frozen"], 0)

    def test_deadline_command_repairs_existing_games_without_resolving_open_orders(self):
        game, eng, fra, london, north, phase = self.create_game()
        london.delete()
        for _ in range(2):
            output = StringIO()
            call_command("process_deadlines", stdout=output)
            self.assertIn("Ukončené hry s posledním hráčem: 0", output.getvalue())
        game.refresh_from_db()
        self.assertEqual(game.status, "active")  # England still owns London.

        game.supply_center_ownerships.filter(owner=eng).update(owner=None)
        order = Order.objects.create(phase=phase, unit=north, order_type="hold", origin_province=north.province)
        for expected in (1, 0):
            output = StringIO()
            call_command("process_deadlines", stdout=output)
            self.assertIn(f"Ukončené hry s posledním hráčem: {expected}", output.getvalue())
        game.refresh_from_db()
        phase.refresh_from_db()
        order.refresh_from_db()
        fra.refresh_from_db()
        self.assertEqual((game.status, game.winner_id, phase.status, order.result),
                         ("finished", fra.pk, "cancelled", "pending"))
        self.assertIsNone(phase.resolved_orders_snapshot)
        self.assertEqual(fra.token_reservation.payout, 200)
        self.assertEqual(wallet_snapshot(self.fra.pk)["available"], 1100)

    def test_last_unit_dislodged_is_still_alive_until_its_retreat_is_resolved(self):
        game, eng, fra, london, north, phase = self.create_game()
        game.supply_center_ownerships.filter(owner=eng).update(owner=None)
        london.is_dislodged = True
        london.save(update_fields=["is_dislodged"])
        phase.phase_type = "retreat"
        phase.save(update_fields=["phase_type"])
        call_command("process_deadlines", stdout=StringIO())
        game.refresh_from_db()
        self.assertEqual(game.status, "active")

        resolve_retreat_phase(phase)
        game.refresh_from_db()
        self.assertEqual((game.status, game.termination_reason, game.winner_id),
                         ("finished", "last_survivor", fra.pk))
        self.assertFalse(game.phases.filter(status="open").exists())
