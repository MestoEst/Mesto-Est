from django.db import models
from django.utils import timezone
from django.conf import settings

class ParkingZone(models.Model):
    code = models.CharField(max_length=50, primary_key=True)
    name = models.CharField(max_length=100, unique=True)
    display_number = models.PositiveIntegerField(unique=True)
    display_order = models.PositiveIntegerField()
    street_id = models.CharField(max_length=50)
    street_name = models.CharField(max_length=100)
    appearance = models.JSONField(default=dict, blank=True)

    def __str__(self):
        return f"{self.name} · {self.street_name} [{self.code}]"

class SpotIdentity(models.Model):
    """Append-only registry: even a deleted ParkingSpot must never free an ID."""
    code = models.CharField(max_length=50, primary_key=True)
    used = models.BooleanField(default=False)


class ParkingSpot(models.Model):
    code = models.CharField(max_length=50)
    dataset = models.CharField(max_length=30, default='legacy')
    is_active = models.BooleanField(default=True)
    zone = models.ForeignKey(ParkingZone, null=True, blank=True, on_delete=models.PROTECT)
    display_number = models.PositiveIntegerField(null=True, blank=True)
    display_order = models.PositiveIntegerField(default=0)
    row_id = models.CharField(max_length=50, blank=True)
    appearance = models.JSONField(default=dict, blank=True)
    block = models.CharField(max_length=50, blank=True)
    geometry = models.JSONField()
    # Новые места свободны; неизвестные значения исправляются миграцией.
    is_occupied = models.BooleanField(default=False)
    status_updated_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['dataset', 'code'], name='spot_dataset_code_unique')]

    def __str__(self):
        return f'{self.dataset}:{self.code}'


class SpotObservation(models.Model):
    spot = models.ForeignKey(ParkingSpot, on_delete=models.CASCADE,
                             related_name="observations")
    is_occupied = models.BooleanField()
    observed_at = models.DateTimeField(default=timezone.now, db_index=True)


class SpotHourStat(models.Model):
    spot = models.ForeignKey(ParkingSpot, on_delete=models.CASCADE,
                             related_name="hour_stats")
    date = models.DateField()
    weekday = models.PositiveSmallIntegerField()
    hour = models.PositiveSmallIntegerField()
    total = models.PositiveIntegerField(default=0)
    free = models.PositiveIntegerField(default=0)

    class Meta:
        unique_together = ("spot", "date", "hour")
        indexes = [models.Index(fields=["spot", "weekday", "hour"])]

    @property
    def free_percent(self):
        if self.total < 5:
            return None
        return round(100 * self.free / self.total)

class UserProfile(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="profile"
    )
    identity_ciphertext = models.TextField(blank=True, editable=False)
    patronymic = models.CharField(max_length=150, blank=True)
    phone = models.CharField(max_length=30)
    user_agreement = models.BooleanField(default=False)
    privacy_policy = models.BooleanField(default=False)
    is_owner = models.BooleanField(default=False)
    owner_status = models.CharField(
        max_length=20,
        default="none",
        choices=[
            ("none", "Не является владельцем"),
            ("draft", "Черновик"),
            ("pending", "На проверке"),
            ("verified", "Подтверждён"),
            ("rejected", "Отклонён"),
        ],
    )
    parking = models.CharField(max_length=50, default="other")
    addr = models.CharField(max_length=255, blank=True)
    place = models.CharField(max_length=100, blank=True)
    owner_spot = models.ForeignKey(ParkingSpot, null=True, blank=True, on_delete=models.SET_NULL)
    reject_reason = models.TextField(blank=True)
    owner_submitted_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return self.user.email

class OwnerDocument(models.Model):
    DOCUMENT_TYPES = [
        ("title", "Документ на право владения"),
        ("tp", "Технический паспорт"),
        ("other", "Дополнительный документ"),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="owner_documents",
    )
    kind = models.CharField(max_length=10, choices=DOCUMENT_TYPES)
    file = models.FileField(upload_to="owner_documents/%Y/%m/", blank=True)
    name = models.CharField(max_length=255)
    size = models.PositiveIntegerField()
    uploaded_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["user", "kind"],
                name="unique_owner_document_type",
            )
        ]

    def __str__(self):
        return f"{self.user.email} — {self.get_kind_display()}"


class OwnerDocumentContent(models.Model):
    document = models.OneToOneField(OwnerDocument, on_delete=models.CASCADE, primary_key=True)
    ciphertext = models.BinaryField()


class LegacyOwnerDocumentFile(models.Model):
    path = models.CharField(max_length=100, primary_key=True)


class RateLimitWindow(models.Model):
    key = models.CharField(max_length=64, primary_key=True)
    count = models.PositiveIntegerField(default=0)
    expires_at = models.DateTimeField(db_index=True)


class ContractCopy(models.Model):
    """Договор аренды места, принятый в приложении: подпись и данные, чтобы выслать копию и найти её позже."""
    booking_ref = models.CharField(max_length=50, db_index=True)
    booking = models.OneToOneField("RentalBooking", null=True, blank=True, on_delete=models.PROTECT)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="contract_copies")
    title = models.CharField(max_length=200)
    place = models.CharField(max_length=100, blank=True)
    owner_name = models.CharField(max_length=200, blank=True)
    when_text = models.CharField(max_length=200, blank=True)
    total = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    signature = models.TextField(blank=True)          # PNG, data URL (data:image/png;base64,...)
    emailed_to = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    def __str__(self):
        return f"{self.booking_ref}: {self.title}"


class RentalListing(models.Model):
    spot = models.OneToOneField(ParkingSpot, on_delete=models.PROTECT)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    date_from = models.DateField()
    date_to = models.DateField()
    time_from = models.TimeField(null=True)
    time_to = models.TimeField(null=True)
    fmt = models.CharField(max_length=5)
    price = models.DecimalField(max_digits=8, decimal_places=2)
    ev = models.BooleanField(default=False)


class RentalBooking(models.Model):
    listing = models.ForeignKey(RentalListing, on_delete=models.PROTECT)
    renter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    fmt = models.CharField(max_length=5)
    qty = models.PositiveSmallIntegerField()
    total = models.DecimalField(max_digits=10, decimal_places=2)
    signature = models.TextField()
    status = models.CharField(max_length=9, default="request")
    created_at = models.DateTimeField(auto_now_add=True)
    accepted_at = models.DateTimeField(null=True)
    agreement_ciphertext = models.TextField(blank=True, editable=False)

    class Meta:
        indexes = [models.Index(fields=["listing", "status", "starts_at"])]
        constraints = [
            models.CheckConstraint(condition=models.Q(ends_at__gt=models.F("starts_at")), name="rental_booking_positive_duration"),
        ]
