from io import StringIO
from datetime import timedelta
from dataclasses import replace
from unittest.mock import patch

from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.maps.definitions.catalog import MAP_CHOICES, get_map
from apps.maps.installation import install_variant
from apps.maps.models import Coast, Country, Province, ProvinceAdjacency
from apps.orders.models import Order
from apps.orders.services.adjudication import resolve_movement_phase
from apps.orders.services.adjustments import can_build_unit, get_buildable_home_centers, resolve_adjustment_phase
from apps.users.models import TokenEntry, User
from apps.users.tokens import reserve_stake, wallet_snapshot
from .models import Game, GamePlayer, GamePhase, GameStake, Unit, SupplyCenterOwnership
from .services.country_draft import assign_drafted_countries
from .services.phase_manager import create_next_after_retreat
from .services.readiness import required_player_ids
from .services.tokens import settle_game
from .services.victory import find_solo_winner, finish_game


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend", GAME_CREATE_COOLDOWN_SECONDS=0)
class VariantGameTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_map", stdout=StringIO())
        for key, _ in MAP_CHOICES[1:]:
            install_variant(key)

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)
        self.premium = self.user("premium", "premium")
        self.basic = self.user("basic")

    def user(self, name, account_type="basic", **kwargs):
        email = f"{name}@example.test"
        return User.objects.create_user(username=name, email=email, account_type=account_type,
            email_verified_at=timezone.now(), email_verified_for=email, **kwargs)

    def client_for(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def create(self, key="cold_war", **kwargs):
        response = self.client_for(self.premium).post("/api/games/", {"name": key, "map_key": key, **kwargs}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        return Game.objects.get(pk=response.data["id"])

    def position(self, game, country, code, kind="army", coast=None, user=None):
        player = GamePlayer.objects.create(game=game, user=user or self.user(f"unit-{GamePlayer.objects.count()}"), country=country)
        province = Province.objects.get(map_key=game.map_key, code=code)
        return Unit.objects.create(game=game, owner=player, unit_type=kind, province=province,
                                   coast=province.coasts.get(code=coast) if coast else None)

    def phase(self, game, season="spring", kind="movement"):
        return GamePhase.objects.create(game=game, sequence=game.phases.count() + 1, season=season,
                                        phase_type=kind, deadline=timezone.now() + timedelta(days=1))

    def test_map_catalog_lists_all_variants_and_user_creation_permissions(self):
        for user in (self.basic, self.premium):
            rows = self.client_for(user).get("/api/games/maps/").data
            self.assertEqual({row["key"] for row in rows}, {key for key, _ in MAP_CHOICES})
            for row in rows:
                self.assertEqual(row["can_create"], user.is_premium or row["key"] == "standard")
                self.assertEqual(row["max_players"], len(get_map(row["key"]).countries))

    def test_basic_cannot_create_any_variant_or_grant_its_own_premium(self):
        for key, _ in MAP_CHOICES[1:]:
            response = self.client_for(self.basic).post("/api/games/", {"name": "Forbidden", "map_key": key,
                "account_type": "premium", "is_premium": True})
            self.assertEqual(response.status_code, 403, response.data)
        self.assertFalse(Game.objects.exists())
        self.assertEqual(wallet_snapshot(self.basic.pk)["available"], 1000)
        self.assertFalse(TokenEntry.objects.exists())

    def test_each_map_sets_capacity_starting_year_units_ownership_and_full_hold_adjudication(self):
        for key, _ in MAP_CHOICES[1:]:
            with self.subTest(key=key):
                game = self.create(key)
                board = get_map(key)
                self.assertEqual(game.max_players, len(board.countries))
                for index in range(1, len(board.countries)):
                    peer = self.user(f"{key}-{index}")
                    response = self.client_for(peer).post(f"/api/games/{game.pk}/join/")
                    self.assertEqual(response.status_code, 200, response.data)
                    self.assertEqual(GameStake.objects.get(player__game=game, player__user=peer).amount, 400)
                response = self.client_for(self.premium).post(f"/api/games/{game.pk}/start/")
                self.assertEqual(response.status_code, 200, response.data)
                game.refresh_from_db()
                self.assertEqual(set(game.players.values_list("country", flat=True)), {code for code, _ in board.countries})
                self.assertEqual(game.units.count(), len(board.starting_units))
                self.assertEqual(game.units.filter(owner__isnull=True).count(), len(board.neutral_centers))
                self.assertEqual(game.supply_center_ownerships.count(), len(board.supply_centers))
                self.assertFalse(game.units.exclude(province__map_key=key).exists())
                phase = game.phases.get()
                self.assertEqual(phase.year, board.initial_year)
                self.assertNotIn(None, required_player_ids(phase))
                actual = {(code, country) for code, country in game.supply_center_ownerships.filter(owner__isnull=False)
                          .values_list("province__code", "owner__country")}
                self.assertEqual(actual, set(board.initial_owners))
                resolve_movement_phase(phase)
                phase.refresh_from_db()
                self.assertEqual(len(phase.resolved_orders_snapshot), len(board.starting_units))
                self.assertTrue(all(order["result"] == "success" for order in phase.resolved_orders_snapshot))
                self.assertEqual(game.units.count(), len(board.starting_units))

    def test_two_player_starts_keep_every_placement_and_coast_on_each_map(self):
        for key, _ in MAP_CHOICES:
            with self.subTest(key=key):
                board = get_map(key)
                game = Game.objects.create(name=key, creator=self.premium, map_key=key,
                                           max_players=len(board.countries))
                for user in (self.premium, self.basic):
                    GamePlayer.objects.create(game=game, user=user)
                countries = [code for code, _ in board.countries][:2]
                with patch("apps.games.views.random.sample", return_value=countries):
                    response = self.client_for(self.premium).post(f"/api/games/{game.pk}/start/")
                self.assertEqual(response.status_code, 200, response.data)
                self.assertCountEqual(
                    game.units.values_list("owner__country", "unit_type", "province__code", "coast__code"),
                    [(country if country in countries else None, kind, code, coast)
                     for country, kind, code, coast in board.starting_units],
                )
                self.assertEqual(game.players.count(), 2)
                phase = game.phases.get()
                self.assertEqual(required_player_ids(phase), set(game.players.values_list("pk", flat=True)))
                resolve_movement_phase(phase)
                phase.refresh_from_db()
                neutral = [o for o in phase.resolved_orders_snapshot if o["player_id"] is None]
                self.assertEqual(len(neutral), game.units.filter(owner__isnull=True).count())
                self.assertTrue(all(o["order_type"] == "hold" and o["result"] == "success" for o in neutral))

    def test_unplayed_italy_defends_venice_and_disbands_without_retreat(self):
        game = self.create("standard", max_players=2)
        self.assertEqual(self.client_for(self.basic).post(f"/api/games/{game.pk}/join/").status_code, 200)
        with patch("apps.games.views.random.sample", return_value=["AUS", "GER"]):
            response = self.client_for(self.premium).post(f"/api/games/{game.pk}/start/")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(game.units.filter(owner=None, province__code__in=["ROM", "VEN", "NAP"]).count(), 3)
        self.assertEqual(game.supply_center_ownerships.filter(owner=None, province__code__in=["ROM", "VEN", "NAP"]).count(), 3)
        defender = game.units.get(province__code="VEN")
        attack = game.units.get(province__code="TRI")
        support = game.units.get(province__code="MUN")
        support.province = Province.objects.get(map_key="standard", code="TYR")
        support.save()
        for supported in (False, True):
            phase = game.phases.get(status="open")
            Order.objects.create(phase=phase, unit=attack, order_type="move",
                                 origin_province=attack.province, target_province=defender.province)
            if supported:
                Order.objects.create(phase=phase, unit=support, order_type="support", origin_province=support.province,
                                     supported_unit=attack, supported_origin_province=attack.province,
                                     support_target_province=defender.province)
            resolve_movement_phase(phase)
            self.assertEqual(game.units.filter(pk=defender.pk).exists(), not supported)
        self.assertEqual(game.units.get(province__code="VEN").pk, attack.pk)
        self.assertFalse(game.phases.filter(phase_type="retreat").exists())

    def test_capacity_and_unknown_map_are_validated(self):
        client = self.client_for(self.premium)
        for key, _ in MAP_CHOICES:
            response = client.post("/api/games/", {"name": "Over capacity", "map_key": key,
                "max_players": len(get_map(key).countries) + 1})
            self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(client.post("/api/games/", {"name": "Unknown", "map_key": "../missing"}).status_code, 400)
        self.assertFalse(Game.objects.exists())

    def test_public_and_private_joins_charge_actual_stake_once_and_refund_it_after_account_change(self):
        for public in (True, False):
            game = self.create(is_public=public, token_stake=300)
            client = self.client_for(self.basic)
            url, payload = (f"/api/games/{game.pk}/join/", {}) if public else ("/api/games/join-by-code/", {"invite_code": str(game.invite_code)})
            self.assertEqual(client.post(url, payload).status_code, 200)
            self.assertEqual(client.post(url, payload).status_code, 400)
            self.assertEqual(wallet_snapshot(self.basic.pk)["available"], 400)
            self.assertEqual(wallet_snapshot(self.basic.pk)["frozen"], 600)
            game.refresh_from_db()
            self.assertEqual(game.token_pot, 900)
            User.objects.filter(pk=self.basic.pk).update(account_type="premium")
            self.assertEqual(self.client_for(self.premium).delete(f"/api/games/{game.pk}/").status_code, 204)
            self.assertEqual(wallet_snapshot(self.basic.pk)["available"], 1000)
            self.assertEqual(wallet_snapshot(self.basic.pk)["frozen"], 0)
            User.objects.filter(pk=self.basic.pk).update(account_type="basic")

    def test_insufficient_double_stake_rolls_back_both_join_methods_and_standard_stake_is_unchanged(self):
        for public in (True, False):
            game = self.create(is_public=public, token_stake=800)
            url, payload = (f"/api/games/{game.pk}/join/", {}) if public else ("/api/games/join-by-code/", {"invite_code": str(game.invite_code)})
            self.assertEqual(self.client_for(self.basic).post(url, payload).status_code, 409)
            self.assertEqual(game.players.count(), 1)
            self.assertEqual(wallet_snapshot(self.basic.pk)["available"], 1000)
            self.assertEqual(self.client_for(self.premium).delete(f"/api/games/{game.pk}/").status_code, 204)
        response = self.client_for(self.basic).post("/api/games/", {"name": "Standard basic", "token_stake": 300})
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["join_token_stake"], 300)
        self.assertEqual(wallet_snapshot(self.basic.pk)["frozen"], 300)

    def test_public_list_quotes_personal_stake_and_premium_creation_rechecks_locked_user(self):
        game = self.create(token_stake=500)
        row = self.client_for(self.basic).get("/api/games/public/").data[0]
        self.assertEqual((row["token_stake"], row["join_token_stake"]), (500, 1000))
        other = self.user("other-premium", "premium")
        self.assertEqual(self.client_for(other).get("/api/games/public/").data[0]["join_token_stake"], 500)
        User.objects.filter(pk=other.pk).update(account_type="basic")
        self.assertEqual(self.client_for(other).post("/api/games/", {"name": "Stale premium", "map_key": game.map_key}).status_code, 403)

    def test_variant_geography_is_idempotent_and_standard_reseed_preserves_variant_edges(self):
        before = (Country.objects.count(), Province.objects.count(), Coast.objects.count(), ProvinceAdjacency.objects.count())
        for key, _ in MAP_CHOICES[1:]:
            install_variant(key)
        call_command("seed_map", stdout=StringIO())
        self.assertEqual(before, (Country.objects.count(), Province.objects.count(), Coast.objects.count(), ProvinceAdjacency.objects.count()))
        self.assertEqual(Province.objects.filter(map_key="standard").count(), 75)
        for key, _ in MAP_CHOICES[1:]:
            self.assertEqual(Province.objects.filter(map_key=key).count(), len(get_map(key).provinces))
            self.assertEqual(ProvinceAdjacency.objects.filter(from_province__map_key=key).count(), 2 * len(get_map(key).edges))

    def test_existing_variant_rule_set_cannot_change_without_an_explicit_migration(self):
        board = get_map("cold_war")
        changed = replace(board, rules=replace(board.rules, solo_centers=board.rules.solo_centers - 1))
        with patch("apps.maps.installation.get_map", return_value=changed), self.assertRaises(ValueError):
            install_variant("cold_war")

    def test_solo_threshold_and_foreign_build_sites_follow_each_maps_rules(self):
        for key, _ in MAP_CHOICES:
            game = Game.objects.create(name=key, creator=self.premium, map_key=key, status="active")
            board = get_map(key)
            player = GamePlayer.objects.create(game=game, user=self.premium, country=board.countries[0][0])
            centers = list(Province.objects.filter(map_key=key, is_supply_center=True))
            SupplyCenterOwnership.objects.bulk_create([SupplyCenterOwnership(game=game, province=center, owner=player)
                for center in centers[:board.rules.solo_centers - 1]])
            self.assertIsNone(find_solo_winner(game))
            SupplyCenterOwnership.objects.create(game=game, province=centers[board.rules.solo_centers - 1], owner=player)
            self.assertEqual(find_solo_winner(game).pk, player.pk)
            foreign = next(center for center in centers[:board.rules.solo_centers] if center.home_country_id is None
                           or center.home_country.code != player.country)
            self.assertEqual(can_build_unit(player, foreign, "army"), board.rules.build_anywhere)
            self.assertEqual(get_buildable_home_centers(player).filter(pk=foreign.pk).exists(), board.rules.build_anywhere)

    def test_fifteen_country_draft_finds_global_minimum_and_keeps_countries_unique(self):
        game = Game(creator=self.premium, map_key="known_world_901")
        countries = [code for code, _ in game.map_definition.countries]
        players = [GamePlayer(game=game, country_preferences=[code] + [other for other in countries if other != code]) for code in countries]
        self.assertEqual(list(assign_drafted_countries(players)), countries)
        tied = [GamePlayer(game=game, country_preferences=countries) for _ in countries]
        self.assertEqual(set(assign_drafted_countries(tied)), set(countries))

    def test_variant_draft_api_uses_all_fifteen_countries_and_keeps_each_players_preferences_private(self):
        game = self.create("known_world_901", country_draft=True)
        self.assertEqual(self.client_for(self.basic).post(f"/api/games/{game.pk}/join/").status_code, 200)
        countries = [code for code, _ in game.map_definition.countries]
        preferences = {self.premium.pk: list(reversed(countries)), self.basic.pk: countries}
        for user in (self.premium, self.basic):
            client = self.client_for(user)
            url = f"/api/games/{game.pk}/country-preferences/"
            self.assertEqual(client.put(url, {"preferences": countries[:7]}, format="json").status_code, 400)
            self.assertEqual(client.put(url, {"preferences": preferences[user.pk]}, format="json").status_code, 200)
            self.assertEqual(client.get(f"/api/games/{game.pk}/").data["country_preferences"], preferences[user.pk])
        started = self.client_for(self.premium).post(f"/api/games/{game.pk}/start/")
        self.assertEqual(started.status_code, 200, started.data)
        self.assertEqual(game.players.get(user=self.premium).country, countries[-1])
        self.assertEqual(game.players.get(user=self.basic).country, countries[0])

    def test_neutral_rebuild_forces_winter_even_when_player_adjustment_is_zero(self):
        from .services.supply_centers import initialize_supply_centers
        game = Game.objects.create(name="Neutral winter", creator=self.premium, map_key="known_world_901", status="active")
        board = game.map_definition
        country, _, province, _ = next(row for row in board.starting_units if row[0] is not None and row[1] == "army")
        unit = self.position(game, country, province, user=self.premium)
        rival_country, _, rival_province, _ = next(
            row for row in board.starting_units
            if row[0] not in (None, country) and row[1] == "army" and row[2] in board.supply_centers
        )
        rival = self.position(game, rival_country, rival_province, user=self.basic)
        initialize_supply_centers(game)
        game.supply_center_ownerships.update(owner=None)
        game.supply_center_ownerships.filter(province=unit.province).update(owner=unit.owner)
        game.supply_center_ownerships.filter(province=rival.province).update(owner=rival.owner)
        phase = self.phase(game, season="fall")
        phase.status = "resolved"
        phase.save()
        winter = create_next_after_retreat(phase)
        self.assertEqual((winter.season, winter.phase_type), ("winter", "adjustment"))
        resolve_adjustment_phase(winter)
        self.assertEqual(game.units.filter(owner__isnull=True).count(), len(board.neutral_centers))

    def test_cross_coast_support_move_and_hold(self):
        for key, country, origin, source, target, coast, wrong in [
            ("cold_war", "NATO", "BALTIC_SEA", "NORWEGIAN_SEA", "LENINGRAD", "nc", "sc"),
            ("standard", "FRA", "MAR", "GAS", "SPA", "nc", "sc"),
            ("standard", "TUR", "BLA", "AEG", "BUL", "sc", "ec"),
        ]:
            with self.subTest(target=target):
                game = Game.objects.create(name=target, creator=self.premium, map_key=key, status="active")
                helper = self.position(game, country, origin, kind="fleet", user=self.premium)
                # Keep a second power alive so the following phase can test support-hold.
                opponent = ("USSR", "MOSCOW") if key == "cold_war" else ("RUS", "MOS")
                self.position(game, *opponent, user=self.basic)
                mover = Unit.objects.create(game=game, owner=helper.owner, unit_type="fleet",
                                            province=Province.objects.get(map_key=key, code=source))
                destination = Province.objects.get(map_key=key, code=target)
                defender = Unit.objects.create(game=game, unit_type="army", province=destination)
                phase = self.phase(game)
                client = self.client_for(self.premium)
                url = f"/api/orders/games/{game.pk}/"
                support = {"unit_id": helper.pk, "order_type": "support", "supported_unit_id": mover.pk}
                move = {"unit_id": mover.pk, "order_type": "move", "target": target}
                self.assertEqual(client.post(url, {**move, "target_coast_code": wrong}).status_code, 400)
                self.assertEqual(client.post(url, {**support, "support_target": target,
                                                    "support_target_coast_code": wrong}).status_code, 400)
                response = client.post(url, {**support, "support_target": target,
                                             "support_target_coast_code": coast})
                self.assertEqual(response.status_code, 201, response.data)
                self.assertEqual(client.post(url, {**move, "target_coast_code": coast}).status_code, 201)
                resolve_movement_phase(phase)
                mover.refresh_from_db()
                self.assertEqual((mover.province_id, mover.coast.code), (destination.pk, coast))
                self.assertFalse(game.units.filter(pk=defender.pk).exists())
                # The helper can defend the fleet there, but the reverse is
                # impossible from the mover's actual coast.
                self.assertEqual(client.post(url, support).status_code, 201)
                reverse = {"unit_id": mover.pk, "order_type": "support", "supported_unit_id": helper.pk}
                self.assertEqual(client.post(url, reverse).status_code, 400)

    def test_cold_war_move_accepts_full_province_code(self):
        game = Game.objects.create(name="Cold War", creator=self.premium, map_key="cold_war", status="active")
        unit = self.position(game, "NATO", "GREECE", user=self.premium)
        self.phase(game)
        response = self.client_for(self.premium).post(f"/api/orders/games/{game.pk}/",
            {"unit_id": unit.pk, "order_type": "move", "target": "ALBANIA"})
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["target_code"], "ALBANIA")

    def test_cross_map_unit_and_order_targets_are_rejected(self):
        game = Game.objects.create(name="Isolation", creator=self.premium, map_key="cold_war", status="active")
        code = next(code for country, kind, code, coast in game.map_definition.starting_units if kind == "army")
        unit = self.position(game, game.map_definition.countries[0][0], code, user=self.premium)
        self.phase(game)
        unit.province = Province.objects.get(map_key="standard", code="PAR")
        with self.assertRaises(ValidationError):
            unit.save()
        response = self.client_for(self.premium).post(f"/api/orders/games/{game.pk}/", {"unit_id": unit.pk, "order_type": "move", "target": "PAR"})
        self.assertEqual(response.status_code, 400)

    def test_mixed_stakes_ranked_and_unranked_settlement_uses_reserved_amounts(self):
        for scoring in ("dss", "sos", "unranked"):
            game = self.create(scoring=scoring, token_stake=200)
            basic = self.user(f"basic-{scoring}")
            self.assertEqual(self.client_for(basic).post(f"/api/games/{game.pk}/join/").status_code, 200)
            game.refresh_from_db()
            players = list(game.players.order_by("pk"))
            game.status = "active"
            game.save()
            finish_game(game, players[0])
            payouts = list(GameStake.objects.filter(player__game=game).order_by("player_id").values_list("payout", flat=True))
            self.assertEqual(payouts, [200, 400] if scoring == "unranked" else [600, 0])
            before = list(User.objects.values_list("pk", "tokens_available"))
            settle_game(game.pk)
            self.assertEqual(list(User.objects.values_list("pk", "tokens_available")), before)

    def test_known_world_transform_succeeds_when_unattacked_and_even_bounced_attack_blocks_it(self):
        board = get_map("known_world_901")
        coast_codes = {code for code, _ in board.coasts}
        target = next(row for row in board.provinces if row[2] == "coastal" and row[3] and row[0] not in coast_codes
                      and any(b == row[0] and "A" in allowed for a, b, allowed in board.edges))
        neighboring = next(a for a, b, allowed in board.edges if b == target[0] and "A" in allowed)
        for attacked in (False, True):
            game = Game.objects.create(name=f"Transform {attacked}", creator=self.premium, map_key=board.key, status="active")
            unit = self.position(game, board.countries[0][0], target[0], user=self.premium)
            phase = self.phase(game)
            response = self.client_for(self.premium).post(f"/api/orders/games/{game.pk}/", {
                "unit_id": unit.pk, "order_type": "transform", "transform_to": "fleet"})
            self.assertEqual(response.status_code, 201, response.data)
            if attacked:
                opponent = self.position(game, board.countries[1][0], neighboring, user=self.basic)
                Order.objects.create(phase=phase, unit=opponent, order_type="move", origin_province=opponent.province,
                                     target_province=unit.province)
            resolve_movement_phase(phase)
            unit.refresh_from_db()
            phase.refresh_from_db()
            self.assertEqual(unit.unit_type, "army" if attacked else "fleet")
            transform = next(row for row in phase.resolved_orders_snapshot if row["order_type"] == "transform")
            self.assertEqual(transform["result"], "failed" if attacked else "success")
            self.assertEqual(next(row for row in phase.resolved_state_snapshot["units"] if row["id"] == unit.pk)["unit_type"], unit.unit_type)

    def test_transform_requires_variant_rule_and_explicit_fleet_coast(self):
        board = get_map("known_world_901")
        code, coast = board.coasts[0]
        game = Game.objects.create(name="Coastal transform", creator=self.premium, map_key=board.key, status="active")
        unit = self.position(game, board.countries[0][0], code, user=self.premium)
        self.phase(game)
        client = self.client_for(self.premium)
        payload = {"unit_id": unit.pk, "order_type": "transform", "transform_to": "fleet"}
        self.assertEqual(client.post(f"/api/orders/games/{game.pk}/", payload).status_code, 400)
        self.assertEqual(client.post(f"/api/orders/games/{game.pk}/", {**payload, "target_coast_code": coast}).status_code, 201)
        standard = Game.objects.create(name="No transforms", creator=self.premium, status="active")
        other = self.position(standard, "FRA", "BRE", user=self.premium)
        self.phase(standard)
        self.assertEqual(client.post(f"/api/orders/games/{standard.pk}/", {"unit_id": other.pk,
            "order_type": "transform", "transform_to": "fleet"}).status_code, 400)

    def test_neutral_armies_cannot_receive_orders_disband_on_dislodgement_and_rebuild_only_unowned(self):
        from .services.supply_centers import initialize_supply_centers
        from .services.variant_rules import neutral_rebuild_provinces
        board = get_map("known_world_901")
        def neighbors(code):
            return {a if b == code else b for a, b, allowed in board.edges if "A" in allowed and code in (a, b)}
        target = next(code for code in sorted(board.neutral_centers) if len(neighbors(code)) >= 2)
        first, second = sorted(neighbors(target))[:2]
        game = Game.objects.create(name="Standing army", creator=self.premium, map_key=board.key, status="active")
        player = GamePlayer.objects.create(game=game, user=self.premium, country=board.countries[0][0])
        GamePlayer.objects.create(game=game, user=self.basic, country=board.countries[1][0])
        provinces = {p.code: p for p in Province.objects.filter(map_key=board.key, code__in=[target, first, second])}
        attack = Unit.objects.create(game=game, owner=player, unit_type="army", province=provinces[first])
        support = Unit.objects.create(game=game, owner=player, unit_type="army", province=provinces[second])
        neutral = Unit.objects.create(game=game, owner=None, unit_type="army", province=provinces[target])
        initialize_supply_centers(game)
        phase = self.phase(game)
        self.assertEqual(self.client_for(self.premium).post(f"/api/orders/games/{game.pk}/", {
            "unit_id": neutral.pk, "order_type": "hold"}).status_code, 400)
        Order.objects.create(phase=phase, unit=attack, order_type="move", origin_province=attack.province, target_province=neutral.province)
        Order.objects.create(phase=phase, unit=support, order_type="support", origin_province=support.province,
            supported_unit=attack, supported_origin_province=attack.province, support_target_province=neutral.province)
        resolve_movement_phase(phase)
        self.assertFalse(Unit.objects.filter(pk=neutral.pk).exists())
        self.assertEqual(game.phases.get(status="open").phase_type, "movement")
        self.assertFalse(neutral_rebuild_provinces(game).filter(code=target).exists())
        attack.delete()
        game.phases.filter(status="open").update(status="resolved")
        winter = self.phase(game, season="winter", kind="adjustment")
        resolve_adjustment_phase(winter)
        rebuilt = game.units.get(province=provinces[target])
        self.assertIsNone(rebuilt.owner_id)
        rebuilt.delete()
        SupplyCenterOwnership.objects.filter(game=game, province=provinces[target]).update(owner=player)
        self.assertFalse(neutral_rebuild_provinces(game).filter(code=target).exists())
