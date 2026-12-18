# Create your models here.

import uuid

from django.conf import settings
from django.contrib.auth.models import AbstractUser
from django.db import models, transaction
from django.utils import timezone


class PremiumPurchase(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    amount = models.PositiveIntegerField()
    stripe_session_id = models.CharField(max_length=255, null=True, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    closed_at = models.DateTimeField(null=True)
    paid_at = models.DateTimeField(null=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user"], condition=models.Q(closed_at__isnull=True),
                                    name="one_open_premium_purchase_per_user"),
        ]


class User(AbstractUser):
    class AccountType(models.TextChoices):
        BASIC = "basic", "Basic"
        PREMIUM = "premium", "Premium"

    class Language(models.TextChoices):
        CZECH = "cs", "Čeština"
        ENGLISH = "en", "English"

    NEW_USERNAME_MAX_LENGTH = 32
    email = models.EmailField(unique=True, null=True)
    # Guest identity is independent of the Basic/Premium subscription.
    guest_code = models.CharField(max_length=9, unique=True, null=True, editable=False)
    guest_recovery_digest = models.CharField(max_length=67, unique=True, null=True, editable=False)
    guest_resume_digest = models.CharField(max_length=64, unique=True, null=True, editable=False)
    account_type = models.CharField(max_length=7, choices=AccountType.choices, default=AccountType.BASIC)
    preferred_language = models.CharField(max_length=2, choices=Language.choices, null=True, blank=True)
    last_game_created_at = models.DateTimeField(null=True, blank=True, editable=False)
    suspended_until = models.DateTimeField(null=True, editable=False, db_index=True)
    last_seen_at = models.DateTimeField(null=True, editable=False, db_index=True)
    tokens_available = models.PositiveBigIntegerField(default=1000, editable=False)
    last_token_refill_at = models.DateTimeField(null=True, blank=True, editable=False)
    token_refill_due_at = models.DateTimeField(null=True, blank=True, db_index=True, editable=False)
    email_verified_at = models.DateTimeField(null=True, blank=True)
    email_verified_for = models.EmailField(blank=True, default="")

    class Meta(AbstractUser.Meta):
        constraints = [
            models.CheckConstraint(condition=models.Q(account_type__in=("basic", "premium")),
                                   name="user_account_type_valid"),
            models.CheckConstraint(
                condition=(
                    models.Q(guest_code__isnull=True, guest_resume_digest__isnull=True, email__isnull=False)
                    | models.Q(guest_code__isnull=False, email__isnull=True, account_type="basic")
                ),
                name="user_guest_identity_valid",
            ),
        ]

    @property
    def is_guest(self):
        return self.guest_code is not None

    @property
    def is_premium(self):
        return self.account_type == self.AccountType.PREMIUM

    @property
    def email_language(self):
        if self.preferred_language in self.Language.values:
            return self.preferred_language
        return settings.LANGUAGE_CODE

    @property
    def is_email_verified(self):
        # Changing the address (including through admin) invalidates its proof.
        return bool(self.email and self.email_verified_at and
                    self.email.strip().lower() == self.email_verified_for.strip().lower())

    def save(self, *args, **kwargs):
        fields = kwargs.get("update_fields")
        if self.pk and (fields is None or "email" in fields):
            with transaction.atomic():
                previous = type(self).objects.select_for_update().filter(pk=self.pk).first()
                if previous and (previous.email or "").strip().lower() != (self.email or "").strip().lower():
                    self.email_verified_at, self.email_verified_for = None, ""
                    if fields is not None:
                        kwargs["update_fields"] = set(fields) | {"email_verified_at", "email_verified_for"}
                    EmailVerification.objects.filter(user_id=self.pk).update(token_digest=None, consumed_at=timezone.now())
                return super().save(*args, **kwargs)
        return super().save(*args, **kwargs)


class GuestDevice(models.Model):
    """Additional devices. The original browser retains its pre-existing binding on User."""
    user = models.ForeignKey(User, related_name="guest_devices", on_delete=models.CASCADE)
    resume_digest = models.CharField(max_length=64, unique=True, null=True)
    expires_at = models.DateTimeField(db_index=True)


class EmailVerification(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE)
    email = models.EmailField(blank=True)
    token_digest = models.CharField(max_length=64, null=True, unique=True)
    expires_at = models.DateTimeField(null=True)
    consumed_at = models.DateTimeField(null=True)
    last_sent_at = models.DateTimeField(null=True)
    window_start = models.DateTimeField(null=True)
    send_count = models.PositiveIntegerField(default=0)


class TokenEntry(models.Model):
    """Movements relative to the account's one-time initial balance."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="token_entries")
    game = models.ForeignKey("games.Game", null=True, on_delete=models.SET_NULL, related_name="token_entries")
    kind = models.CharField(max_length=16, choices=[
        ("admin", "Administrator adjustment"),
        ("stake", "Stake"), ("forfeit", "Elimination"),
        ("settlement", "Settlement"), ("refill", "Minimum refill"),
        ("refund", "Returned stake"),
    ])
    available_delta = models.BigIntegerField(default=0)
    frozen_delta = models.BigIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["pk"]


class VerificationRequestLimit(models.Model):
    key = models.CharField(max_length=64, primary_key=True)
    window_start = models.DateTimeField()
    count = models.PositiveIntegerField(default=0)


PROVIDERS = [("google", "Google"), ("github", "GitHub")]


class SocialIdentity(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="social_identities")
    provider = models.CharField(max_length=10, choices=PROVIDERS)
    subject = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)
    last_login_at = models.DateTimeField(null=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["provider", "subject"], name="unique_provider_subject"),
            models.UniqueConstraint(fields=["user", "provider"], name="unique_user_provider"),
        ]


class OAuthFlow(models.Model):
    provider = models.CharField(max_length=10, choices=PROVIDERS)
    state_digest = models.CharField(max_length=64, unique=True)
    code_verifier = models.CharField(max_length=128)
    nonce = models.CharField(max_length=128, blank=True)
    intent = models.CharField(max_length=5, choices=[("login", "Login"), ("link", "Link")])
    user = models.ForeignKey(User, null=True, on_delete=models.CASCADE)
    binding_digest = models.CharField(max_length=64)
    expires_at = models.DateTimeField(db_index=True)
    consumed_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)


class OAuthLoginTicket(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    token_digest = models.CharField(max_length=64, unique=True)
    binding_digest = models.CharField(max_length=64)
    cookie_name = models.CharField(max_length=80)
    expires_at = models.DateTimeField(db_index=True)
    used_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)
