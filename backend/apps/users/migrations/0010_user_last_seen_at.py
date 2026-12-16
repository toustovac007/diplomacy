from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("users", "0009_premium_purchase")]
    operations = [
        migrations.AddField(
            model_name="user",
            name="last_seen_at",
            field=models.DateTimeField(null=True, editable=False, db_index=True),
        ),
    ]
