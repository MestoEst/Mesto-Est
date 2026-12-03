from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core.files.base import ContentFile
from django.test import TestCase

from .models import ContractCopy, OwnerDocument, ParkingSpot


class OwnerDocumentAccessTests(TestCase):
    def test_staff_requires_document_permission(self):
        from tempfile import TemporaryDirectory

        users = get_user_model()
        reviewer = users.objects.create_user(username="reviewer", is_staff=True)
        document = OwnerDocument(user=reviewer, kind="title", name="example.pdf", size=8)
        with TemporaryDirectory() as media, self.settings(MEDIA_ROOT=media):
            document.file.save("example.pdf", ContentFile(b"%PDF-1.0"))
            url = f"/staff/owner-documents/{document.pk}/file/"
            self.assertEqual(self.client.get(url).status_code, 302)
            self.client.force_login(reviewer)
            self.assertEqual(self.client.get(url).status_code, 403)
            reviewer.user_permissions.add(Permission.objects.get(codename="view_ownerdocument"))
            response = self.client.get(url)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response["Cache-Control"], "private, no-store")
            self.assertEqual(b"".join(response.streaming_content), b"%PDF-1.0")
            response.close()


class ContractCopyTests(TestCase):
    def test_local_reference_cannot_create_contract(self):
        self.client.force_login(get_user_model().objects.create_user(username="driver"))
        response = self.client.post("/api/contracts/", {"booking_ref": "b1"}, content_type="application/json")
        self.assertEqual(response.status_code, 409)
        self.assertFalse(ContractCopy.objects.exists())


class FreeByDefaultTests(TestCase):
    def test_model_default_is_free(self):
        spot = ParkingSpot.objects.create(code="x1", geometry={"type": "Polygon", "coordinates": []})
        self.assertIs(spot.is_occupied, False)
