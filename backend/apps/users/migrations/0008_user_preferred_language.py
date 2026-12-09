from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("users", "0007_user_account_type")]

    operations = [
        migrations.AddField(
            model_name="user",
            name="preferred_language",
            field=models.CharField(blank=True, choices=[("cs", "Čeština"), ("en", "English")], max_length=2, null=True),
        ),
    ]
