"""Install immutable variant geography once, isolated from the standard map."""
import hashlib
import json
from dataclasses import asdict

from django.db import transaction

from .definitions.catalog import get_map
from .models import Coast, Country, MapInstallation, Province, ProvinceAdjacency


@transaction.atomic
def install_variant(key):
    if key == "standard":
        return
    board = get_map(key)
    installation, _ = MapInstallation.objects.select_for_update().get_or_create(key=key)
    definition = {field: getattr(board, field) for field in
        ("countries", "provinces", "coasts", "edges", "starting_units", "initial_owners", "initial_year")}
    definition["rules"] = asdict(board.rules)
    fingerprint = hashlib.sha256(json.dumps(definition,
        sort_keys=True).encode()).hexdigest()
    if installation.fingerprint:
        if installation.fingerprint != fingerprint:
            raise ValueError("Installed map definition changed; an explicit data migration is required.")
        return
    if Country.objects.filter(map_key=key).exists() or Province.objects.filter(map_key=key).exists():
        raise ValueError("Incomplete variant installation; refusing to overwrite geography.")
    Country.objects.bulk_create([Country(map_key=key, code=code, name=name) for code, name in board.countries])
    countries = {country.code: country for country in Country.objects.filter(map_key=key)}
    Province.objects.bulk_create([Province(map_key=key, code=code, name=name, province_type=terrain,
        is_supply_center=center, home_country=countries.get(home)) for code, name, terrain, center, home in board.provinces])
    provinces = {province.code: province for province in Province.objects.filter(map_key=key)}
    Coast.objects.bulk_create([Coast(province=provinces[code], code=coast) for code, coast in board.coasts])
    coasts = {(coast.province_id, coast.code): coast for coast in Coast.objects.filter(province__map_key=key)}
    def location(value):
        code, _, coast = value.partition("/")
        province = provinces[code]
        return province, coasts.get((province.pk, coast))
    edges = []
    for a, b, allowed in board.edges:
        province_a, coast_a = location(a)
        province_b, coast_b = location(b)
        for source, target, from_coast, to_coast in ((province_a, province_b, coast_a, coast_b),
                                                   (province_b, province_a, coast_b, coast_a)):
            edges.append(ProvinceAdjacency(from_province=source, to_province=target, from_coast=from_coast,
                to_coast=to_coast, army_allowed="A" in allowed, fleet_allowed="F" in allowed))
    ProvinceAdjacency.objects.bulk_create(edges)
    installation.fingerprint = fingerprint
    installation.save(update_fields=["fingerprint"])
