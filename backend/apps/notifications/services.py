import logging
from datetime import timedelta
from functools import partial, wraps

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.mail import EmailMultiAlternatives
from django.core.validators import validate_email
from django.template.loader import render_to_string
from django.utils import timezone
from django.utils.formats import date_format
from django.utils.translation import gettext, override

from .models import EmailNotification, NotificationPreference

logger = logging.getLogger(__name__)
PREFERENCES = {
    "phase_started": "email_phase_started", "deadline_reminder": "email_deadline_reminder",
    "chat_message": "email_chat_message", "draw_created": "email_draw_events",
    "draw_rejected": "email_draw_events", "draw_cancelled": "email_draw_events",
    "game_finished": "email_game_finished",
}


def safe_notification(function):
    @wraps(function)
    def wrapped(*args, **kwargs):
        try:
            return function(*args, **kwargs)
        except Exception as error:
            # No exception messages/tracebacks: SMTP errors can contain secrets.
            logger.error("Notification %s failed (%s)", function.__name__, type(error).__name__)
            return 0
    return wrapped


def local_time(value):
    return date_format(timezone.localtime(value), gettext("d. m. Y H:i T"))


def country_name(player):
    name = player.get_country_display()
    return gettext(name) if name else ""


def country_players(players):
    return ", ".join(f"{country_name(player)} — {player.user.username}" for player in players)


def get_phase_name(phase):
    return gettext("%(season)s %(year)s — %(phase_type)s") % {
        "season": phase.get_season_display(), "year": phase.year, "phase_type": phase.get_phase_type_display(),
    }


@safe_notification
def send_notification_once(user, event_type, event_key, game, compose, *, phase_id=None):
    if not user.is_active or not user.is_email_verified:
        return False
    address = (user.email or "").strip()
    try:
        validate_email(address)
    except ValidationError:
        return False
    preference, _ = NotificationPreference.objects.get_or_create(user=user)
    if not getattr(preference, PREFERENCES[event_type]):
        return False
    notification, _ = EmailNotification.objects.get_or_create(
        recipient=user, event_type=event_type, event_key=event_key, defaults={"phase_id": phase_id})
    # Atomic compare-and-set prevents simultaneous callbacks from duplicating mail.
    if not EmailNotification.objects.filter(pk=notification.pk, status="pending").update(status="sending"):
        return False
    try:
        with override(user.email_language):
            subject, lines = compose()
            base = settings.FRONTEND_BASE_URL.rstrip("/")
            context = {"heading": subject, "game_name": game.name, "lines": lines,
                       "game_url": f"{base}/games/{game.pk}" if base else ""}
            email = EmailMultiAlternatives(
                subject=" ".join(f"[Diplomacy] {subject}".splitlines()),
                body=render_to_string("notifications/email/event.txt", context),
                from_email=settings.DEFAULT_FROM_EMAIL, to=[address],
            )
            email.attach_alternative(render_to_string("notifications/email/event.html", context), "text/html")
        if email.send(fail_silently=False) != 1:
            raise RuntimeError("Email backend did not accept delivery")
        EmailNotification.objects.filter(pk=notification.pk).update(status="sent", sent_at=timezone.now())
        return True
    except Exception as error:
        EmailNotification.objects.filter(pk=notification.pk).update(status="failed", error=type(error).__name__)
        logger.error("Email delivery %s failed (%s)", notification.pk, type(error).__name__)
        # No automatic retry: SMTP may have accepted mail before the error.
        return False


def phase_message(phase, player, *, reminder=False):
    if reminder:
        subject = gettext("Blíží se deadline")
        phase_line = gettext("Fáze: %(phase)s")
    else:
        subject = gettext("Nová fáze — %(season)s %(year)s") % {"season": phase.get_season_display(), "year": phase.year}
        phase_line = gettext("Nová fáze: %(phase)s")
    return subject, [
        gettext("Stát: %(country)s") % {"country": country_name(player)},
        phase_line % {"phase": get_phase_name(phase)},
        gettext("Deadline: %(deadline)s") % {"deadline": local_time(phase.deadline)},
    ]


@safe_notification
def send_phase_started_notifications(phase_id):
    from apps.games.models import GamePhase
    phase = GamePhase.objects.select_related("game").filter(pk=phase_id, status="open", game__status="active").first()
    if not phase:
        return 0
    return sum(
        send_notification_once(
            player.user, "phase_started", f"phase:{phase.pk}:started", phase.game,
            partial(phase_message, phase, player),
            phase_id=phase.pk,
        )
        for player in phase.game.players.filter(surrendered_at__isnull=True).select_related("user")
    )


def deadline_reminder_minutes(game, phase_type):
    from apps.games.services.phase_manager import get_phase_duration_minutes
    return 15 if get_phase_duration_minutes(game, phase_type) <= 60 else 60


@safe_notification
def process_deadline_reminders(now=None):
    from apps.games.models import GamePhase
    now = now or timezone.now()
    phases = GamePhase.objects.filter(game__status="active", status="open", paused_at__isnull=True, deadline__gt=now,
                                     deadline__lte=now + timedelta(minutes=60)).select_related("game")
    sent = 0
    for phase in phases:
        if phase.deadline > now + timedelta(minutes=deadline_reminder_minutes(phase.game, phase.phase_type)):
            continue
        for player in phase.game.players.filter(surrendered_at__isnull=True).select_related("user"):
            # Recheck after prior deliveries in case the phase ended meanwhile.
            if not GamePhase.objects.filter(pk=phase.pk, status="open", paused_at__isnull=True, game__status="active", deadline__gt=max(now, timezone.now())).exists():
                break
            sent += bool(send_notification_once(
                player.user, "deadline_reminder", f"phase:{phase.pk}:deadline", phase.game,
                partial(phase_message, phase, player, reminder=True),
                phase_id=phase.pk,
            ))
    return sent


def chat_message(message, participants):
    title = message.conversation.title or ", ".join(country_name(player) or player.user.username for player in participants)
    sender = gettext(message.sender_country_name) if message.sender_country_name else ""
    return gettext("Nová zpráva — %(country)s") % {"country": sender}, [
        gettext("Konverzace: %(title)s") % {"title": title},
        gettext("Od: %(country)s — %(username)s") % {"country": sender, "username": message.sender_username},
        gettext("Čas: %(created_at)s") % {"created_at": local_time(message.created_at)},
        message.text,
    ]


@safe_notification
def send_chat_message_notifications(message_id):
    from apps.chats.models import ChatMessage
    message = ChatMessage.objects.select_related("conversation__game").filter(pk=message_id).first()
    if not message:
        return 0
    conversation = message.conversation
    participants = () if conversation.title else tuple(conversation.participants.select_related("user"))
    compose = partial(chat_message, message, participants)
    memberships = conversation.memberships.filter(player__surrendered_at__isnull=True).exclude(
        player_id=message.sender_id,
    ).select_related("player__user")
    return sum(
        send_notification_once(
            membership.player.user, "chat_message", f"chat-message:{message.pk}", conversation.game,
            compose,
        )
        for membership in memberships
    )


def draw_message(proposer, participants, event_type):
    subjects = {
        "draw_created": gettext("Nový návrh sdíleného vítězství"),
        "draw_rejected": gettext("Návrh dohody byl zamítnut"),
        "draw_cancelled": gettext("Návrh dohody byl zrušen"),
    }
    return subjects[event_type], [
        gettext("Navrhl: %(country)s — %(username)s") % {
            "country": country_name(proposer), "username": proposer.user.username,
        },
        gettext("Navržení vítězové: %(winners)s") % {"winners": country_players(participants)},
        gettext("Je nutný jednomyslný souhlas všech hlasujících přeživších hráčů.")
        if event_type == "draw_created" else gettext("Hra pokračuje."),
    ]


@safe_notification
def send_draw_notifications(proposal_id, event_type):
    from apps.games.models import DrawProposal
    proposal = DrawProposal.objects.select_related("game", "proposer__user").filter(pk=proposal_id).first()
    expected = {"draw_created": "open", "draw_rejected": "rejected", "draw_cancelled": "cancelled"}
    if not proposal or proposal.status != expected[event_type]:
        return 0
    voters = proposal.voters.select_related("user")
    if event_type == "draw_created":
        voters = voters.exclude(pk=proposal.proposer_id)
    participants = tuple(proposal.participants.select_related("user"))
    compose = partial(draw_message, proposal.proposer, participants, event_type)
    return sum(send_notification_once(p.user, event_type, f"draw:{proposal.pk}:{event_type}", proposal.game,
                                      compose) for p in voters)


def result_message(game, draw_participants, winner_centers):
    if game.termination_reason == "surrender":
        subject, lines = gettext("Hra skončila bez vítěze"), [gettext("Poslední zbývající hráč se vzdal.")]
    elif game.result_type == "draw":
        subject = gettext("Hra skončila dohodou")
        lines = [gettext("Sdílené vítězství: %(winners)s") % {"winners": country_players(draw_participants)}]
    elif game.winner:
        country = country_name(game.winner)
        subject = gettext("Hra skončila — vítěz %(country)s") % {"country": country}
        lines = [
            gettext("Vítěz: %(country)s — %(username)s") % {"country": country, "username": game.winner.user.username},
            gettext("Supply centra: %(centers)s") % {"centers": winner_centers},
        ]
    else:
        subject, lines = gettext("Hra skončila"), []
    if game.finished_at:
        lines.append(gettext("Ukončeno: %(finished_at)s") % {"finished_at": local_time(game.finished_at)})
    return subject, lines


@safe_notification
def send_game_finished_notifications(game_id):
    from apps.games.models import Game
    from apps.games.services.supply_centers import get_supply_center_count
    game = Game.objects.select_related("winner__user").filter(pk=game_id, status="finished").first()
    if not game:
        return 0
    draw_participants = tuple(game.draw_participants.select_related("user")) if game.result_type == "draw" else ()
    winner_centers = get_supply_center_count(game.winner) if game.winner else None
    compose = partial(result_message, game, draw_participants, winner_centers)
    return sum(send_notification_once(p.user, "game_finished", f"game:{game.pk}:finished", game, compose)
               for p in game.players.select_related("user"))
