from datetime import timedelta
from decimal import Decimal
import json
import os
from unittest.mock import patch

from cryptography.fernet import Fernet

from django.contrib.auth import get_user_model
from django.core import mail
from django.test import TestCase
from django.utils import timezone

from .models import ContractCopy, ParkingSpot, ParkingZone, RentalBooking, UserProfile
from .spot_identity import DATASET


class RentalFlowTests(TestCase):
    def setUp(self):
        key = patch.dict(os.environ, {"MESTO_IDENTITY_KEYS": Fernet.generate_key().decode()})
        key.start()
        self.addCleanup(key.stop)
        users = get_user_model()
        self.owner = users.objects.create_user(username="owner", first_name="Алексей", last_name="Тестов")
        self.driver = users.objects.create_user(username="driver", email="driver@example.test", first_name="Анна", last_name="Пример")
        self.other = users.objects.create_user(username="other", first_name="Игорь", last_name="Тестов")
        zone = ParkingZone.objects.create(
            code="z1", name="Зона 1", display_number=1, display_order=1, street_id="s1",
        )
        self.spot = ParkingSpot.objects.create(
            dataset=DATASET, code="spot-1", zone=zone, display_number=1, geometry={},
        )
        self.profile = UserProfile.objects.create(
            user=self.owner, is_owner=True, owner_status="verified", parking="s1", place="1",
            owner_spot=self.spot,
        )
        self.owner_pid = "1234567A001PB1"
        self.driver_pid = "2345678B002PB2"
        for user, pid in [(self.owner, self.owner_pid), (self.driver, self.driver_pid), (self.other, "3456789C003PB3")]:
            self.client.force_login(user)
            self.assertEqual(self.save_identity(pid).status_code, 200)
        self.client.logout()
        self.day = timezone.localdate() + timedelta(days=1)
        self.offer = {
            "spot_id": self.spot.code, "date_from": self.day.isoformat(), "date_to": self.day.isoformat(),
            "all_day": False, "time_from": "09:00", "time_to": "20:00", "hour_price": "3.50",
        }

    def save_identity(self, pid):
        return self.client.put("/api/me/passport/", {"pid": pid}, content_type="application/json")

    def post(self, path, data):
        return self.client.post(path, data, content_type="application/json")

    def publish(self):
        self.client.force_login(self.owner)
        result = self.post("/api/listings/", self.offer)
        self.assertEqual(result.status_code, 201, result.content)
        return result.json()["id"]

    def request_booking(self, listing, start="10:00", qty=2):
        return self.post("/api/bookings/", {
            "listing": listing, "fmt": "hour", "qty": qty, "date": self.day.isoformat(),
            "time": start, "accepted_terms": True, "signature": "data:image/png;base64,iVBORw0KGgo=",
            "total": "0.01",
        })

    def test_publish_book_confirm_and_prevent_overlap(self):
        listing = self.publish()
        self.assertEqual(self.post("/api/listings/", self.offer).status_code, 409)
        self.assertEqual(self.request_booking(listing).status_code, 403)
        self.client.force_login(self.driver)
        self.assertEqual(self.client.get("/api/listings/").json()[0]["spot_id"], self.spot.code)
        self.assertEqual(self.request_booking(listing, "08:59").status_code, 400)
        self.assertEqual(self.request_booking(listing, "19:00").status_code, 400)
        result = self.request_booking(listing)
        self.assertEqual(result.status_code, 201, result.content)
        booking_id = result.json()["id"]
        self.assertEqual(RentalBooking.objects.get(pk=booking_id).total, Decimal("7.00"))
        answer = f"/api/bookings/{booking_id}/answer/"
        self.assertEqual(self.post(answer, {"accept": True}).status_code, 404)
        self.client.force_login(self.other)
        self.assertEqual(self.request_booking(listing, "11:00").status_code, 409)
        self.assertEqual(self.request_booking(listing, "12:00").status_code, 201)
        self.client.force_login(self.owner)
        incoming = self.client.get("/api/bookings/").json()["incoming"]
        self.assertEqual(len(incoming), 2)
        self.assertEqual(incoming[0]["signature"], "")
        self.assertEqual(self.post(answer, {"accept": True}).json()["status"], "confirmed")
        self.assertEqual(self.post(answer, {"accept": True}).status_code, 200)
        self.client.force_login(self.driver)
        mine = self.client.get("/api/bookings/").json()["mine"]
        self.assertEqual(mine[0]["status"], "confirmed")
        self.assertTrue(mine[0]["signature"])
        self.assertEqual(self.request_booking(listing).status_code, 409)

    def test_decline_releases_interval(self):
        listing = self.publish()
        self.client.force_login(self.driver)
        booking_id = self.request_booking(listing).json()["id"]
        self.client.force_login(self.owner)
        self.assertEqual(self.post(f"/api/bookings/{booking_id}/answer/", {"accept": False}).status_code, 200)
        self.client.force_login(self.other)
        self.assertEqual(self.request_booking(listing).status_code, 201)

    def test_only_exact_verified_spot_may_be_published(self):
        second = ParkingZone.objects.create(
            code="z2", name="Зона 2", display_number=2, display_order=2, street_id="s1",
        )
        ParkingSpot.objects.create(dataset=DATASET, code="spot-2", zone=second, display_number=1, geometry={})
        self.client.force_login(self.other)
        self.assertEqual(self.post("/api/listings/", self.offer).status_code, 403)
        self.client.force_login(self.owner)
        self.assertEqual(self.post("/api/listings/", {**self.offer, "spot_id": "spot-2"}).status_code, 403)
        self.profile.owner_spot = None
        self.profile.save(update_fields=["owner_spot"])
        self.assertEqual(self.post("/api/listings/", self.offer).status_code, 403)

    def test_changing_verified_spot_requires_another_review(self):
        self.publish()
        response = self.client.put("/api/me/owner/", json.dumps({
            "is_owner": True, "parking": "s1", "place": "2", "spot_id": None,
        }), content_type="application/json")
        self.assertEqual(response.json()["status"], "draft")
        self.assertEqual(self.client.get("/api/listings/").json(), [])

    def test_contract_uses_confirmed_booking_and_server_data(self):
        listing = self.publish()
        self.client.force_login(self.driver)
        self.assertEqual(self.post("/api/contracts/", {"booking_ref": "local"}).status_code, 400)
        self.assertEqual(self.post("/api/contracts/", {"booking_ref": "999"}).status_code, 404)
        booking_id = self.request_booking(listing).json()["id"]
        payload = {"booking_ref": booking_id, "total": "0.01", "title": "Ignored", "email": "other@example.test"}
        self.assertEqual(self.post("/api/contracts/", payload).status_code, 409)
        self.client.force_login(self.owner)
        self.assertEqual(self.post(f"/api/bookings/{booking_id}/answer/", {"accept": True}).status_code, 200)
        self.assertEqual(self.post("/api/contracts/", payload).status_code, 404)
        self.assertFalse(ContractCopy.objects.exists())

        self.client.force_login(self.driver)
        result = self.post("/api/contracts/", payload)
        self.assertEqual(result.status_code, 201, result.content)
        copy = ContractCopy.objects.get()
        self.assertEqual(copy.booking_id, booking_id)
        self.assertEqual(copy.total, Decimal("7.00"))
        self.assertEqual(copy.title, "Место во дворе")
        self.assertEqual(copy.signature, copy.booking.signature)
        self.assertEqual(mail.outbox[0].to, ["driver@example.test"])
        self.assertEqual(self.post("/api/contracts/", payload).json()["id"], copy.id)
        self.assertEqual(len(mail.outbox), 1)

    def test_identity_validation_and_storage(self):
        self.assertEqual(self.save_identity(self.driver_pid).status_code, 401)
        self.client.force_login(self.driver)
        self.assertEqual(self.save_identity("123").status_code, 400)
        masked = self.client.get("/api/me/").json()
        self.assertTrue(masked["passport_set"])
        self.assertFalse(masked["identity_verified"])
        self.assertEqual(masked["pid_masked"], "•" * 14)
        self.assertNotContains(self.client.get("/api/me/"), self.driver_pid)
        encrypted = UserProfile.objects.get(user=self.driver).identity_ciphertext
        self.assertNotIn(self.driver_pid, encrypted)
        with patch.dict(os.environ, {"MESTO_IDENTITY_KEYS": ""}):
            self.assertEqual(self.save_identity("2345678B004PB2").status_code, 503)
        self.assertEqual(UserProfile.objects.get(user=self.driver).identity_ciphertext, encrypted)

    def test_secure_agreement_is_available_to_both_parties_and_preserves_a_snapshot(self):
        listing = self.publish()
        self.client.force_login(self.driver)
        self.assertEqual(self.request_booking(listing).status_code, 201)
        booking = RentalBooking.objects.get()
        url = f"/bookings/{booking.pk}/agreement/"
        self.assertEqual(self.client.get(url).status_code, 404)
        self.client.force_login(self.owner)
        with patch.dict(os.environ, {"MESTO_IDENTITY_KEYS": ""}):
            self.assertEqual(self.post(f"/api/bookings/{booking.pk}/answer/", {"accept": True}).status_code, 503)
        booking.refresh_from_db()
        self.assertEqual(booking.status, "request")
        self.assertFalse(booking.agreement_ciphertext)
        self.assertEqual(self.post(f"/api/bookings/{booking.pk}/answer/", {"accept": True}).status_code, 200)
        booking.refresh_from_db()
        self.assertTrue(booking.agreement_ciphertext)
        snapshot, accepted_at = booking.agreement_ciphertext, booking.accepted_at
        self.assertEqual(self.post(f"/api/bookings/{booking.pk}/answer/", {"accept": True}).status_code, 200)
        booking.refresh_from_db()
        self.assertEqual((booking.agreement_ciphertext, booking.accepted_at), (snapshot, accepted_at))
        self.assertNotIn(self.driver_pid, booking.agreement_ciphertext)
        self.assertNotIn(self.owner_pid, booking.agreement_ciphertext)

        for party in (self.owner, self.driver):
            self.client.force_login(party)
            result = self.client.get(url)
            self.assertContains(result, "Алексей")
            self.assertContains(result, "Анна")
            self.assertContains(result, self.owner_pid)
            self.assertContains(result, self.driver_pid)
            self.assertContains(result, "7.00 BYN")
            self.assertIn("no-store", result["Cache-Control"])

        self.assertEqual(self.save_identity("2345678B004PB2").status_code, 200)
        self.assertContains(self.client.get(url), self.driver_pid)
        self.assertNotContains(self.client.get(url), "2345678B004PB2")
        self.client.force_login(self.other)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.client.logout()
        self.assertEqual(self.client.get(url).status_code, 404)
