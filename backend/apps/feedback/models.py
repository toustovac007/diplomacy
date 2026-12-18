from django.conf import settings
from django.db import models


class Ticket(models.Model):
    KINDS = ("bug", "idea")
    CATEGORIES = ("map", "orders", "resolution", "chat", "tokens", "interface", "account",
                  "performance", "rules", "mobile", "other")
    STATES = ("new", "review", "question", "planned", "development", "resolved", "rejected", "duplicate")
    PRIORITIES = ("low", "normal", "high", "critical")

    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    kind = models.CharField(max_length=8)
    category = models.CharField(max_length=20)
    title = models.CharField(max_length=120)
    description = models.TextField()
    steps = models.TextField(blank=True)
    expected = models.TextField(blank=True)
    diagnostics = models.JSONField(default=dict)
    state = models.CharField(max_length=16, default="new")
    priority = models.CharField(max_length=12, default="normal")
    version = models.CharField(max_length=60, blank=True)
    notes = models.TextField(blank=True)
    github_number = models.PositiveIntegerField(null=True, db_index=True)
    github_duplicate = models.BooleanField(default=False)
    github_pending_since = models.DateTimeField(null=True)
    github_sync_error = models.BooleanField(default=False)
    github_changed_at = models.DateTimeField(null=True)
    author_unread = models.BooleanField(default=False)
    staff_unread = models.BooleanField(default=True)
    created = models.DateTimeField(auto_now_add=True)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated", "-pk"]
        constraints = [
            models.UniqueConstraint(fields=["github_number"], condition=models.Q(github_duplicate=False),
                                    name="one_primary_ticket_per_issue"),
        ]
        indexes = [models.Index(fields=["author", "created"])]

    def __str__(self):
        return f"#{self.pk} {self.title}"


class Entry(models.Model):
    ticket = models.ForeignKey(Ticket, related_name="entries", on_delete=models.CASCADE)
    staff = models.BooleanField()
    writer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    message = models.TextField(blank=True)
    state = models.CharField(max_length=16, blank=True)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["pk"]


class Screenshot(models.Model):
    # Private, transactionally stored. Never served from the public media directory.
    ticket = models.ForeignKey(Ticket, related_name="screenshots", on_delete=models.CASCADE)
    content = models.BinaryField()


class AdminEvent(models.Model):
    created = models.DateTimeField(auto_now_add=True)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    actor_name = models.CharField(max_length=150)
    action = models.CharField(max_length=24)
    target = models.CharField(max_length=12)
    target_id = models.PositiveBigIntegerField()
    name = models.CharField(max_length=150)
    reason = models.CharField(max_length=500)
    before = models.JSONField()
    after = models.JSONField()
    request_id = models.UUIDField(unique=True)

    class Meta:
        ordering = ["-pk"]
