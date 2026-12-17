import hmac
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from . import github
from .models import Entry, Ticket
from .views import PrivateView, detail


class IssueInput(serializers.Serializer):
    action = serializers.ChoiceField(choices=("create", "link", "sync"))
    updated = serializers.DateTimeField()
    title = serializers.CharField(max_length=180, required=False, trim_whitespace=False)
    body = serializers.CharField(max_length=16000, required=False, trim_whitespace=False)
    number = serializers.IntegerField(min_value=1, max_value=2147483647, required=False)
    duplicate = serializers.BooleanField(default=False)
    approved = serializers.BooleanField(default=False)
    retry = serializers.BooleanField(default=False)

    def validate(self, attrs):
        if attrs["action"] == "create":
            if not attrs["approved"] or not all(attrs.get(k, "").strip() for k in ("title", "body")):
                raise serializers.ValidationError("approval_required")
        if attrs["action"] == "link" and not attrs.get("number"):
            raise serializers.ValidationError("number_required")
        return attrs


def change_state(ticket, state):
    if not state or ticket.state == state:
        return
    ticket.state = state
    ticket.author_unread = True
    Entry.objects.create(ticket=ticket, staff=True, state=state)


def issue_state(issue, action):
    if issue.get("state") == "closed":
        return {"not_planned": "rejected", "duplicate": "duplicate"}.get(issue.get("state_reason"), "resolved")
    if action == "reopened":
        return "review"
    names = {item["name"].lower() for item in issue.get("labels", [])}
    if action == "assigned" or names.intersection({"in-progress", "in progress", "status:in-progress"}):
        return "development"
    if action == "sync":
        return "development" if issue.get("assignees") else "review"
    return None


class IssueAction(PrivateView):
    staff = True

    def post(self, request, pk):
        form = IssueInput(data=request.data)
        form.is_valid(raise_exception=True)
        fields = form.validated_data
        action = fields["action"]
        if not github.configured():
            return Response({"detail": "disabled"}, status=503)
        with transaction.atomic():
            ticket = get_object_or_404(Ticket.objects.select_for_update(), pk=pk)
            if fields["updated"] != ticket.updated or bool(ticket.github_number) != (action == "sync"):
                return Response({"detail": "conflict"}, status=409)
            now = timezone.now()
            if ticket.github_pending_since and (now - ticket.github_pending_since < timedelta(minutes=2)
                                                or (action == "create" and not fields["retry"])):
                return Response({"detail": "pending"}, status=409)
            if action == "create":
                # Commit the reservation before sending a non-idempotent request.
                ticket.github_pending_since = now
                ticket.save(update_fields=["github_pending_since"])

        try:
            client = github.Issues()
            if action == "create":
                issue = client.create(ticket, fields["title"], fields["body"])
            else:
                issue = client.get(ticket.github_number or fields["number"])
        except github.GitHubError as exc:
            if action == "create" and not exc.uncertain:
                Ticket.objects.filter(pk=pk, github_pending_since=now).update(github_pending_since=None)
            return Response({"detail": "pending" if exc.uncertain else "github_failed"}, status=502)

        try:
            with transaction.atomic():
                current = Ticket.objects.select_for_update().get(pk=pk)
                if action == "create":
                    if current.github_pending_since != now:
                        return Response({"detail": "conflict"}, status=409)
                elif current.updated != ticket.updated or current.github_pending_since != ticket.github_pending_since:
                    return Response({"detail": "conflict"}, status=409)
                current.github_pending_since = None
                current.github_number = issue["number"]
                if action == "link":
                    current.github_duplicate = fields["duplicate"]
                    if current.github_duplicate:
                        change_state(current, "duplicate")
                if action != "create" and not current.github_duplicate:
                    state = issue_state(issue, "sync" if action == "sync" else "link")
                    if state == "review" and current.state not in ("resolved", "rejected", "duplicate"):
                        state = None
                    change_state(current, state)
                    current.github_changed_at = parse_datetime(issue["updated_at"])
                current.save()
        except IntegrityError:
            return Response({"detail": "linked"}, status=409)
        github.push_priority(current, client, issue)
        return Response(detail(current, True))


class IssueWebhook(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        secret = settings.ISSUES_WEBHOOK_SECRET
        signature = request.headers.get("X-Hub-Signature-256", "")
        if not secret or not signature.isascii() or not hmac.compare_digest(
            "sha256=" + hmac.digest(secret.encode(), request.body, "sha256").hex(), signature
        ):
            return Response(status=403)
        if request.headers.get("X-GitHub-Event") != "issues":
            return Response(status=204)
        data = request.data
        if not isinstance(data, dict) or not isinstance(data.get("repository"), dict):
            return Response(status=400)
        if str(data["repository"].get("full_name")).lower() != github.REPO:
            return Response(status=403)
        action = data.get("action")
        issue = data.get("issue", {})
        if not isinstance(issue, dict):
            return Response(status=400)
        if action not in ("assigned", "labeled", "closed", "reopened") or "pull_request" in issue:
            return Response(status=204)
        number = issue.get("number")
        if not isinstance(number, int) or number <= 0:
            return Response(status=400)
        try:
            stamp = parse_datetime(issue.get("updated_at", ""))
        except (ValueError, TypeError):
            return Response(status=400)
        if not stamp or timezone.is_naive(stamp):
            return Response(status=400)
        if action == "labeled" and data.get("label", {}).get("name", "").lower() not in (
                "in-progress", "in progress", "status:in-progress"):
            return Response(status=204)
        state = issue_state(issue, action)
        with transaction.atomic():
            ticket = Ticket.objects.select_for_update().filter(github_number=number, github_duplicate=False).first()
            if ticket and state and (not ticket.github_changed_at or stamp > ticket.github_changed_at):
                ticket.github_changed_at = stamp
                change_state(ticket, state)
                ticket.save()
        return Response(status=204)
