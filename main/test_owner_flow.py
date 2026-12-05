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
        for invalid in (
            {**registration, "email": "bad"},
            {**registration, "phone": ""},
            {**registration, "password": "short"},
            {**registration, "phone": 123},
            "{",
        ):
            self.assertEqual(self.client.post("/api/auth/register/", invalid,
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
        for invalid_file in (
            SimpleUploadedFile("test.txt", b"synthetic document"),
            SimpleUploadedFile("test.pdf", b"synthetic document"),
        ):
            invalid_upload = self.client.post("/api/me/owner/documents/", {"kind": "title", "file": invalid_file})
            self.assertEqual(invalid_upload.status_code, 400)
        document_keys = {"MESTO_DOCUMENT_KEYS": Fernet.generate_key().decode()}
        with patch.dict("os.environ", document_keys):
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
        admin_form = {"is_owner": "on", "parking": "s1", "place": "1", "_save": "Сохранить"}
        reason = "На тестовом документе не указан номер места"
        rejected = admin.post(change_url, {**admin_form, "owner_status": "rejected", "reject_reason": reason})
        self.assertEqual(rejected.status_code, 302)
        rejected_profile = self.client.get("/api/me/owner/").json()
        self.assertEqual(rejected_profile["status"], "rejected")
        self.assertEqual(rejected_profile["reject_reason"], reason)
        self.assertEqual(self.client.post("/api/listings/", offer, content_type="application/json").status_code, 403)
        with patch.dict("os.environ", document_keys):
            replacement = self.client.post("/api/me/owner/documents/", {
                "kind": "title", "file": SimpleUploadedFile("corrected.pdf", b"%PDF-1.0\nsynthetic correction"),
            })
        self.assertEqual(replacement.status_code, 201)
        resubmitted = self.client.post("/api/me/owner/submit/").json()
        self.assertEqual(resubmitted["status"], "pending")
        self.assertEqual(resubmitted["reject_reason"], "")
        reviewed = admin.post(change_url, {**admin_form, "owner_status": "verified"})
        self.assertEqual(reviewed.status_code, 302)
        self.assertEqual(self.client.get("/api/me/owner/").json()["status"], "verified")

        for changes in (
            {"hour_price": "3.501"}, {"hour_price": "0"}, {"hour_price": "-1"},
            {"hour_price": "26"}, {"hour_price": "abc"}, {"hour_price": None},
            {"date_from": "2000-01-01"}, {"date_to": "2000-01-01"},
            {"time_to": "08:00"}, {"time_to": "09:00"}, {"time_to": None},
            {"hour_price": None, "day_price": "12.00"},
        ):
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
        driver = Client()
        driver_registration = driver.post("/api/auth/register/", {**registration, "email": "driver@example.test"},
                                          content_type="application/json")
        self.assertEqual(driver_registration.status_code, 201)
        for _ in range(2):
            self.assertEqual([(row["id"], row["mine"]) for row in driver.get("/api/listings/").json()],
                             [(listing_id, False)])
