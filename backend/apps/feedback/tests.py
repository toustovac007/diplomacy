from io import BytesIO

from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from PIL import Image
from rest_framework.test import APITestCase

from apps.games.models import Game, GamePlayer, GamePhase
from apps.users.models import User
from .models import Ticket, Screenshot


ROOT = "/api/feedback/"
ADMIN = ROOT + "admin/"
PAYLOAD = {"title": "Rozkazy", "description": "Nejde vybrat cíl.", "kind": "bug", "category": "orders"}


def picture():
    source = BytesIO()
    image = Image.new("RGB", (20, 10))
    metadata = Image.Exif()
    metadata[270] = "private"
    image.save(source, "PNG", exif=metadata)
    return SimpleUploadedFile("test.png", source.getvalue(), "image/png")


class FeedbackTests(APITestCase):
    def setUp(self):
        self.player = User.objects.create_user(username="player", email="p@example.test")
        self.staff = User.objects.create_user(username="tester", is_staff=True, email="a@example.test")
        self.other = User.objects.create_user(username="other", email="o@example.test")
        self.client.force_authenticate(self.player)

    def test_owner_boundaries_and_images(self):
        response = self.client.post(ROOT, {**PAYLOAD, "author": self.other.pk, "state": "resolved",
                                           "notes": "private", "images": [picture()]})
        self.assertEqual(response.status_code, 201, response.data)
        ticket = Ticket.objects.get()
        self.assertEqual((ticket.author, ticket.state, ticket.notes), (self.player, "new", ""))
        path = f"{ticket.pk}/"
        image = path + f"images/{Screenshot.objects.get().pk}/"
        for prefix, user in [(ROOT, self.player), (ADMIN, self.staff)]:
            self.client.force_authenticate(user)
            result = self.client.get(prefix + image)
            self.assertEqual(result["Content-Type"], "image/jpeg")
            self.assertNotIn(b"private", result.content)
            self.assertIn("no-store", result["Cache-Control"])
        self.client.force_authenticate(self.other)
        self.assertFalse(self.client.get("/api/users/me/").data["is_staff"])
        self.assertEqual(self.client.get(ROOT).data["items"], [])
        self.assertEqual(self.client.get(ROOT + path).status_code, 404)
        self.assertEqual(self.client.get(ROOT + image).status_code, 404)
        self.assertEqual(self.client.post(ROOT + path, {"message": "no"}).status_code, 404)
        for url in (ADMIN, ADMIN + path, ADMIN + image):
            self.assertEqual(self.client.get(url).status_code, 403)
        self.assertEqual(self.client.post(ADMIN + "export/", {"ids": [ticket.pk]}).status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(ROOT).status_code, 401)

    def test_staff_read_and_selected_deletion(self):
        first = Ticket.objects.create(author=self.player, **PAYLOAD, github_number=17)
        first.entries.create(staff=False, writer=self.player, message="Details")
        first.screenshots.create(content=b"test")
        second = Ticket.objects.create(author=self.other, **PAYLOAD, github_pending_since=timezone.now())
        keep = Ticket.objects.create(author=self.other, **PAYLOAD)
        path = ADMIN + f"{first.pk}/"
        selected = {"ids": [first.pk, second.pk]}
        self.assertEqual(self.client.post(ADMIN + "delete/", selected, format="json").status_code, 403)
        self.client.force_authenticate(self.staff)
        version = self.client.get(path).json()["updated"]
        self.client.post(path + "read/", {"updated": version}, format="json")
        self.assertFalse(self.client.get(path).json()["unread"])
        self.assertEqual(self.client.get(ROOT + "counts/").json()["admin"], 2)
        self.assertEqual(self.client.post(ADMIN + "delete/", selected, format="json").status_code, 409)
        self.assertEqual(Ticket.objects.count(), 3)
        Ticket.objects.filter(pk=second.pk).update(github_pending_since=None)
        self.assertEqual(self.client.post(ADMIN + "delete/", selected, format="json").status_code, 204)
        self.assertEqual(Ticket.objects.get().pk, keep.pk)
        self.assertFalse(Screenshot.objects.exists())
        self.assertFalse(first.entries.exists())

    def test_review_reply_read_and_export(self):
        pk = self.client.post(ROOT, PAYLOAD).data["id"]
        path = f"{pk}/"
        self.client.force_authenticate(self.staff)
        self.assertTrue(self.client.get("/api/users/me/").data["is_staff"])
        self.assertEqual(self.client.get(ROOT + "counts/").data["admin"], 1)
        item = self.client.get(ADMIN + path).json()
        changes = dict(updated=item["updated"], state="question", priority="high", notes="private",
                       message="Kdy?", version="")
        self.assertEqual(self.client.post(ADMIN + path, changes).status_code, 200)
        self.assertEqual(self.client.post(ADMIN + path, changes).status_code, 409)
        self.assertEqual(self.client.get(ADMIN + "?state=question&q=player").data["items"][0]["id"], pk)
        self.assertEqual(self.client.get(ADMIN + "?priority=low").data["items"], [])
        self.assertEqual(self.client.post(ADMIN + "export/", {"ids": [pk]}, format="json").data[0]["notes"], "private")
        self.client.force_authenticate(self.player)
        current = self.client.get(ROOT + path).json()
        self.assertNotIn("notes", current)
        self.assertNotIn("priority", current)
        self.assertEqual(current["entries"][0]["message"], "Kdy?")
        self.assertEqual(current["entries"][0]["state"], "question")
        self.client.post(ROOT + path + "read/", {"updated": item["updated"]})
        self.assertEqual(self.client.get(ROOT + "counts/").data["mine"], 1)
        self.client.post(ROOT + path + "read/", {"updated": current["updated"]})
        self.assertEqual(self.client.get(ROOT + "counts/").data["mine"], 0)
        self.client.post(ROOT + path, {"message": "Dnes", "state": "resolved", "staff": True})
        ticket = Ticket.objects.get()
        self.assertEqual(ticket.state, "question")
        self.assertTrue(ticket.staff_unread)
        self.assertFalse(ticket.entries.last().staff)

    def test_validation_and_diagnostics(self):
        game = Game.objects.create(name="Game", creator=self.other)
        for fields in ({"game_id": game.pk}, {"title": " "}, {"kind": "bad"},
                       {"images": [SimpleUploadedFile("a.jpg", b"no")]},
                       {"images": [picture() for _ in range(4)]}):
            self.assertEqual(self.client.post(ROOT, {**PAYLOAD, **fields}).status_code, 400)
        self.assertFalse(Ticket.objects.exists())
        GamePlayer.objects.create(game=game, user=self.player)
        GamePhase.objects.create(game=game, year=1902, sequence=1, phase_type="movement",
                                 season="spring", deadline=timezone.now())
        self.client.post(ROOT, {**PAYLOAD, "game_id": game.pk, "browser": "Chrome", "secret": "abc"})
        info = Ticket.objects.get().diagnostics
        self.assertEqual((info["year"], info["browser"]), (1902, "Chrome"))
        self.assertNotIn("secret", info)

    def test_guest_cannot_attach_surrendered_game(self):
        guest = User.objects.create(username="guest", guest_code="123456789")
        game = Game.objects.create(name="Game", creator=self.other, status="active")
        GamePlayer.objects.create(game=game, user=guest, surrendered_at=timezone.now())
        self.client.force_authenticate(guest)
        self.assertEqual(self.client.post(ROOT, {**PAYLOAD, "game_id": game.pk}).status_code, 400)
        self.assertFalse(Ticket.objects.exists())

    def test_limits(self):
        guest = User.objects.create(username="guest", guest_code="123456789")
        for user, limit in [(guest, 3), (self.player, 10)]:
            self.client.force_authenticate(user)
            for _ in range(limit):
                self.assertEqual(self.client.post(ROOT, {**PAYLOAD, "kind": "idea"}).status_code, 201)
            self.assertEqual(self.client.post(ROOT, PAYLOAD).status_code, 429)

    def test_staff_overview_and_directories(self):
        game = Game.objects.create(name="Europe", creator=self.player, is_public=False)
        GamePlayer.objects.create(game=game, user=self.player)
        for section in ("overview", "players", "games"):
            self.assertEqual(self.client.get(ADMIN + section + "/").status_code, 403)
        self.client.force_authenticate(self.staff)
        self.assertEqual(self.client.get(ADMIN + "overview/").data["waiting"], 1)
        result = self.client.get(ADMIN + "games/", {"player": self.player.pk, "filter": "waiting"})
        self.assertEqual(result.data["items"][0]["players"][0]["name"], "player")
        self.assertNotIn("invite_code", result.data["items"][0])
        result = self.client.get(ADMIN + "players/", {"q": "#" + str(self.player.pk)})
        self.assertEqual(result.data["total"], 1)
        self.assertNotIn("guest_code", result.data["items"][0])
        self.assertNotIn("email", result.data["items"][0])
        self.assertEqual(self.client.get(ADMIN + "players/", {"page": "-2"}).status_code, 400)
        self.assertEqual(self.client.post(ADMIN + "players/", {}).status_code, 405)

    def test_overdue_filter_and_guest_access(self):
        for status, phase_status in [("active", "open"), ("finished", "open"), ("active", "resolved")]:
            game = Game.objects.create(name=status + phase_status, creator=self.player, status=status)
            GamePhase.objects.create(game=game, year=1901, sequence=1, phase_type="movement",
                                     season="spring", status=phase_status, deadline=timezone.now())
        self.client.force_authenticate(self.staff)
        self.assertEqual(self.client.get(ADMIN + "overview/").data["overdue"], 1)
        result = self.client.get(ADMIN + "games/", {"filter": "overdue"})
        self.assertEqual([row["name"] for row in result.data["items"]], ["activeopen"])
        GamePhase.objects.filter(game__name="activeopen").update(paused_at=timezone.now())
        overview = self.client.get(ADMIN + "overview/").data
        self.assertEqual((overview["pausedGames"], overview["overdue"]), (1, 0))
        paused = self.client.get(ADMIN + "games/", {"filter": "pausedGames"})
        self.assertEqual([row["name"] for row in paused.data["items"]], ["activeopen"])
        guest = User.objects.create(username="guest", guest_code="123456789", is_staff=True)
        self.client.force_authenticate(guest)
        self.assertEqual(self.client.get(ADMIN + "overview/").status_code, 403)
