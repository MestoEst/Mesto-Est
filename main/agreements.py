import json

from django.db.models import Q
from django.http import HttpResponse, HttpResponseNotFound
from django.shortcuts import render
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.debug import sensitive_variables
from django.views.decorators.http import require_GET

from .identity import decrypt, encrypt, IdentityUnavailable
from .models import RentalBooking


class MissingIdentity(Exception):
    pass


@sensitive_variables()
def party(user):
    profile = getattr(user, "profile", None)
    if not profile or not profile.identity_ciphertext or not user.first_name or not user.last_name:
        raise MissingIdentity
    return {
        "name": " ".join(filter(None, (user.last_name, user.first_name, profile.patronymic))),
        "pid": decrypt(profile.identity_ciphertext),
    }


@sensitive_variables()
def contract_snapshot(booking, accepted_at):
    listing = booking.listing
    spot = listing.spot
    details = {
        "number": booking.pk,
        "owner": party(listing.owner),
        "renter": party(booking.renter),
        "place": str(spot.display_number or spot.code),
        "address": spot.zone.street_name or spot.zone.name if spot.zone else spot.code,
        "starts_at": local_datetime(booking.starts_at),
        "ends_at": local_datetime(booking.ends_at),
        "total": format(booking.total, ".2f"),
        "requested_at": local_datetime(booking.created_at),
        "accepted_at": local_datetime(accepted_at),
    }
    return encrypt(json.dumps(details, ensure_ascii=False))


def local_datetime(value):
    return timezone.localtime(value).strftime("%d.%m.%Y %H:%M %Z")


@never_cache
@require_GET
@sensitive_variables()
def agreement(request, booking_id):
    if not request.user.is_authenticated or booking_id > 2**63 - 1:
        return HttpResponseNotFound("Договор не найден")
    booking = RentalBooking.objects.filter(
        Q(renter=request.user) | Q(listing__owner=request.user),
        pk=booking_id, status="confirmed",
    ).first()
    if not booking:
        return HttpResponseNotFound("Договор не найден")
    if not booking.agreement_ciphertext:
        return HttpResponse("Для этой брони договор не был сформирован при подтверждении.", status=409)
    try:
        details = json.loads(decrypt(booking.agreement_ciphertext))
    except IdentityUnavailable:
        return HttpResponse("Хранилище договоров недоступно.", status=503)
    response = render(request, "rental_agreement_v1.html", {"agreement": details})
    response["Referrer-Policy"] = "no-referrer"
    return response
