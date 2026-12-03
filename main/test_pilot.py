import os
from datetime import timedelta
from io import StringIO
from tempfile import TemporaryDirectory
from unittest.mock import patch

from cryptography.fernet import Fernet
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from .models import OwnerDocument, OwnerDocumentContent, ParkingSpot, SpotObservation, UserProfile
from .spot_identity import DATASET


@override_settings(MESTO_DOCUMENT_RETENTION_DAYS=7)
class PilotDocumentTests(TestCase):
    def setUp(self):
        key = patch.dict(os.environ, {"MESTO_DOCUMENT_KEYS": Fernet.generate_key().decode()})
        key.start()
        self.addCleanup(key.stop)
        users = get_user_model()
        self.owner = users.objects.create_user(username="owner")
        self.reviewer = users.objects.create_user(username="reviewer", is_staff=True)
        reviewers = Group.objects.create(name="Проверяющие документы")
        reviewers.permissions.add(Permission.objects.get(codename="view_ownerdocument"))
        self.reviewer.groups.add(reviewers)
        self.profile = UserProfile.objects.create(user=self.owner, is_owner=True, owner_status="draft")
        self.client.force_login(self.owner)
        self.data = b"%PDF-1.0\nsynthetic ownership evidence"

    def upload(self, data=None):
        return self.client.post("/api/me/owner/documents/", {
            "kind": "title", "file": SimpleUploadedFile("test.pdf", self.data if data is None else data),
        })

    def test_only_staff_with_permission_can_read_encrypted_file(self):
        self.assertEqual(self.upload().status_code, 201)
        doc = OwnerDocument.objects.get()
        self.assertFalse(doc.file)
        stored = OwnerDocumentContent.objects.get().ciphertext
        self.assertNotIn(self.data, stored)
        url = f"/staff/owner-documents/{doc.pk}/file/"
        self.assertEqual(self.client.get(url).status_code, 302)
        self.client.force_login(get_user_model().objects.create_user(username="ordinary_staff", is_staff=True))
        self.assertEqual(self.client.get(url).status_code, 403)
        self.client.force_login(self.reviewer)
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Cache-Control"], "private, no-store")
        self.assertTrue(response["Content-Disposition"].startswith("attachment;"))
        self.assertEqual(b"".join(response.streaming_content), self.data)
        with patch.dict(os.environ, {"MESTO_DOCUMENT_KEYS": Fernet.generate_key().decode()}):
            self.assertEqual(self.client.get(url).status_code, 503)

    def test_owner_can_replace_and_delete_files(self):
        document_id = self.upload().json()["id"]
        old_upload = OwnerDocumentContent.objects.get().ciphertext
        with patch.dict(os.environ, {"MESTO_DOCUMENT_KEYS": ""}):
            self.assertEqual(self.upload().status_code, 503)
        self.assertEqual(OwnerDocumentContent.objects.get().ciphertext, old_upload)
        self.assertEqual(self.upload(b"%PDF-1.0\nnew").json()["id"], document_id)
        self.assertNotEqual(OwnerDocumentContent.objects.get().ciphertext, old_upload)
        url = f"/api/me/owner/documents/{document_id}/"
        self.client.force_login(self.reviewer)
        self.assertEqual(self.client.delete(url).status_code, 404)
        self.client.force_login(self.owner)
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertFalse(OwnerDocumentContent.objects.exists())

    def test_retention_hides_then_purges_file_and_reopens_pending_application(self):
        document_id = self.upload().json()["id"]
        self.profile.owner_status = "pending"
        self.profile.save(update_fields=["owner_status"])
        OwnerDocument.objects.update(uploaded_at=timezone.now() - timedelta(days=8))
        self.client.force_login(self.reviewer)
        self.assertEqual(self.client.get(f"/staff/owner-documents/{document_id}/file/").status_code, 404)
        for _ in range(2):
            call_command("maintain_pilot_data", stdout=StringIO())
        self.assertFalse(OwnerDocument.objects.exists())
        self.assertFalse(OwnerDocumentContent.objects.exists())
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.owner_status, "draft")

    def test_legacy_file_is_encrypted_and_removed(self):
        with TemporaryDirectory() as media, self.settings(MEDIA_ROOT=media):
            doc = OwnerDocument(user=self.owner, kind="title", name="legacy.pdf", size=len(self.data))
            doc.file.save("legacy.pdf", ContentFile(self.data))
            path = doc.file.path
            with self.captureOnCommitCallbacks(execute=True):
                call_command("maintain_pilot_data", migrate_legacy=True, stdout=StringIO())
            doc.refresh_from_db()
            self.assertFalse(doc.file)
            self.assertFalse(os.path.exists(path))
            self.client.force_login(self.reviewer)
            response = self.client.get(f"/staff/owner-documents/{doc.pk}/file/")
            self.assertEqual(b"".join(response.streaming_content), self.data)


@override_settings(MESTO_RATE_LIMITS={
    "login_ip": (2, 600), "login_account": (2, 600), "document": (2, 3600), "map_mark": (2, 60),
})
class PilotLimitsTests(TestCase):
    def setUp(self):
        clock = patch("main.limits.time", return_value=10001)
        clock.start()
        self.addCleanup(clock.stop)

    def test_login_limits_ip_and_account_across_sessions(self):
        path = "/api/auth/login/"
        for address in ("127.0.0.1", "127.0.0.2"):
            result = Client().post(path, {"email": " Test@EXAMPLE.test ", "password": "wrong"},
                                   content_type="application/json", REMOTE_ADDR=address)
            self.assertEqual(result.status_code, 401)
        result = Client().post(path, {"email": "test@example.test", "password": "wrong"},
                               content_type="application/json", REMOTE_ADDR="127.0.0.3")
        self.assertEqual(result.status_code, 429)
        for number, expected in enumerate((401, 401, 429)):
            result = Client().post(path, {"email": f"other{number}@example.test", "password": "wrong"},
                                   content_type="application/json", REMOTE_ADDR="127.0.0.4",
                                   HTTP_X_REAL_IP=f"127.0.1.{number}")
            self.assertEqual(result.status_code, expected)
        self.assertGreater(int(result["Retry-After"]), 0)

    def test_admin_login_has_an_ip_limit(self):
        for expected in (200, 200, 429):
            result = self.client.post("/admin/login/", {"username": "reviewer", "password": "wrong"})
            self.assertEqual(result.status_code, expected)

    def test_upload_size_attempts_and_map_writes_are_limited(self):
        user = get_user_model().objects.create_user(username="owner")
        UserProfile.objects.create(user=user, is_owner=True)
        self.client.force_login(user)
        upload = "/api/me/owner/documents/"
        with self.settings(MESTO_MAX_DOCUMENT_REQUEST_SIZE=2):
            self.assertEqual(self.client.post(upload, {"kind": "title"}).status_code, 413)
        for expected in (400, 400, 429):
            self.assertEqual(self.client.post(upload, {"kind": "title"}).status_code, expected)

        for number, expected in enumerate((200, 200, 429)):
            spot = ParkingSpot.objects.create(dataset=DATASET, code=f"spot-{number}", geometry={})
            result = self.client.post(f"/api/spots/{spot.code}/status/", {"is_occupied": True},
                                      content_type="application/json")
            self.assertEqual(result.status_code, expected)
        self.assertEqual(SpotObservation.objects.count(), 2)
