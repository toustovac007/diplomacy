from io import BytesIO

from PIL import Image, ImageOps
from rest_framework import serializers

from apps.games.services.participation import visible_games
from .models import Ticket


def clean_image(upload):
    if upload.size > 5 * 1024 * 1024:
        raise serializers.ValidationError("image_size")
    try:
        with Image.open(upload, formats=["PNG", "JPEG", "WEBP"]) as image:
            if image.width * image.height > 16_000_000 or getattr(image, "is_animated", False):
                raise serializers.ValidationError("image_size")
            image.thumbnail((2560, 2560))
            clean = ImageOps.exif_transpose(image).convert("RGB")
            clean.info.clear()
            out = BytesIO()
            clean.save(out, format="JPEG", quality=88)
            return out.getvalue()
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError, OverflowError):
        raise serializers.ValidationError("image_format") from None


class NewTicket(serializers.Serializer):
    kind = serializers.ChoiceField(choices=Ticket.KINDS)
    category = serializers.ChoiceField(choices=Ticket.CATEGORIES)
    title = serializers.CharField(max_length=120)
    description = serializers.CharField(max_length=5000)
    steps = serializers.CharField(max_length=2500, allow_blank=True, required=False)
    expected = serializers.CharField(max_length=1500, allow_blank=True, required=False)
    game_id = serializers.IntegerField(min_value=1, max_value=2**63 - 1, required=False)
    browser = serializers.CharField(max_length=64, required=False)
    system = serializers.CharField(max_length=40, required=False)
    viewport = serializers.RegexField(r"^[0-9]{1,6}x[0-9]{1,6}$", required=False)
    device = serializers.ChoiceField(choices=["mobile", "desktop"], required=False)
    build = serializers.CharField(max_length=40, required=False)

    def validate(self, attrs):
        user = self.context["request"].user
        info = {key: attrs.pop(key) for key in ("browser", "system", "device", "viewport", "build") if key in attrs}
        info["account"] = "guest" if user.is_guest else user.account_type
        game_id = attrs.pop("game_id", None)
        if game_id:
            game = visible_games(user).filter(pk=game_id).first()
            if not game:
                raise serializers.ValidationError({"game_id": "unavailable"})
            info.update(game_id=game_id, map=game.map_key)
            phase = game.phases.filter(status="open").order_by("-sequence").first()
            if phase:
                info.update(year=phase.year, season=phase.season, phase=phase.phase_type)
        attrs["diagnostics"] = info
        return attrs


class Reply(serializers.Serializer):
    message = serializers.CharField(max_length=3000)


class Review(serializers.Serializer):
    message = serializers.CharField(max_length=3000, allow_blank=True, required=False)
    state = serializers.ChoiceField(choices=Ticket.STATES)
    priority = serializers.ChoiceField(choices=Ticket.PRIORITIES)
    notes = serializers.CharField(max_length=5000, allow_blank=True)
    version = serializers.CharField(max_length=60, allow_blank=True)
    updated = serializers.DateTimeField()


class Selection(serializers.Serializer):
    ids = serializers.ListField(child=serializers.IntegerField(min_value=1, max_value=2**63 - 1),
                                min_length=1, max_length=50)
