from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("games", "0016_lifecycle_backfill")]

    operations = [
        migrations.AddField(model_name="game", name="gunboat", field=models.BooleanField(default=False)),
        migrations.AddField(model_name="game", name="country_draft", field=models.BooleanField(default=False)),
        migrations.AddField(model_name="gameplayer", name="country_preferences",
                            field=models.JSONField(blank=True, default=None, null=True)),
    ]
