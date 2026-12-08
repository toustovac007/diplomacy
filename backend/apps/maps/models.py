from django.db import models
from django.utils.translation import gettext_lazy


class MapInstallation(models.Model):
    key = models.CharField(max_length=32, primary_key=True)
    fingerprint = models.CharField(max_length=64, blank=True)


class Country(models.Model):
    map_key = models.CharField(max_length=32, default="standard", db_index=True)
    code = models.CharField(
        max_length=64,
    )

    name = models.CharField(
        max_length=128,
    )

    class Meta:
        constraints = [models.UniqueConstraint(fields=["map_key", "code"], name="country_map_code_unique"),
                       models.UniqueConstraint(fields=["map_key", "name"], name="country_map_name_unique")]

    def __str__(self):
        return self.name


class Province(models.Model):
    map_key = models.CharField(max_length=32, default="standard", db_index=True)
    TYPE_CHOICES = [
        ("inland", gettext_lazy("Vnitrozemí")),
        ("coastal", gettext_lazy("Pobřeží")),
        ("sea", gettext_lazy("Moře")),
    ]

    code = models.CharField(
        max_length=64,
    )

    name = models.CharField(
        max_length=128,
    )

    province_type = models.CharField(
        max_length=10,
        choices=TYPE_CHOICES,
    )

    is_supply_center = models.BooleanField(
        default=False,
    )

    home_country = models.ForeignKey(
        Country,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="home_provinces",
    )

    class Meta:
        constraints = [models.UniqueConstraint(fields=["map_key", "code"], name="province_map_code_unique"),
                       models.UniqueConstraint(fields=["map_key", "name"], name="province_map_name_unique")]

    def __str__(self):
        return self.name


class Coast(models.Model):
    COAST_CHOICES = [
        ("nc", gettext_lazy("Severní pobřeží")),
        ("sc", gettext_lazy("Jižní pobřeží")),
        ("ec", gettext_lazy("Východní pobřeží")),
    ]

    province = models.ForeignKey(
        Province,
        on_delete=models.CASCADE,
        related_name="coasts",
    )

    code = models.CharField(
        max_length=2,
        choices=COAST_CHOICES,
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["province", "code"],
                name="unique_province_coast",
            )
        ]

    def __str__(self):
        return f"{self.province.name} ({self.code.upper()})"


class ProvinceAdjacency(models.Model):
    from_province = models.ForeignKey(
        Province,
        on_delete=models.CASCADE,
        related_name="outgoing_adjacencies",
    )

    to_province = models.ForeignKey(
        Province,
        on_delete=models.CASCADE,
        related_name="incoming_adjacencies",
    )

    army_allowed = models.BooleanField(
        default=False,
    )

    fleet_allowed = models.BooleanField(
        default=False,
    )

    from_coast = models.ForeignKey(
        Coast,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="+",
    )

    to_coast = models.ForeignKey(
        Coast,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="+",
    )

    def __str__(self):
        return (
            f"{self.from_province.code} -> "
            f"{self.to_province.code}"
        )
