from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, Throttled, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import BaseThrottle
from rest_framework.views import APIView

from apps.users.email_verification import allow_request
from apps.users.models import User
from . import github
from .models import Entry, Screenshot, Ticket
from .serializers import NewTicket, Reply, Review, Selection, clean_image


def is_admin(user):
    return user.is_staff and not user.is_guest


def summary(ticket, staff):
    data = {field: getattr(ticket, field) for field in
            ("id", "kind", "category", "title", "state", "created", "updated", "version")}
    data["unread"] = ticket.staff_unread if staff else ticket.author_unread
    if staff:
        data.update(author=ticket.author.username, author_id=ticket.author_id, priority=ticket.priority)
    return data


def detail(ticket, staff):
    data = summary(ticket, staff)
    data.update(description=ticket.description, steps=ticket.steps, expected=ticket.expected,
                diagnostics=ticket.diagnostics,
                screenshots=list(ticket.screenshots.values_list("pk", flat=True)),
                entries=list(ticket.entries.values("id", "staff", "message", "state", "created")))
    if staff:
        data["notes"] = ticket.notes
        data["github"] = github.metadata(ticket)
    return data


class PrivateView(APIView):
    staff = False

    def check_permissions(self, request):
        super().check_permissions(request)
        if self.staff and not is_admin(request.user):
            raise PermissionDenied()

    def tickets(self):
        if self.staff:
            return Ticket.objects.all()
        return Ticket.objects.filter(author=self.request.user)

    def finalize_response(self, *args, **kwargs):
        response = super().finalize_response(*args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        return response


class Counts(PrivateView):
    def get(self, request):
        data = {"mine": self.tickets().filter(author_unread=True).count()}
        if is_admin(request.user):
            data["admin"] = Ticket.objects.filter(staff_unread=True).count()
        return Response(data)


class Inbox(PrivateView):
    def get(self, request):
        query = self.tickets().select_related("author")
        params = request.query_params
        filters = ["state", "category", "kind"] + (["priority"] if self.staff else [])
        for field in filters:
            if params.get(field):
                query = query.filter(**{field: params[field]})
        if params.get("unread") == "1":
            query = query.filter(**{"staff_unread" if self.staff else "author_unread": True})
        term = params.get("q", "").strip()[:120]
        if term:
            matches = Q(title__icontains=term) | Q(description__icontains=term)
            if self.staff:
                matches |= Q(author__username__icontains=term)
            number = term.lstrip("#")
            if number.isdecimal() and len(number) <= 18:
                matches |= Q(pk=int(number))
            query = query.filter(matches)
        try:
            offset = min(max(int(params.get("offset", 0)), 0), 1_000_000)
        except ValueError:
            raise ValidationError("offset") from None
        rows = list(query[offset:offset + 26])
        return Response({"items": [summary(ticket, self.staff) for ticket in rows[:25]], "more": len(rows) > 25})

    def post(self, request):
        if self.staff:
            raise PermissionDenied()
        if not allow_request(request.user.pk, "feedback_attempt", 30):
            raise Throttled()
        data = NewTicket(data=request.data, context={"request": request})
        data.is_valid(raise_exception=True)
        uploads = request.FILES.getlist("images")
        if len(uploads) > 3:
            raise ValidationError({"images": "count"})
        try:
            images = [clean_image(upload) for upload in uploads]
        except ValidationError as exc:
            raise ValidationError({"images": exc.detail}) from None
        with transaction.atomic():
            user = User.objects.select_for_update().get(pk=request.user.pk)
            recent = Ticket.objects.filter(author=user, created__gte=timezone.now() - timedelta(days=1))
            if recent.count() >= (3 if user.is_guest else 10):
                raise Throttled()
            if user.is_guest and not allow_request(BaseThrottle().get_ident(request), "feedback_guest_ip", 15):
                raise Throttled()
            ticket = Ticket.objects.create(author=user, **data.validated_data)
            Screenshot.objects.bulk_create([Screenshot(ticket=ticket, content=image) for image in images])
        return Response(summary(ticket, False), status=201)


class Thread(PrivateView):
    def get(self, request, pk):
        return Response(detail(get_object_or_404(self.tickets(), pk=pk), self.staff))

    def post(self, request, pk):
        with transaction.atomic():
            ticket = get_object_or_404(self.tickets().select_for_update(), pk=pk)
            old_priority = ticket.priority
            conflict = self.update_ticket(request, ticket)
            if conflict is not None:
                return conflict
        if self.staff and old_priority != ticket.priority:
            github.push_priority(ticket)
        return Response(detail(ticket, self.staff))

    def update_ticket(self, request, ticket):
        data = (Review if self.staff else Reply)(data=request.data)
        data.is_valid(raise_exception=True)
        fields = data.validated_data
        message = fields.get("message", "")
        state = ""
        if self.staff:
            if fields["updated"] != ticket.updated:
                return Response({"detail": "conflict"}, status=409)
            if fields["state"] != ticket.state:
                state = fields["state"]
            if state or message or fields["version"] != ticket.version:
                ticket.author_unread = True
            for key in ("state", "priority", "version", "notes"):
                setattr(ticket, key, fields[key])
            ticket.staff_unread = False
        else:
            if not allow_request(request.user.pk, "feedback_reply", 30):
                raise Throttled()
            ticket.staff_unread = True
        if message or state:
            Entry.objects.create(ticket=ticket, writer=request.user, staff=self.staff, message=message, state=state)
        ticket.save()


class MarkRead(PrivateView):
    def post(self, request, pk):
        # Only acknowledge the version displayed to this reader.
        ticket = get_object_or_404(self.tickets(), pk=pk)
        if request.data.get("updated") == ticket.updated.isoformat().replace("+00:00", "Z"):
            self.tickets().filter(pk=pk, updated=ticket.updated).update(
                **{"staff_unread" if self.staff else "author_unread": False})
        return Response(status=204)


class ImageView(PrivateView):
    def get(self, request, pk, image_id):
        image = get_object_or_404(Screenshot, ticket__in=self.tickets(), ticket_id=pk, pk=image_id)
        return HttpResponse(bytes(image.content), content_type="image/jpeg")


class DeleteTickets(PrivateView):
    staff = True

    @transaction.atomic
    def post(self, request):
        selection = Selection(data=request.data)
        selection.is_valid(raise_exception=True)
        ids = set(selection.validated_data["ids"])
        tickets = self.tickets().filter(pk__in=ids)
        pending = list(tickets.select_for_update().order_by("pk").values_list("github_pending_since", flat=True))
        if len(pending) != len(ids) or any(stamp and stamp > timezone.now() - timedelta(minutes=2) for stamp in pending):
            return Response(status=409)
        # Delete only the local discussion and its private attachments.
        tickets.delete()
        return Response(status=204)


class Export(PrivateView):
    staff = True

    def post(self, request):
        selection = Selection(data=request.data)
        selection.is_valid(raise_exception=True)
        tickets = self.tickets().filter(pk__in=selection.validated_data["ids"]).select_related("author")
        return Response([detail(ticket, True) for ticket in tickets])
