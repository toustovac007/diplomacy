from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase
from django.utils import timezone


class MapScopeMigrationTests(TransactionTestCase):
    def test_existing_game_geography_orders_stakes_and_balances_survive_map_scoping(self):
        executor = MigrationExecutor(connection)
        latest = executor.loader.graph.leaf_nodes()
        before = [("maps", "0001_initial"), ("users", "0006_alter_tokenentry_kind"),
                  ("games", "0017_game_modes_country_preferences"), ("orders", "0006_convoy_orders")]
        executor.migrate(before)
        try:
            apps = executor.loader.project_state(before).apps
            user = apps.get_model("users", "User").objects.create(username="legacy-map", email="map@example.test", tokens_available=900)
            country = apps.get_model("maps", "Country").objects.create(code="FRA", name="France")
            province = apps.get_model("maps", "Province").objects.create(code="PAR", name="Paris", province_type="inland",
                is_supply_center=True, home_country=country)
            game = apps.get_model("games", "Game").objects.create(name="Existing game", creator=user, status="active", token_pot=100)
            player = apps.get_model("games", "GamePlayer").objects.create(game=game, user=user, country="FRA")
            unit = apps.get_model("games", "Unit").objects.create(game=game, owner=player, province=province, unit_type="army")
            center = apps.get_model("games", "SupplyCenterOwnership").objects.create(game=game, province=province, owner=player)
            phase = apps.get_model("games", "GamePhase").objects.create(game=game, sequence=1, phase_type="movement",
                season="spring", deadline=timezone.now())
            order = apps.get_model("orders", "Order").objects.create(phase=phase, unit=unit, origin_province=province, order_type="hold")
            stake = apps.get_model("games", "GameStake").objects.create(player=player, amount=100)
            MigrationExecutor(connection).migrate(latest)
            from apps.games.models import Game, GamePlayer, GameStake, SupplyCenterOwnership, Unit
            from apps.orders.models import Order
            from apps.users.models import User
            from .models import Country, Province
            self.assertEqual(Game.objects.get(pk=game.pk).map_key, "standard")
            self.assertEqual(Country.objects.get(pk=country.pk).map_key, "standard")
            self.assertEqual(Province.objects.get(pk=province.pk).map_key, "standard")
            self.assertEqual(Unit.objects.get(pk=unit.pk).province_id, province.pk)
            self.assertEqual(Unit.objects.get(pk=unit.pk).owner_id, player.pk)
            self.assertEqual(Order.objects.get(pk=order.pk).unit_id, unit.pk)
            self.assertEqual(Order.objects.get(pk=order.pk).transform_to, "")
            self.assertEqual(SupplyCenterOwnership.objects.get(pk=center.pk).owner_id, player.pk)
            self.assertEqual(GamePlayer.objects.get(pk=player.pk).country, "FRA")
            self.assertEqual(GameStake.objects.get(pk=stake.pk).amount, 100)
            migrated = User.objects.get(pk=user.pk)
            self.assertEqual((migrated.account_type, migrated.tokens_available), ("premium", 900))
        finally:
            MigrationExecutor(connection).migrate(latest)
