from io import StringIO

from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.games.models import Game, GamePlayer
from apps.maps.definitions.prototypes import PROFILES
from apps.maps.definitions.standard import STANDARD_MAP, STARTING_UNITS
from apps.maps.models import Country, Province, Coast, ProvinceAdjacency
from apps.maps.rules import can_army_move, can_fleet_move
from apps.users.models import User


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend", GAME_CREATE_COOLDOWN_SECONDS=0)
class StandardMapIntegrationTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_map", stdout=StringIO())

    def test_seed_remains_standard_and_repeatable(self):
        before = list(Province.objects.order_by("code").values_list(
            "pk", "code", "name", "province_type", "is_supply_center", "home_country__code"))
        call_command("seed_map", stdout=StringIO())
        after = list(Province.objects.order_by("code").values_list(
            "pk", "code", "name", "province_type", "is_supply_center", "home_country__code"))
        self.assertEqual(before, after)
        self.assertEqual((Country.objects.count(), Province.objects.count(), Coast.objects.count(),
                          ProvinceAdjacency.objects.count()), (7, 75, 6, 428))
        self.assertEqual(set(Province.objects.values_list("code", flat=True)), STANDARD_MAP.province_codes)

    def test_in_memory_movement_matches_existing_orm_rules(self):
        provinces = {province.code: province for province in Province.objects.all()}
        coasts = {(coast.province.code, coast.code): coast for coast in Coast.objects.select_related("province")}
        for origin, target, from_coast, to_coast in (
            ("PAR", "BUR", None, None), ("LON", "NTH", None, None),
            ("GAS", "SPA", None, "nc"), ("GAS", "SPA", None, "sc"),
            ("MAR", "SPA", None, "sc"), ("GAS", "SPA", None, None),
            ("SPA", "MAR", "nc", None), ("SPA", "MAR", "sc", None),
            ("BLA", "AEG", None, None), ("BAL", "SKA", None, None),
        ):
            with self.subTest(origin=origin, target=target, coast=(from_coast, to_coast)):
                self.assertEqual(STANDARD_MAP.can_move("army", origin, target),
                                 can_army_move(provinces[origin], provinces[target]))
                self.assertEqual(STANDARD_MAP.can_move("fleet", origin, target,
                    from_coast=from_coast, to_coast=to_coast), can_fleet_move(
                    provinces[origin], provinces[target], coasts.get((origin, from_coast)),
                    coasts.get((target, to_coast))))

    def test_unknown_variant_payloads_cannot_start_variant_games(self):
        users = []
        for name in ("map_creator", "map_peer"):
            email = f"{name}@example.test"
            users.append(User.objects.create_user(username=name, email=email,
                email_verified_at=timezone.now(), email_verified_for=email))
        creator, peer = APIClient(), APIClient()
        creator.force_authenticate(users[0])
        peer.force_authenticate(users[1])
        for profile in PROFILES:
            with self.subTest(profile=profile.key):
                response = creator.post("/api/games/", {"name": f"Standard only {profile.key}",
                    "variant": profile.key, "map_variant": profile.key, "map": profile.key}, format="json")
                self.assertEqual(response.status_code, 201, response.data)
                for field in ("variant", "map_variant", "map"):
                    self.assertNotIn(field, response.data)
                game_id = response.data["id"]
                self.assertEqual(peer.post(f"/api/games/{game_id}/join/").status_code, 200)
                start = creator.post(f"/api/games/{game_id}/start/")
                self.assertEqual(start.status_code, 200, start.data)
                game = Game.objects.get(pk=game_id)
                self.assertEqual(game.max_players, 7)
                self.assertTrue(set(game.players.values_list("country", flat=True))
                                <= {country for country, _ in STANDARD_MAP.countries})
                active = set(game.players.values_list("country", flat=True))
                for neutral in (False, True):
                    expected = sum(len(units) for country, units in STARTING_UNITS.items()
                                   if (country not in active) == neutral)
                    self.assertEqual(game.units.filter(owner__isnull=neutral).count(), expected)
                self.assertEqual(game.phases.get().year, 1901)
                self.assertEqual(game.supply_center_ownerships.count(), 34)
        self.assertEqual(Province.objects.count(), 75)
        self.assertEqual(len(GamePlayer.COUNTRY_CHOICES), 7)

    def test_no_map_catalog_is_exposed_over_http(self):
        client = APIClient()
        for route in ("/api/maps/", "/api/maps/variants/", "/api/games/variants/"):
            with self.subTest(route=route):
                self.assertEqual(client.get(route).status_code, 404)
