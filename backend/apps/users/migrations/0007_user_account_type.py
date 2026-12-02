from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("users", "0006_alter_tokenentry_kind")]

    operations = [
        # Fill existing rows once; future accounts use the basic model default below.
        migrations.AddField(
            model_name="user",
            name="account_type",
            field=models.CharField(choices=[("basic", "Basic"), ("premium", "Premium")],
                                   default="premium", max_length=7),
            preserve_default=False,
        ),
        migrations.AlterField(
            model_name="user",
            name="account_type",
            field=models.CharField(choices=[("basic", "Basic"), ("premium", "Premium")],
                                   default="basic", max_length=7),
        ),
        migrations.AddConstraint(
            model_name="user",
            constraint=models.CheckConstraint(condition=models.Q(account_type__in=("basic", "premium")),
                                              name="user_account_type_valid"),
        ),
    ]
