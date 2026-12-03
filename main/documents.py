from datetime import timedelta

from cryptography.fernet import InvalidToken
from django.conf import settings
from django.core.files.storage import default_storage
from django.db import transaction
from django.db.models import F
from django.db.models.signals import post_delete
from django.dispatch import receiver
from django.utils import timezone
from django.views.decorators.debug import sensitive_variables

from .identity import IdentityUnavailable, cipher
from .models import LegacyOwnerDocumentFile, OwnerDocument, OwnerDocumentContent


def retention_cutoff():
    if settings.MESTO_DOCUMENT_RETENTION_DAYS:
        return timezone.now() - timedelta(days=settings.MESTO_DOCUMENT_RETENTION_DAYS)
    return None


@sensitive_variables("data")
def encrypt_document(data):
    return cipher("MESTO_DOCUMENT_KEYS").encrypt(data)


def decrypt_document(data):
    try:
        return cipher("MESTO_DOCUMENT_KEYS").decrypt(bytes(data))
    except InvalidToken:
        raise IdentityUnavailable from None


@transaction.atomic
def delete_legacy_file(path):
    # Commit the cleanup record only after the storage operation succeeds.
    if not LegacyOwnerDocumentFile.objects.filter(pk=path).update(path=path):
        return
    # Older databases may have more than one reference to the same file.
    if not OwnerDocument.objects.filter(file=path).exists():
        default_storage.delete(path)
    LegacyOwnerDocumentFile.objects.filter(pk=path).delete()


def queue_legacy_file(path):
    if path:
        LegacyOwnerDocumentFile.objects.get_or_create(path=path)
        transaction.on_commit(lambda: delete_legacy_file(path), robust=True)


@receiver(post_delete, sender=OwnerDocument)
def remove_legacy_document(sender, instance, **kwargs):
    queue_legacy_file(instance.file.name)


@sensitive_variables()
def migrate_legacy_document(document_id):
    with transaction.atomic():
        legacy = OwnerDocument.objects.filter(pk=document_id).exclude(file="")
        if not legacy.update(file=F("file")):
            return False
        document = legacy.get()
        path = document.file.name
        with document.file.open("rb") as source:
            data = source.read(settings.MESTO_MAX_DOCUMENT_SIZE + 1)
        if len(data) > settings.MESTO_MAX_DOCUMENT_SIZE:
            raise ValueError("Legacy file exceeds the document size limit")
        OwnerDocumentContent.objects.update_or_create(
            document=document, defaults={"ciphertext": encrypt_document(data)},
        )
        document.file = ""
        document.save(update_fields=["file"])
        queue_legacy_file(path)
    return True
