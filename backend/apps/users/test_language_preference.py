from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from .email_verification import REQUEST_MESSAGE
from .models import User


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class LanguagePreferenceTests(APITestCase):
    profile_url = "/api/users/me/"

    def setUp(self):
        cache.clear()
        self.addCleanup(cache.clear)

    def test_preference_is_optional_private_and_shared_across_sessions(self):
        user = User.objects.create_user(username="one", email="one@example.test")
        other = User.objects.create_user(username="two", email="two@example.test")
        self.assertEqual(self.client.patch(self.profile_url, {"preferred_language": "en"}).status_code, 401)

        self.client.force_authenticate(user)
        original = self.client.get(self.profile_url)
        self.assertIsNone(original.data["preferred_language"])
        self.assertEqual(original["Cache-Control"], "no-store")
        saved = self.client.patch(self.profile_url, {"preferred_language": "en"}, HTTP_ACCEPT_LANGUAGE="en")
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.data["preferred_language"], "en")
        self.assertEqual(saved["Content-Language"], "en")
        self.assertIn("Accept-Language", saved["Vary"])

        second_client = APIClient()
        second_client.force_authenticate(User.objects.get(pk=user.pk))
        self.assertEqual(second_client.get(self.profile_url).data["preferred_language"], "en")
        other.refresh_from_db()
        self.assertIsNone(other.preferred_language)

    def test_profile_only_accepts_supported_language_and_no_other_fields(self):
        user = User.objects.create_user(username="one", email="one@example.test", preferred_language="cs")
        self.client.force_authenticate(user)
        for value in ("fr", "en-US", "", None):
            with self.subTest(value=value):
                result = self.client.patch(self.profile_url, {"preferred_language": value}, format="json")
                self.assertEqual(result.status_code, 400)
                self.assertIn("preferred_language", result.data)
        result = self.client.patch(self.profile_url, {"preferred_language": "en", "account_type": "premium"},
                                   HTTP_ACCEPT_LANGUAGE="en")
        self.assertEqual(result.status_code, 400)
        self.assertEqual(str(result.data["non_field_errors"][0]), "You can only change your account language.")
        user.refresh_from_db()
        self.assertEqual((user.preferred_language, user.account_type), ("cs", "basic"))

    def test_localizes_api_response_by_request_with_czech_fallback(self):
        url = "/api/users/email/verification/request/"
        payload = {"email": "nobody@example.test"}
        english = self.client.post(url, payload, HTTP_ACCEPT_LANGUAGE="de;q=0.9,en-US;q=0.8,cs;q=0.7")
        czech = self.client.post(url, payload, HTTP_ACCEPT_LANGUAGE="fr")
        self.assertEqual(english.status_code, 202)
        self.assertEqual(english["Content-Language"], "en")
        self.assertIn("Accept-Language", english["Vary"])
        self.assertEqual(set(english.data), {"detail"})
        self.assertIn("awaiting verification", english.data["detail"])
        self.assertEqual(czech.status_code, 202)
        self.assertEqual(czech["Content-Language"], "cs")
        self.assertEqual(czech.data["detail"], str(REQUEST_MESSAGE))

    def test_registration_saves_selected_language_and_sends_english_verification(self):
        response = self.client.post("/api/users/register/", {
            "username": "bilingual", "email": "bilingual@example.test", "password": "Bamboo!river83-moon",
            "preferred_language": "en",
        }, HTTP_ACCEPT_LANGUAGE="en")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(User.objects.get(username="bilingual").preferred_language, "en")
        self.assertIn("awaiting verification", response.data["detail"])
        message = mail.outbox[0]
        self.assertIn("Verify your email address", message.subject)
        self.assertIn("The link is valid for 24 hours", message.body)
        self.assertIn('<html lang="en">', message.alternatives[0].content)
