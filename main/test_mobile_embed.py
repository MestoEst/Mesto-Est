"""Server integration checks for the transitional mobile WebView."""
from django.contrib.auth import get_user_model
from django.test import Client, TestCase

from .models import UserProfile


class MobileEmbedTests(TestCase):
    def test_mobile_shell_is_explicit_and_does_not_remove_nav_element(self):
        for path in ("/map", "/rent", "/offer", "/account", "/login", "/register", "/docs/privacy"):
            with self.subTest(path=path):
                normal = self.client.get(path)
                self.assertNotContains(normal, 'data-mobile-shell="1"')
                self.assertNotContains(normal, 'css/core/mobile-shell.css')
                embedded = self.client.get(path + "?mobile=1")
                self.assertContains(embedded, 'data-mobile-shell="1"')
                self.assertContains(embedded, 'css/core/mobile-shell.css')
                self.assertContains(embedded, 'id="nav"')
        for query in ("mobile=0", "mobile=1&mobile=1", "mobile=1&mobile=0"):
            self.assertNotContains(self.client.get("/map?" + query), 'data-mobile-shell="1"')

    def test_mobile_cookie_session_requires_csrf_and_logout_invalidates_session(self):
        user = get_user_model().objects.create_user(
            username="mobile-test", email="mobile@example.test", password="synthetic-test-password"
        )
        UserProfile.objects.get_or_create(user=user)
        client = Client(enforce_csrf_checks=True)
        self.assertEqual(client.get("/account?mobile=1", secure=True).status_code, 200)
        origin = {"HTTP_ORIGIN": "https://testserver", "secure": True}
        credentials = {"email": user.email, "password": "synthetic-test-password"}
        self.assertEqual(client.post("/api/auth/login/", credentials,
                         content_type="application/json", **origin).status_code, 403)
        token = client.cookies["csrftoken"].value
        self.assertEqual(client.post("/api/auth/login/", credentials, content_type="application/json",
                         HTTP_X_CSRFTOKEN=token, **origin).status_code, 200)
        self.assertEqual(client.get("/map?mobile=1", secure=True).status_code, 200)
        self.assertEqual(client.get("/api/me/", secure=True).json()["id"], user.pk)
        self.assertEqual(client.post("/api/auth/logout/", {}, content_type="application/json",
                         **origin).status_code, 403)
        self.assertEqual(client.get("/api/me/", secure=True).status_code, 200)
        token = client.cookies["csrftoken"].value  # rotated by Django at login
        self.assertEqual(client.post("/api/auth/logout/", {}, content_type="application/json",
                         HTTP_X_CSRFTOKEN=token, **origin).status_code, 204)
        self.assertEqual(client.get("/api/me/", secure=True).status_code, 401)
