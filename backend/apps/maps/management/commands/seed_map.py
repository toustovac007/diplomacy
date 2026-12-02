from django.core.management.base import BaseCommand

from apps.maps.definitions.standard import COUNTRIES, PROVINCES, COASTS, EDGES
from apps.maps.models import Country, Province, Coast, ProvinceAdjacency


class Command(BaseCommand):
    help = "Naplní databázi kompletní standardní mapou Diplomacy."

    def handle(self, *args, **options):
        self._seed_countries()
        self._seed_provinces()
        self._seed_coasts()
        self._seed_adjacencies()
        self._validate_map()

        self.stdout.write(
            self.style.SUCCESS("Kompletní standardní mapa Diplomacy byla vytvořena a ověřena.")
        )

    def _seed_countries(self):
        for code, name in COUNTRIES:
            Country.objects.update_or_create(map_key="standard", code=code, defaults={"name": name})

        self.stdout.write(f"Státy: {Country.objects.filter(map_key="standard", code__in=[c[0] for c in COUNTRIES]).count()}")

    def _seed_provinces(self):
        countries = {country.code: country for country in Country.objects.filter(map_key="standard")}

        for code, name, province_type, is_supply_center, home_country_code in PROVINCES:
            Province.objects.update_or_create(
                map_key="standard", code=code,
                defaults={
                    "name": name,
                    "province_type": province_type,
                    "is_supply_center": is_supply_center,
                    "home_country": countries.get(home_country_code),
                },
            )

        self.stdout.write(f"Provincie: {Province.objects.filter(map_key="standard", code__in=[p[0] for p in PROVINCES]).count()}")

    def _seed_coasts(self):
        for province_code, coast_code in COASTS:
            province = Province.objects.get(map_key="standard", code=province_code)
            Coast.objects.update_or_create(
                province=province,
                code=coast_code,
            )

        self.stdout.write(f"Pobřeží: {Coast.objects.filter(province__map_key="standard", province__code__in=['BUL', 'SPA', 'STP']).count()}")

    @staticmethod
    def _location(location):
        if "/" in location:
            province_code, coast_code = location.split("/", 1)
        else:
            province_code, coast_code = location, None

        province = Province.objects.get(map_key="standard", code=province_code)
        coast = None

        if coast_code:
            coast = Coast.objects.get(
                province=province,
                code=coast_code,
            )

        return province, coast

    def _seed_adjacencies(self):
        # Map adjacency is static metadata. Rebuilding it prevents old/test edges
        # from remaining in the database after changes to the seed data.
        ProvinceAdjacency.objects.filter(from_province__map_key="standard").delete()

        for location_a, location_b, units in EDGES:
            province_a, coast_a = self._location(location_a)
            province_b, coast_b = self._location(location_b)

            army_allowed = "A" in units
            fleet_allowed = "F" in units

            ProvinceAdjacency.objects.create(
                from_province=province_a,
                to_province=province_b,
                from_coast=coast_a,
                to_coast=coast_b,
                army_allowed=army_allowed,
                fleet_allowed=fleet_allowed,
            )

            ProvinceAdjacency.objects.create(
                from_province=province_b,
                to_province=province_a,
                from_coast=coast_b,
                to_coast=coast_a,
                army_allowed=army_allowed,
                fleet_allowed=fleet_allowed,
            )

        self.stdout.write(
            f"Směrové sousednosti: {ProvinceAdjacency.objects.filter(from_province__map_key="standard").count()} "
            f"({len(EDGES)} obousměrných hran)"
        )

    def _validate_map(self):
        expected_codes = {province[0] for province in PROVINCES}
        actual_codes = set(
            Province.objects.filter(map_key="standard", code__in=expected_codes).values_list("code", flat=True)
        )

        if actual_codes != expected_codes:
            missing = sorted(expected_codes - actual_codes)
            raise RuntimeError(f"Chybí provincie: {missing}")

        if len(PROVINCES) != 75:
            raise RuntimeError(f"Definice mapy má {len(PROVINCES)} provincií místo 75.")

        supply_centers = Province.objects.filter(
            map_key="standard", code__in=expected_codes,
            is_supply_center=True,
        ).count()
        if supply_centers != 34:
            raise RuntimeError(f"Mapa má {supply_centers} supply center místo 34.")

        home_centers = Province.objects.filter(
            map_key="standard", code__in=expected_codes,
            is_supply_center=True,
            home_country__isnull=False,
        ).count()
        if home_centers != 22:
            raise RuntimeError(f"Mapa má {home_centers} domácích center místo 22.")

        coast_set = set(
            Coast.objects.filter(province__map_key="standard", province__code__in=["BUL", "SPA", "STP"])
            .values_list("province__code", "code")
        )
        if coast_set != set(COASTS):
            raise RuntimeError(f"Chybná pobřeží: {sorted(coast_set)}")

        # Every generated route must exist in both directions with identical unit permissions.
        for adjacency in ProvinceAdjacency.objects.select_related(
            "from_province", "to_province", "from_coast", "to_coast"
        ):
            reverse_exists = ProvinceAdjacency.objects.filter(
                from_province=adjacency.to_province,
                to_province=adjacency.from_province,
                from_coast=adjacency.to_coast,
                to_coast=adjacency.from_coast,
                army_allowed=adjacency.army_allowed,
                fleet_allowed=adjacency.fleet_allowed,
            ).exists()

            if not reverse_exists:
                raise RuntimeError(f"Chybí opačná sousednost pro {adjacency}.")

        # Important standard-map non-adjacencies: fleets must go through a province/canal.
        forbidden_fleet_pairs = [
            ("BLA", "AEG"),  # via Constantinople
            ("BAL", "SKA"),  # via Denmark or Sweden
        ]
        for code_a, code_b in forbidden_fleet_pairs:
            if ProvinceAdjacency.objects.filter(
                from_province__code=code_a,
                to_province__code=code_b,
                fleet_allowed=True,
            ).exists():
                raise RuntimeError(f"Neplatná fleet sousednost {code_a} -> {code_b}.")

        # Inland provinces must never have a fleet route.
        invalid_inland_fleet = ProvinceAdjacency.objects.filter(
            fleet_allowed=True,
            from_province__province_type="inland",
        ).exists()
        if invalid_inland_fleet:
            raise RuntimeError("Vnitrozemská provincie má povolený pohyb flotily.")

        self.stdout.write(
            self.style.SUCCESS(
                "Kontrola: 75 provincií, 34 center, 22 domácích center, "
                "6 pobřeží a obousměrné sousednosti jsou v pořádku."
            )
        )
