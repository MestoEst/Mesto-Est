"""Django integration coverage for the mobile owner workflow."""

from datetime import timedelta
from unittest.mock import patch

from cryptography.fernet import Fernet
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase
from django.urls import reverse
from django.utils import timezone

from .models import ParkingSpot, ParkingZone, RentalListing, UserProfile
from .spot_identity import DATASET


class OwnerFlowTests(TestCase):
    def test_registration_review_and_publication(self):
        credentials = {"email": "owner@example.test", "password": "synthetic-password"}
        registration = {"surname": "Тестова", "name": "Анна", "phone": "+375290000000", **credentials}
        self.assertEqual(self.client.post("/api/auth/register/", {**registration, "email": "bad"},
                                         content_type="application/json").status_code, 400)
        self.assertEqual(self.client.get("/api/me/").status_code, 401)
        self.assertEqual(self.client.get("/api/me/passport/").status_code, 401)
        registered = self.client.post("/api/auth/register/", registration, content_type="application/json")
        self.assertEqual(registered.status_code, 201)
        owner_id = registered.json()["id"]
        self.assertEqual(self.client.get("/api/me/").json()["id"], owner_id)
        self.assertEqual(Client().post("/api/auth/register/", registration,
                                       content_type="application/json").status_code, 409)

        self.assertEqual(self.client.put("/api/me/passport/", {"pid": "invalid"},
                                        content_type="application/json").status_code, 400)
        synthetic_pid = "1234567A001PB1"
        with patch.dict("os.environ", {"MESTO_IDENTITY_KEYS": ""}):
            self.assertEqual(self.client.put("/api/me/passport/", {"pid": synthetic_pid},
                                            content_type="application/json").status_code, 503)
        with patch.dict("os.environ", {"MESTO_IDENTITY_KEYS": Fernet.generate_key().decode()}):
            self.assertEqual(self.client.put("/api/me/passport/", {"pid": synthetic_pid},
                                            content_type="application/json").status_code, 200)
        for endpoint in ("/api/me/", "/api/me/passport/"):
            profile = self.client.get(endpoint)
            self.assertNotContains(profile, synthetic_pid)
            self.assertEqual(profile.json()["pid_masked"], "•" * 14)
            self.assertFalse(profile.json()["identity_verified"])

        zone = ParkingZone.objects.create(code="owner-flow", street_id="s1", name="Тестовая зона",
                                          display_number=1, display_order=1)
        spot = ParkingSpot.objects.create(code="owner-flow-1", dataset=DATASET, zone=zone,
                                          display_number=1, geometry={})
        self.assertEqual(self.client.put("/api/me/owner/", {
            "is_owner": True, "parking": "s1", "place": "1", "spot_id": spot.code,
            "status": "verified",
        }, content_type="application/json").json()["status"], "draft")
        self.assertEqual(self.client.post("/api/me/owner/submit/").status_code, 400)
        with patch.dict("os.environ", {"MESTO_DOCUMENT_KEYS": Fernet.generate_key().decode()}):
            for kind in ("title", "tp"):
                uploaded = self.client.post("/api/me/owner/documents/", {
                    "kind": kind, "file": SimpleUploadedFile("test.pdf", b"%PDF-1.0\nsynthetic document"),
                })
                self.assertEqual(uploaded.status_code, 201)
        self.assertEqual(self.client.post("/api/me/owner/submit/").json()["status"], "pending")
        tomorrow = (timezone.localdate() + timedelta(days=1)).isoformat()
        offer = {"spot_id": spot.code, "hour_price": "3.50", "date_from": tomorrow, "date_to": tomorrow,
                 "all_day": False, "time_from": "09:00", "time_to": "18:00"}
        self.assertEqual(self.client.post("/api/listings/", offer, content_type="application/json").status_code, 403)

        reviewer = get_user_model().objects.create_superuser(username="reviewer", password="synthetic-reviewer")
        admin = Client()
        admin.force_login(reviewer)
        profile = UserProfile.objects.get(user_id=owner_id)
        change_url = reverse("admin:main_userprofile_change", args=[profile.pk])
        reviewed = admin.post(change_url, {"is_owner": "on", "owner_status": "verified",
                                           "parking": "s1", "place": "1", "_save": "Сохранить"})
        self.assertEqual(reviewed.status_code, 302)
        self.assertEqual(self.client.get("/api/me/owner/").json()["status"], "verified")

        for changes in ({"hour_price": "3.501"}, {"date_to": "2000-01-01"}, {"time_to": "09:00"}):
            self.assertEqual(self.client.post("/api/listings/", {**offer, **changes},
                                              content_type="application/json").status_code, 400)
        response = self.client.post("/api/listings/", offer, content_type="application/json")
        self.assertEqual(response.status_code, 201, response.content)
        listing_id = response.json()["id"]
        self.assertEqual(self.client.post("/api/listings/", offer, content_type="application/json").status_code, 409)
        self.assertEqual(RentalListing.objects.count(), 1)
        self.assertEqual(self.client.post("/api/auth/logout/").status_code, 204)
        self.assertEqual(self.client.post("/api/auth/login/", {**credentials, "password": "wrong"},
                                          content_type="application/json").status_code, 401)
        self.assertEqual(self.client.post("/api/auth/login/", credentials,
                                          content_type="application/json").status_code, 200)
        self.assertEqual([(row["id"], row["mine"]) for row in self.client.get("/api/listings/").json()],
                         [(listing_id, True)])
        self.assertEqual([(row["id"], row["mine"]) for row in Client().get("/api/listings/").json()],
                         [(listing_id, False)])
