from calendar import monthrange
from datetime import date, datetime, time, timedelta
from decimal import Decimal, InvalidOperation
import json

from django.db import transaction
from django.db.models import F, Q
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.http import require_POST, require_http_methods

from .agreements import contract_snapshot, MissingIdentity
from .identity import IdentityUnavailable
from .models import ParkingSpot, RentalBooking, RentalListing, UserProfile
from .spot_identity import DATASET
from .views import signature_png


FORMATS = {"free": 14, "hour": 12, "day": 14, "month": 1}


def error(message, status=400):
    return JsonResponse({"error": message}, status=status)


def body(request):
    try:
        data = json.loads(request.body)
    except (ValueError, UnicodeError):
        return {}
    return data if isinstance(data, dict) else {}


def active_listings():
    return RentalListing.objects.filter(
        spot__dataset=DATASET, spot__is_active=True,
        owner__profile__is_owner=True, owner__profile__owner_status="verified",
        owner__profile__owner_spot_id=F("spot_id"),
        date_to__gte=timezone.localdate(),
    )


def listing_payload(listing, user):
    spot = listing.spot
    today = timezone.localdate()
    tomorrow = today + timedelta(days=1)
    saturday = today + timedelta(days=(5 - today.weekday()) % 7)
    if today.weekday() == 6:
        saturday = today - timedelta(days=1)
    days = {
        "today": (today, today),
        "tomorrow": (tomorrow, tomorrow),
        "weekend": (max(today, saturday), saturday + timedelta(days=1)),
    }
    when = f"{listing.date_from:%d.%m.%Y} — {listing.date_to:%d.%m.%Y}"
    if listing.time_from is not None:
        when += f", {listing.time_from:%H:%M}–{listing.time_to:%H:%M}"
    payload = {
        "id": listing.pk, "spot_id": spot.code, "zone": spot.zone_id,
        "place_no": spot.display_number, "street": spot.zone.street_id,
        "date_from": listing.date_from.isoformat(),
        "time_from": listing.time_from.strftime("%H:%M") if listing.time_from else None,
        "title": "Место с зарядкой" if listing.ev else "Место во дворе",
        "owner": listing.owner.get_full_name() or "Владелец",
        "mine": user.pk == listing.owner_id, "verified": True, "covered": False,
        "ev": listing.ev, "free": listing.fmt == "free", "when_text": when,
        "avail": [key for key, (start, end) in days.items()
                  if listing.date_from <= end and listing.date_to >= start],
    }
    if listing.fmt != "free":
        payload[f"{listing.fmt}_price"] = listing.price
    return payload


@require_http_methods(["GET", "POST"])
def listings(request):
    if request.method == "GET":
        rows = active_listings().select_related("spot__zone", "owner").order_by("pk")
        return JsonResponse([listing_payload(row, request.user) for row in rows], safe=False)

    if not request.user.is_authenticated:
        return error("Войдите в аккаунт", 401)
    data = body(request)
    code = data.get("spot_id")
    if not isinstance(code, str) or len(code) > 50:
        return error("Выберите своё место")
    fmt = [key for key in FORMATS if (data.get("free") is True if key == "free"
                                      else data.get(f"{key}_price") is not None)]
    if len(fmt) != 1:
        return error("Выберите один формат аренды")
    fmt = fmt[0]
    try:
        price = Decimal(0) if fmt == "free" else Decimal(str(data[f"{fmt}_price"]))
        if not price.is_finite() or price != price.quantize(Decimal(".01")):
            raise ValueError
        if fmt != "free" and not 0 < price <= Decimal("99999.99"):
            raise ValueError
        if fmt == "hour" and not 1 <= price <= 25:
            raise ValueError
        first = date.fromisoformat(data["date_from"])
        last = date.fromisoformat(data["date_to"])
        if not timezone.localdate() <= first <= last < date.max:
            raise ValueError
        all_day = data["all_day"]
        if not isinstance(all_day, bool):
            raise ValueError
        start = end = None
        if not all_day:
            start = datetime.strptime(data["time_from"], "%H:%M").time()
            end = datetime.strptime(data["time_to"], "%H:%M").time()
            if fmt != "hour" or start >= end:
                return error("Для этого формата выберите весь день или проверьте часы доступности")
    except (KeyError, InvalidOperation, OverflowError, ValueError, TypeError):
        return error("Проверьте даты, часы и цену")

    with transaction.atomic():
        # Write first: SQLite serializes writers and row-locking databases lock this profile.
        approved = UserProfile.objects.filter(user=request.user, is_owner=True, owner_status="verified")
        if not approved.update(owner_status=F("owner_status")):
            return error("Сначала подтвердите право на место", 403)
        profile = approved.get()
        if not profile.identity_ciphertext:
            return error("Добавьте идентификационный номер в аккаунте", 409)
        spots = ParkingSpot.objects.filter(
            dataset=DATASET, is_active=True, zone__street_id=profile.parking,
        ).select_related("zone")
        if profile.owner_spot_id:
            spot = spots.filter(pk=profile.owner_spot_id).first()
        elif profile.place.isascii() and profile.place.isdecimal() and len(profile.place) <= 10:
            matches = list(spots.filter(display_number=int(profile.place))[:2])
            spot = matches[0] if len(matches) == 1 else None
        else:
            spot = None
        if spot is None or spot.code != code:
            return error("Укажите точное место на карте в аккаунте и подтвердите его", 403)

        # Serialize announcements for the same physical place, including expired announcements.
        ParkingSpot.objects.filter(pk=spot.pk).update(is_active=F("is_active"))
        listing = RentalListing.objects.filter(spot=spot).first()
        if listing and listing.date_to >= timezone.localdate():
            return error("Для этого места уже есть объявление", 409)
        if listing and listing.owner_id != request.user.pk:
            return error("Для этого места уже было объявление другого владельца", 409)
        if profile.owner_spot_id is None:
            approved.update(owner_spot=spot)
        listing, _ = RentalListing.objects.update_or_create(
            spot=spot, defaults={"owner": request.user, "date_from": first, "date_to": last,
                                 "time_from": start, "time_to": end, "fmt": fmt,
                                 "price": price, "ev": data.get("ev") is True},
        )
        return JsonResponse(listing_payload(listing, request.user), status=201)


def booking_payload(booking, user):
    start, end = map(timezone.localtime, (booking.starts_at, booking.ends_at))
    fmt = booking.fmt
    qty_text = "1 мес." if fmt == "month" else f"{booking.qty} {'ч' if fmt == 'hour' else 'сут.'}"
    return {
        "id": booking.pk, "listing": booking.listing_id, "fmt": fmt, "qty": booking.qty,
        "qty_text": qty_text, "when_text": f"{start:%d.%m.%Y %H:%M} — {end:%d.%m.%Y %H:%M}",
        "total": booking.total, "status": booking.status,
        "agreement_available": bool(booking.agreement_ciphertext) and booking.status == "confirmed",
        "created_at": timezone.localtime(booking.created_at).strftime("%d.%m.%Y %H:%M"),
        "accepted_at": timezone.localtime(booking.accepted_at).strftime("%d.%m.%Y %H:%M") if booking.accepted_at else "",
        "signature": booking.signature if user.pk == booking.renter_id else "",
    }


@require_http_methods(["GET", "POST"])
def bookings(request):
    user = request.user
    if not user.is_authenticated:
        return error("Войдите в аккаунт", 401)
    if request.method == "GET":
        rows = RentalBooking.objects.filter(Q(renter=user) | Q(listing__owner=user)).order_by("-created_at")
        mine, incoming = [], []
        for row in rows:
            (mine if row.renter_id == user.pk else incoming).append(booking_payload(row, user))
        return JsonResponse({"mine": mine, "incoming": incoming})

    if not UserProfile.objects.filter(user=user).exclude(identity_ciphertext="").exists():
        return error("Добавьте идентификационный номер в аккаунте", 409)
    data = body(request)
    fmt, qty = data.get("fmt"), data.get("qty")
    if (not isinstance(fmt, str) or fmt not in FORMATS or type(qty) is not int
            or not 1 <= qty <= FORMATS[fmt] or data.get("accepted_terms") is not True):
        return error("Проверьте формат, длительность и согласие с условиями")
    signature = data.get("signature")
    if signature_png(signature) is None:
        return error("Поставьте подпись в окошке")
    try:
        listing_id = int(str(data["listing"]))
        if not 0 < listing_id <= 2**63 - 1:
            raise ValueError
        day = date.fromisoformat(data["date"])
        clock = datetime.strptime(data["time"], "%H:%M").time()
        local_start = datetime.combine(day, clock)
        if fmt == "month":
            year, month = (day.year + 1, 1) if day.month == 12 else (day.year, day.month + 1)
            local_end = local_start.replace(year=year, month=month, day=min(day.day, monthrange(year, month)[1]))
        else:
            local_end = local_start + (timedelta(hours=qty) if fmt == "hour" else timedelta(days=qty))
        start, end = map(timezone.make_aware, (local_start, local_end))
    except (KeyError, OverflowError, ValueError, TypeError):
        return error("Проверьте дату и время бронирования")

    with transaction.atomic():
        # The first statement is a write, so overlapping requests cannot both pass the check,
        # including on SQLite where SELECT FOR UPDATE has no effect.
        if not RentalListing.objects.filter(pk=listing_id).update(ev=F("ev")):
            return error("Объявление недоступно", 404)
        listing = active_listings().filter(pk=listing_id).first()
        if listing is None:
            return error("Объявление недоступно", 404)
        if listing.owner_id == user.pk:
            return error("Нельзя забронировать своё место", 403)
        if not listing.owner.profile.identity_ciphertext:
            return error("Владелец ещё не заполнил данные для договора", 409)
        if fmt != listing.fmt or start <= timezone.now():
            return error("Выберите действующий тариф и время в будущем")
        if (day < listing.date_from
                or local_end > datetime.combine(listing.date_to + timedelta(days=1), time.min)):
            return error("Этот интервал выходит за даты объявления")
        if listing.time_from is not None and (
            local_end.date() != day or clock < listing.time_from or local_end.time() > listing.time_to
        ):
            return error("Этот интервал выходит за часы объявления")
        if RentalBooking.objects.filter(
            listing=listing, status__in=["request", "confirmed"], starts_at__lt=end, ends_at__gt=start,
        ).exists():
            return error("Это время уже занято. Выберите другой интервал", 409)
        booking = RentalBooking.objects.create(
            listing=listing, renter=user, starts_at=start, ends_at=end,
            fmt=fmt, qty=qty, total=listing.price * qty, signature=signature,
        )
        return JsonResponse(booking_payload(booking, user), status=201)


@require_POST
def answer(request, booking_id):
    user = request.user
    if not user.is_authenticated:
        return error("Войдите в аккаунт", 401)
    if booking_id > 2**63 - 1:
        return error("Бронь не найдена", 404)
    accept = body(request).get("accept")
    if not isinstance(accept, bool):
        return error("Укажите решение по запросу")
    owned = RentalBooking.objects.filter(pk=booking_id, listing__owner=user)
    status = "confirmed" if accept else "declined"
    with transaction.atomic():
        # Начинаем с записи, чтобы подтверждение и снимок договора были атомарны и в SQLite.
        pending = owned.filter(status="request", starts_at__gt=timezone.now())
        if pending.update(status=F("status")):
            booking = owned.select_related("listing__spot__zone", "listing__owner__profile", "renter__profile").get()
            booking.status = status
            fields = ["status"]
            if accept:
                booking.accepted_at = timezone.now()
                try:
                    booking.agreement_ciphertext = contract_snapshot(booking, booking.accepted_at)
                except MissingIdentity:
                    return error("Для договора владелец и арендатор должны указать идентификационные номера в аккаунте", 409)
                except IdentityUnavailable:
                    return error("Хранилище договоров недоступно", 503)
                fields += ["accepted_at", "agreement_ciphertext"]
            booking.save(update_fields=fields)
            return JsonResponse(booking_payload(booking, user))
        booking = owned.first()
        if booking is None:
            return error("Бронь не найдена", 404)
        if booking.status == status:
            return JsonResponse(booking_payload(booking, user))
        return error("Запрос уже обработан или время брони прошло", 409)
