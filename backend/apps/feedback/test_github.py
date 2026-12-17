import hmac
import json
from datetime import timedelta
from unittest.mock import patch

from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.users.models import User
from . import github
from .models import Ticket


@override_settings(ISSUES_APP_ID="1", ISSUES_PRIVATE_KEY="fake", ISSUES_WEBHOOK_SECRET="test")
class GitHubTests(APITestCase):
    def setUp(self):
        self.player = User.objects.create_user(username="player", email="p@example.test")
        self.staff = User.objects.create_user(username="staff", email="s@example.test", is_staff=True)
        self.ticket = Ticket.objects.create(author=self.player, title="Private", description="Original",
                                            notes="Secret", kind="bug", category="map")
        self.url = f"/api/feedback/admin/{self.ticket.pk}/"
        self.client.force_authenticate(self.staff)

    def send(self, action="create", **fields):
        data = {"action": action, "updated": self.ticket.updated.isoformat()}
        if action == "create":
            data.update(title="Map", body="Reviewed", approved=True)
        return self.client.post(self.url + "github/", {**data, **fields}, format="json")

    @patch("apps.feedback.github.cache")
    @patch("apps.feedback.github.jwt.encode", return_value="app-jwt")
    @patch("apps.feedback.github.request")
    def test_scoped_installation_token(self, request, encode, cache):
        cache.get.return_value = None
        request.side_effect = [{"id": 123}, {"token": "short-lived"}]
        self.assertEqual(github.installation_token(), "short-lived")
        self.assertEqual(encode.call_args.kwargs["algorithm"], "RS256")
        self.assertEqual(request.call_args_list[0].args, ("GET", "/repos/toustovac007/diplomacy/installation", "app-jwt"))
        request.assert_called_with("POST", "/app/installations/123/access_tokens", "app-jwt",
                                   {"repositories": ["diplomacy"], "permissions": {"issues": "write"}})

    @patch("apps.feedback.github.Issues")
    def test_staff_and_explicit_review_required(self, client):
        self.assertEqual(self.send(approved=False).status_code, 400)
        with self.settings(ISSUES_APP_ID=""):
            self.assertEqual(self.send().status_code, 503)
        self.client.force_authenticate(self.player)
        self.assertEqual(self.send().status_code, 403)
        self.assertNotIn("github", self.client.get(f"/api/feedback/{self.ticket.pk}/").data)
        client.assert_not_called()

    @patch("apps.feedback.github.installation_token", return_value="token")
    @patch("apps.feedback.github.request")
    def test_only_reviewed_content_is_published_once(self, request, token):
        labels = [{"name": name} for name in github.labels(self.ticket)]
        request.side_effect = [labels, {"number": 42, "labels": labels}]
        result = self.send()
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.data["github"]["number"], 42)
        request.assert_called_with("POST", "/repos/toustovac007/diplomacy/issues", "token",
                                   {"title": "Map", "body": "Reviewed", "labels": [
                                       "bug", "player-feedback", "map", "priority:normal"]}, publishing=True)
        self.ticket.refresh_from_db()
        self.assertEqual(self.send().status_code, 409)
        self.assertEqual(request.call_count, 2)

    @patch("apps.feedback.github.Issues")
    def test_timeout_blocks_repeat_and_allows_later_link(self, client):
        api = client.return_value
        api.create.side_effect = github.GitHubError(uncertain=True)
        self.assertEqual(self.send().status_code, 502)
        self.assertEqual(self.send(retry=True).status_code, 409)
        self.ticket.github_pending_since = timezone.now() - timedelta(minutes=3)
        self.ticket.save()
        self.assertEqual(self.send().status_code, 409)
        api.get.return_value = {"number": 42, "state": "closed", "updated_at": "2026-10-10T12:00:00Z"}
        self.assertEqual(self.send("link", number=42).status_code, 200)
        self.ticket.refresh_from_db()
        self.assertEqual(self.ticket.state, "resolved")
        self.assertIsNone(self.ticket.github_pending_since)
        api.create.assert_called_once()

    @patch("apps.feedback.github.Issues")
    def test_duplicate_does_not_change_primary(self, client):
        Ticket.objects.create(author=self.player, github_number=42)
        client.return_value.get.return_value = {"number": 42, "updated_at": "2026-10-10T12:00:00Z"}
        self.assertEqual(self.send("link", number=42).status_code, 409)
        self.assertEqual(self.send("link", number=42, duplicate=True).status_code, 200)
        client.return_value.sync_priority.assert_not_called()
        self.hook("closed")
        self.ticket.refresh_from_db()
        self.assertEqual(self.ticket.state, "duplicate")
        self.assertEqual(Ticket.objects.get(github_number=42, github_duplicate=False).state, "resolved")

    @patch("apps.feedback.github.installation_token", return_value="token")
    @patch("apps.feedback.github.request")
    def test_replace_only_managed_priority(self, request, token):
        self.ticket.github_number = 42
        labels = [{"name": "priority:normal"}]
        request.side_effect = [labels, labels, None]
        github.Issues().sync_priority(self.ticket, {"labels": [{"name": "priority:high"}, {"name": "custom"}]})
        self.assertEqual([(c.args[0], c.args[1].split("/diplomacy")[1]) for c in request.call_args_list], [
            ("GET", "/labels?per_page=100"), ("POST", "/issues/42/labels"),
            ("DELETE", "/issues/42/labels/priority%3Ahigh")])

    @patch("apps.feedback.github.Issues")
    def test_remote_failure_keeps_review_and_sync_recovers(self, client):
        self.ticket.github_number = 42
        self.ticket.save()
        client.return_value.get.side_effect = github.GitHubError()
        result = self.client.post(self.url, {"updated": self.ticket.updated.isoformat(), "state": "review",
                                             "priority": "high", "notes": "private", "version": ""}, format="json")
        self.assertEqual(result.status_code, 200)
        self.assertTrue(result.data["github"]["error"])
        self.ticket.refresh_from_db()
        self.assertEqual(self.ticket.priority, "high")
        client.return_value.get.side_effect = None
        client.return_value.get.return_value = {"number": 42, "state": "closed", "updated_at": "2026-10-10T13:00:00Z"}
        result = self.send("sync")
        self.assertFalse(result.data["github"]["error"])
        self.assertEqual(result.data["state"], "resolved")

    @patch("apps.feedback.github.installation_token", return_value="token")
    @patch("apps.feedback.github.request")
    def test_pull_request_cannot_be_linked(self, request, token):
        request.return_value = {"number": 42, "pull_request": {}, "updated_at": "2026-10-10T12:00:00Z",
                                "state": "open"}
        self.assertEqual(self.send("link", number=42).status_code, 502)
        self.ticket.refresh_from_db()
        self.assertIsNone(self.ticket.github_number)
        request.assert_called_once()

    @patch("apps.feedback.github.installation_token", return_value="token")
    @patch("apps.feedback.github.request")
    def test_creation_unconfirmed_when_response_is_incomplete(self, request, token):
        request.side_effect = [[{"name": name} for name in github.labels(self.ticket)], {}]
        self.assertEqual(self.send().data["detail"], "pending")
        self.ticket.refresh_from_db()
        self.assertIsNotNone(self.ticket.github_pending_since)

    def hook(self, action, second=0, repo=github.REPO, key=b"test", reason=None):
        data = {"action": action, "repository": {"full_name": repo}, "issue": {
            "number": 42, "updated_at": f"2026-10-10T12:00:{second:02d}Z",
            "state": "closed" if action == "closed" else "open", "state_reason": reason}}
        body = json.dumps(data).encode()
        return self.client.generic("POST", "/api/feedback/github/webhook/", body, content_type="application/json",
                                   HTTP_X_HUB_SIGNATURE_256="sha256=" + hmac.digest(key, body, "sha256").hex(),
                                   HTTP_X_GITHUB_EVENT="issues")

    def test_webhook_verification_ordering_and_notifications(self):
        self.client.force_authenticate(None)
        self.ticket.github_number = 42
        self.ticket.save()
        self.assertEqual(self.hook("closed", key=b"wrong").status_code, 403)
        self.assertEqual(self.hook("closed", repo="other/project").status_code, 403)
        self.assertEqual(self.hook("assigned", 1).status_code, 204)
        self.hook("closed", 3)
        self.hook("closed", 3)
        self.hook("assigned", 2)
        self.hook("reopened", 4)
        self.hook("closed", 5, reason="not_planned")
        self.ticket.refresh_from_db()
        self.assertTrue(self.ticket.author_unread)
        self.assertEqual(list(self.ticket.entries.values_list("state", flat=True)),
                         ["development", "resolved", "review", "rejected"])
