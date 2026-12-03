from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import F
from django.utils import timezone

from main.documents import delete_legacy_file, migrate_legacy_document, retention_cutoff
from main.identity import IdentityUnavailable
from main.models import LegacyOwnerDocumentFile, OwnerDocument, RateLimitWindow, UserProfile


class Command(BaseCommand):
    help = "Purge expired documents and rate-limit counters; optionally encrypt legacy documents."

    def add_arguments(self, parser):
        parser.add_argument("--migrate-legacy", action="store_true")

    def handle(self, *args, **options):
        cutoff = retention_cutoff()
        expired = OwnerDocument.objects.filter(uploaded_at__lte=cutoff) if cutoff is not None else OwnerDocument.objects.none()
        removed = sum(self.expire(expired.filter(pk=pk)) for pk in list(expired.values_list("pk", flat=True)))
        errors = []
        migrated = 0
        if options["migrate_legacy"]:
            legacy_ids = list(OwnerDocument.objects.exclude(file="").values_list("pk", flat=True))
            for pk in legacy_ids:
                try:
                    migrated += migrate_legacy_document(pk)
                except (OSError, ValueError, IdentityUnavailable) as exc:
                    errors.append(f"Could not encrypt document {pk} ({type(exc).__name__})")
        for path in list(LegacyOwnerDocumentFile.objects.values_list("pk", flat=True)):
            try:
                delete_legacy_file(path)
            except OSError as exc:
                errors.append(f"Could not remove a legacy file ({type(exc).__name__})")
        windows, _ = RateLimitWindow.objects.filter(expires_at__lt=timezone.now()).delete()
        self.stdout.write(f"Documents expired: {removed}. Legacy files encrypted: {migrated}. Rate windows expired: {windows}.")
        if errors:
            raise CommandError("\n".join(errors))

    @staticmethod
    @transaction.atomic
    def expire(documents):
        if not documents.update(file=F("file")):
            return False
        document = documents.get()
        if document.kind in ("title", "tp"):
            UserProfile.objects.filter(user_id=document.user_id, owner_status="pending").update(
                owner_status="draft", owner_submitted_at=None, reject_reason="",
            )
        document.delete()
        return True
