"""GitHub App transport for one repository. No OAuth login credentials are used."""
from time import monotonic, time
from urllib.parse import quote

import jwt
import requests
from django.conf import settings
from django.core.cache import cache
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.views.decorators.debug import sensitive_variables

from .models import Ticket

REPO = "toustovac007/diplomacy"
API = "https://api.github.com"
PRIORITY = {"priority:" + p for p in Ticket.PRIORITIES}


class GitHubError(Exception):
    def __init__(self, uncertain=False):
        self.uncertain = uncertain


def configured():
    return bool(settings.ISSUES_APP_ID and settings.ISSUES_PRIVATE_KEY and settings.ISSUES_WEBHOOK_SECRET)


def labels(ticket):
    return ["bug" if ticket.kind == "bug" else "enhancement", "player-feedback",
            ticket.category, "priority:" + ticket.priority]


def metadata(ticket):
    return {
        "configured": configured(), "repository": REPO, "labels": labels(ticket),
        "number": ticket.github_number, "duplicate": ticket.github_duplicate,
        "pending": bool(ticket.github_pending_since), "error": ticket.github_sync_error,
    }


@sensitive_variables()
def request(method, path, token, payload=None, *, publishing=False, missing_ok=False):
    try:
        response = requests.request(method, API + path, json=payload, timeout=(10, 12), allow_redirects=False,
                                    headers={"Authorization": "Bearer " + token,
                                             "Accept": "application/vnd.github+json"})
        if missing_ok and response.status_code == 404:
            return None
        if not 200 <= response.status_code < 300:
            raise GitHubError(uncertain=publishing and response.status_code >= 500)
        return response.json() if response.status_code != 204 else None
    except (requests.RequestException, ValueError):
        raise GitHubError(uncertain=publishing) from None


@sensitive_variables()
def installation_token():
    if not configured():
        raise GitHubError()
    key = "feedback:github:" + settings.ISSUES_APP_ID
    token = cache.get(key)
    if token:
        return token
    now = int(time())
    try:
        signed = jwt.encode({"iss": settings.ISSUES_APP_ID, "iat": now - 60, "exp": now + 480},
                            settings.ISSUES_PRIVATE_KEY, algorithm="RS256")
        install = request("GET", f"/repos/{REPO}/installation", signed)
        ident = int(install["id"])
        result = request("POST", f"/app/installations/{ident}/access_tokens", signed,
                         {"repositories": [REPO.split("/")[1]], "permissions": {"issues": "write"}})
        token = result["token"]
    except (jwt.PyJWTError, ValueError, TypeError, KeyError):
        raise GitHubError() from None
    cache.set(key, token, 3000)
    return token


class Issues:
    def __init__(self):
        # Leave time for the response before the 60s worker timeout.
        self.last_start = monotonic() + 30
        self.token = installation_token()

    def call(self, method, path, payload=None, **options):
        if monotonic() > self.last_start:
            raise GitHubError()
        return request(method, f"/repos/{REPO}" + path, self.token, payload, **options)

    def get(self, number):
        issue = self.call("GET", f"/issues/{number}")
        if (not isinstance(issue, dict) or "pull_request" in issue or issue.get("number") != number
                or not issue.get("updated_at") or issue.get("state") not in ("open", "closed")):
            raise GitHubError()
        try:
            stamp = parse_datetime(issue["updated_at"])
        except (ValueError, TypeError):
            raise GitHubError() from None
        if not stamp or timezone.is_naive(stamp):
            raise GitHubError()
        return issue

    def ensure_labels(self, names):
        known = {item["name"].lower() for item in self.call("GET", "/labels?per_page=100")}
        colors = {"priority:critical": "aa182f", "priority:high": "dc632e", "priority:normal": "e6ba58",
                  "priority:low": "9ed5bd", "player-feedback": "356991"}
        for name in names:
            if name in known:
                continue
            try:
                self.call("POST", "/labels", {"name": name, "color": colors.get(name, "58768b")})
            except GitHubError:
                # The label may already exist on a later page, or have been created concurrently.
                self.call("GET", "/labels/" + quote(name, safe=""))

    def create(self, ticket, title, body):
        names = labels(ticket)
        self.ensure_labels(names)
        issue = self.call("POST", "/issues", {"title": title, "body": body, "labels": names}, publishing=True)
        if not isinstance(issue, dict) or not isinstance(issue.get("number"), int):
            raise GitHubError(uncertain=True)
        return issue

    def sync_priority(self, ticket, issue):
        path = f"/issues/{ticket.github_number}/labels"
        if not isinstance(issue.get("labels"), list):
            raise GitHubError()
        current = {item["name"].lower() for item in issue["labels"]}
        desired = "priority:" + ticket.priority
        if desired not in current:
            self.ensure_labels([desired])
            result = self.call("POST", path, {"labels": [desired]})
            if desired not in {item["name"].lower() for item in result}:
                raise GitHubError()
        for old in (PRIORITY & current) - {desired}:
            self.call("DELETE", path + "/" + quote(old, safe=""), missing_ok=True)


def push_priority(ticket, client=None, issue=None):
    if not ticket.github_number or ticket.github_duplicate:
        return
    try:
        client = client or Issues()
        client.sync_priority(ticket, issue or client.get(ticket.github_number))
        failed = False
    except GitHubError:
        failed = True
    ticket.github_sync_error = failed
    Ticket.objects.filter(pk=ticket.pk, priority=ticket.priority).update(github_sync_error=failed)
