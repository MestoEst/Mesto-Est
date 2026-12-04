import base64
import binascii
import json
import logging
import os
from datetime import timedelta
from io import BytesIO

from django.db.models import F, Sum
from django.http import JsonResponse, HttpResponseForbidden, HttpResponseNotFound, HttpResponse, FileResponse
from django.shortcuts import get_object_or_404, render
from django.utils import timezone
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_POST, require_http_methods
from django.template.loader import render_to_string
from django.contrib.auth import get_user_model, authenticate
from django.contrib.auth import login as auth_login
from django.contrib.auth import logout as auth_logout
from django.db import transaction, IntegrityError
from django.core.validators import validate_email
from django.core.exceptions import ValidationError
from django.conf import settings
from django.core.mail import EmailMessage
from django.contrib.admin.views.decorators import staff_member_required
from django.views.decorators.debug import sensitive_variables
from .models import (
    ParkingSpot,
    SpotObservation,
    SpotHourStat,
    UserProfile,
    ParkingZone,
    ContractCopy,
    OwnerDocument,
    OwnerDocumentContent,
    RentalBooking,
)

from .documents import decrypt_document, encrypt_document, queue_legacy_file, retention_cutoff
from .identity import IdentityUnavailable, identity_status
from .limits import rate_limit
from .spot_identity import DATASET

DAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]

WINDOW_DAYS = 56
MIN_SAMPLES = 5


def profile_of(user):
    """Профиль пользователя. Пользователи, созданные не через регистрацию (createsuperuser, админка),
    профиля не имеют: без этого user.profile падает с RelatedObjectDoesNotExist и вход даёт ошибку 500."""
    profile, _ = UserProfile.objects.get_or_create(user=user)
    return profile


def owner_payload(profile):
    submitted_at = profile.owner_submitted_at

    return {
        "is_owner": profile.is_owner,
        "status": profile.owner_status,
        "parking": profile.parking,
        "addr": profile.addr,
        "place": profile.place,
        "spot_id": profile.owner_spot.code if profile.owner_spot_id else None,
        "reject_reason": profile.reject_reason,
        "submitted_at": (
            timezone.localtime(submitted_at).strftime("%d.%m %H:%M")
            if submitted_at else ""
        ),
        "documents": [
            {
                "id": doc.id,
                "kind": doc.kind,
                "name": doc.name,
                "size": doc.size,
            }
            for doc in profile.user.owner_documents.order_by("id")
        ],
    }

@require_POST
def register(request):
    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return JsonResponse({"error": "Некорректные данные"}, status=400)

    if not isinstance(data, dict):
        return JsonResponse({"error": "Некорректные данные"}, status=400)

    surname = data.get("surname", "")
    name = data.get("name", "")
    patronymic = data.get("patronymic", "")
    phone = data.get("phone", "")
    email = data.get("email", "")
    password = data.get("password", "")

    if not all(isinstance(value, str) for value in
               [surname, name, patronymic, phone, email, password]):
        return JsonResponse({"error": "Некорректные данные"}, status=400)

    surname = surname.strip()
    name = name.strip()
    patronymic = patronymic.strip()
    phone = phone.strip()
    email = email.strip().lower()

    if not surname or not name or not phone or not email:
        return JsonResponse({"error": "Заполните обязательные поля"}, status=400)

    if len(password) < 6:
        return JsonResponse(
            {"error": "Пароль должен содержать не менее 6 символов"},
            status=400
        )

    try:
        validate_email(email)
    except ValidationError:
        return JsonResponse({"error": "Проверьте электронную почту"}, status=400)

    User = get_user_model()

    if User.objects.filter(email__iexact=email).exists():
        return JsonResponse(
            {"error": "Такая почта уже зарегистрирована"},
            status=409
        )

    try:
        with transaction.atomic():
            user = User.objects.create_user(
                username=email,
                email=email,
                first_name=name,
                last_name=surname,
                password=password
            )

            UserProfile.objects.create(
                user=user,
                patronymic=patronymic,
                phone=phone
            )

        auth_login(request, user)

    except IntegrityError:
        return JsonResponse(
            {"error": "Такая почта уже зарегистрирована"},
            status=409
        )

    return JsonResponse({
        "id": user.id,
        "name": user.first_name,
        "surname": user.last_name,
        "patronymic": user.profile.patronymic,
        "phone": user.profile.phone,
        "email": user.email,
        **identity_status(user.profile),
        "owner": owner_payload(user.profile)
    }, status=201)



def index(request):
    return render(request, 'layout.html')


@ensure_csrf_cookie
def app_page(request, **kwargs):
    """Любая страница сайта (/map, /rent, /offer, /account, /login, /register, /docs/...).
    Отдаёт приложение, нужный раздел открывает JS по адресу. Кука csrftoken нужна для POST-запросов API."""
    return render(request, 'mesto_prototype.html', {
        # Presentation only: does not grant authorization or bypass CSRF.
        "mobile_shell": request.GET.getlist("mobile") == ["1"],
        "disable_contract_email": settings.MESTO_PILOT and not settings.MESTO_PILOT_EMAIL,
    })



def percent(total, free):
    """Процент свободных замеров или None, если данных мало."""
    if not total or total < MIN_SAMPLES:
        return None
    return round(100 * free / total)


def window_stats(**filters):
    """Суммы замеров по (место, день недели, час) за последние WINDOW_DAYS дней."""
    since = timezone.localdate() - timedelta(days=WINDOW_DAYS)
    return (SpotHourStat.objects
            .filter(date__gte=since, **filters)
            .values("spot_id", "weekday", "hour")
            .annotate(t=Sum("total"), f=Sum("free")))


@require_GET
@transaction.atomic
def spots_geojson(request):
    """Все места в формате GeoJSON + текущий статус."""
    now = timezone.localtime()
    stats = {r["spot_id"]: percent(r["t"], r["f"])
             for r in window_stats(spot__dataset=DATASET, spot__is_active=True, weekday=now.isoweekday(), hour=now.hour)}
    features = []
    for s in ParkingSpot.objects.filter(dataset=DATASET, is_active=True).select_related("zone").order_by("zone__display_order", "display_order", "code"):
        features.append({
            "type": "Feature",
            "geometry": s.geometry,
            "properties": {
                "id": s.code,
                "zone": s.zone_id,
                "display_number": s.display_number,
                "display_order": s.display_order,
                "row_id": s.row_id,
                "appearance": s.appearance,
                "code": s.code,
                "block": s.block,
                "is_occupied": False if s.is_occupied is None else s.is_occupied,   # нет данных = свободно
                "updated_at": s.status_updated_at,
                "usual_free_percent": stats.get(s.id),
            },
        })
    zones = [{"id":z.code,"name":z.name,"display_number":z.display_number,
              "display_order":z.display_order,"street_id":z.street_id,"street_name":z.street_name,"appearance":z.appearance}
             for z in ParkingZone.objects.order_by("display_order", "code")]
    return JsonResponse({"type":"FeatureCollection", "dataset":DATASET,"zones":zones,"features":features})


@require_POST
@transaction.atomic
def set_status(request, code):
    """Принять статус места (занято/свободно) и записать в историю."""
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Войдите в аккаунт, чтобы обновить статус места"}, status=401)

    try:
        occupied = json.loads(request.body).get("is_occupied")
    except (json.JSONDecodeError, UnicodeDecodeError, AttributeError):
        return JsonResponse({"error": "invalid JSON"}, status=400)
    if not isinstance(occupied, bool):
        return JsonResponse({"error": "is_occupied must be true or false"},
                            status=400)

    now = timezone.localtime()
    spots = ParkingSpot.objects.filter(dataset=DATASET, is_active=True, code=code)
    if not spots.update(is_occupied=occupied, status_updated_at=now):
        return HttpResponseNotFound()
    spot = spots.get()
    SpotObservation.objects.create(spot=spot, is_occupied=occupied)

    stat, _ = SpotHourStat.objects.get_or_create(
        spot=spot, date=now.date(), hour=now.hour,
        defaults={"weekday": now.isoweekday()})
    SpotHourStat.objects.filter(pk=stat.pk).update(
        total=F("total") + 1,
        free=F("free") + (0 if occupied else 1),
    )
    return JsonResponse({"ok": True, "id": code, "code": code, "is_occupied": occupied})


@require_GET
def spot_heatmap(request, code):
    """Матрица: строки = часы 0-23, столбцы = дни Пн-Вс, значения = % свободно."""
    spot = get_object_or_404(ParkingSpot, dataset=DATASET, is_active=True, code=code)
    matrix = [[None] * 7 for _ in range(24)]
    for r in window_stats(spot=spot):
        matrix[r["hour"]][r["weekday"] - 1] = percent(r["t"], r["f"])
    return JsonResponse({"code": code, "days": DAYS,
                         "hours": list(range(24)), "matrix": matrix,
                         "window_days": WINDOW_DAYS})



def page_not_found(request, exception):
    return HttpResponseNotFound("<h1>Страница не найдена</h1>") #обработчик 404

@require_POST
@sensitive_variables("data", "password")
def login(request):
    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return JsonResponse({"error": "Некорректные данные"}, status=400)

    if not isinstance(data, dict):
        return JsonResponse({"error": "Некорректные данные"}, status=400)

    email = data.get("email", "")
    password = data.get("password", "")

    if not isinstance(email, str) or not isinstance(password, str):
        return JsonResponse({"error": "Некорректные данные"}, status=400)

    email = email.strip().lower()
    if not email or len(email) > 254:
        return JsonResponse({"error": "Неверная почта или пароль"}, status=401)
    blocked = rate_limit("login_account", f"api:{email}")
    if blocked is not None:
        return blocked

    user_model = get_user_model()
    user = user_model.objects.filter(email__iexact=email).first()

    if user is None:
        return JsonResponse(
            {"error": "Неверная почта или пароль"},
            status=401
        )

    user = authenticate(request, username=user.username, password=password)

    if user is None:
        return JsonResponse(
            {"error": "Неверная почта или пароль"},
            status=401
        )

    auth_login(request, user)

    profile = profile_of(user)

    return JsonResponse({
        "id": user.id,
        "name": user.first_name,
        "surname": user.last_name,
        "patronymic": profile.patronymic,
        "phone": profile.phone,
        "email": user.email,
        **identity_status(profile),
        "owner": owner_payload(profile)
    })

@require_POST
def logout(request):
    auth_logout(request)
    return JsonResponse({}, status=204)

@require_GET
def me(request):
    if not request.user.is_authenticated:
        return JsonResponse(
            {"error": "Пользователь не авторизован"},
            status=401
        )

    user = request.user
    profile = profile_of(user)

    return JsonResponse({
        "id": user.id,
        "name": user.first_name,
        "surname": user.last_name,
        "patronymic": profile.patronymic,
        "phone": profile.phone,
        "email": user.email,
        **identity_status(profile),
        "owner": owner_payload(profile)
    })

@require_http_methods(["GET", "PUT"])
def owner_detail(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Войдите в аккаунт"}, status=401)

    profile = profile_of(request.user)

    if request.method == "GET":
        return JsonResponse(owner_payload(profile))

    try:
        data = json.loads(request.body)
    except (json.JSONDecodeError, UnicodeDecodeError):
        return JsonResponse({"error": "Некорректный JSON"}, status=400)

    if not isinstance(data, dict):
        return JsonResponse({"error": "Некорректные данные"}, status=400)

    is_owner = data.get("is_owner")
    parking = data.get("parking")
    addr = data.get("addr", "")
    place = data.get("place", "")

    if not isinstance(is_owner, bool):
        return JsonResponse({"error": "Некорректное значение is_owner"}, status=400)

    if parking not in ("s1", "s2", "s3", "s4", "s5", "other"):
        return JsonResponse({"error": "Некорректный тип парковки"}, status=400)

    if not all(isinstance(value, str) for value in (addr, place)):
        return JsonResponse({"error": "Адрес и описание должны быть строками"}, status=400)

    addr, place = addr.strip(), place.strip()
    if len(addr) > 255 or len(place) > 100:
        return JsonResponse({"error": "Адрес или номер места слишком длинный"}, status=400)

    spot_code = data.get("spot_id")
    if spot_code is not None and (not isinstance(spot_code, str) or len(spot_code) > 50):
        return JsonResponse({"error": "Некорректный идентификатор места"}, status=400)

    # Existing clients may omit the field when saving the same address.
    spot = None
    if is_owner and "spot_id" not in data and (parking, place) == (profile.parking, profile.place):
        spot = profile.owner_spot
    elif is_owner and spot_code:
        spot = ParkingSpot.objects.filter(
            code=spot_code, dataset=DATASET, is_active=True, zone__street_id=parking,
        ).first()
        if spot is None or not place.isascii() or not place.isdecimal() or spot.display_number != int(place):
            return JsonResponse({"error": "Выбранное место не совпадает с улицей и номером"}, status=400)

    changed_place = (parking, addr, place, getattr(spot, "pk", None)) != (
        profile.parking, profile.addr, profile.place, profile.owner_spot_id,
    )
    profile.is_owner = is_owner
    profile.parking = parking
    profile.addr = addr
    profile.place = place
    profile.owner_spot = spot

    fields = ["is_owner", "parking", "addr", "place", "owner_spot"]
    if not is_owner or changed_place or profile.owner_status == "none":
        profile.owner_status = "draft" if is_owner else "none"
        profile.owner_submitted_at = None
        profile.reject_reason = ""
        fields += ["owner_status", "owner_submitted_at", "reject_reason"]

    profile.save(update_fields=fields)

    return JsonResponse(owner_payload(profile))


OWNER_FILE_EXTENSIONS = {
    ".pdf", ".jpg", ".jpeg", ".png", ".heic", ".webp"
}


def validate_owner_file(uploaded_file):
    extension = os.path.splitext(uploaded_file.name)[1].lower()

    if extension not in OWNER_FILE_EXTENSIONS:
        return "Недопустимый формат файла"

    if uploaded_file.size > settings.MESTO_MAX_DOCUMENT_SIZE:
        return "Размер файла не должен превышать 10 МБ"

    header = uploaded_file.read(16)
    uploaded_file.seek(0)

    is_valid = (
        (extension == ".pdf" and header.startswith(b"%PDF-"))
        or (extension in (".jpg", ".jpeg") and header.startswith(b"\xff\xd8\xff"))
        or (extension == ".png" and header.startswith(b"\x89PNG\r\n\x1a\n"))
        or (
            extension == ".webp"
            and header.startswith(b"RIFF")
            and header[8:12] == b"WEBP"
        )
        or (
            extension == ".heic"
            and header[4:8] == b"ftyp"
            and header[8:12] in (b"heic", b"heix", b"hevc", b"hevx", b"mif1")
        )
    )

    if not is_valid:
        return "Содержимое файла не соответствует его формату"

    return None


@require_POST
@sensitive_variables()
@transaction.atomic
def owner_document_upload(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Войдите в аккаунт"}, status=401)

    kind = request.POST.get("kind")
    uploaded_file = request.FILES.get("file")

    if kind not in ("title", "tp", "other"):
        return JsonResponse({"error": "Неизвестный тип документа"}, status=400)

    if not uploaded_file:
        return JsonResponse({"error": "Выберите файл"}, status=400)

    error = validate_owner_file(uploaded_file)

    if error:
        return JsonResponse({"error": error}, status=400)

    try:
        ciphertext = encrypt_document(uploaded_file.read())
    except IdentityUnavailable:
        return JsonResponse({"error": "Хранилище документов недоступно"}, status=503)

    profiles = UserProfile.objects.filter(user=request.user, is_owner=True)
    if not profiles.update(owner_status="draft", owner_submitted_at=None, reject_reason=""):
        return JsonResponse({"error": "Сначала включите режим владельца"}, status=400)
    old_path = OwnerDocument.objects.filter(user=request.user, kind=kind).values_list("file", flat=True).first()
    document, _ = OwnerDocument.objects.update_or_create(
        user=request.user, kind=kind, defaults={
            "file": "",
            "name": os.path.basename(uploaded_file.name.replace("\\", "/"))[:255],
            "size": uploaded_file.size,
            "uploaded_at": timezone.now(),
        },
    )
    OwnerDocumentContent.objects.update_or_create(document=document, defaults={"ciphertext": ciphertext})
    queue_legacy_file(old_path)

    return JsonResponse({
        "id": document.id,
        "kind": document.kind,
        "name": document.name,
        "size": document.size,
    }, status=201)


@require_http_methods(["DELETE"])
@transaction.atomic
def owner_document_delete(request, document_id):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Войдите в аккаунт"}, status=401)

    if document_id > 2**63 - 1:
        return HttpResponseNotFound()
    profiles = UserProfile.objects.filter(user=request.user)
    profiles.update(owner_status=F("owner_status"))
    document = get_object_or_404(OwnerDocument, pk=document_id, user=request.user)
    document.delete()
    profiles.filter(owner_status__in=("pending", "verified", "rejected")).update(
        owner_status="draft", owner_submitted_at=None, reject_reason="",
    )

    return HttpResponse(status=204)


@require_POST
@transaction.atomic
def owner_submit(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Войдите в аккаунт"}, status=401)

    profiles = UserProfile.objects.filter(user=request.user, is_owner=True)
    if not profiles.update(owner_status=F("owner_status")):
        return JsonResponse({"error": "Сначала включите режим владельца"}, status=400)
    profile = profiles.get()

    if not profile.place.strip():
        return JsonResponse({"error": "Укажите описание парковочного места"}, status=400)

    documents = request.user.owner_documents.all()
    cutoff = retention_cutoff()
    if cutoff is not None:
        documents = documents.filter(uploaded_at__gt=cutoff)
    if settings.MESTO_PILOT:
        documents = documents.filter(ownerdocumentcontent__isnull=False)
    document_kinds = set(documents.values_list("kind", flat=True))

    if not {"title", "tp"}.issubset(document_kinds):
        return JsonResponse(
            {"error": "Загрузите документ на право владения и технический паспорт"},
            status=400
        )

    profile.owner_status = "pending"
    profile.owner_submitted_at = timezone.now()
    profile.reject_reason = ""

    profile.save(update_fields=[
        "owner_status",
        "owner_submitted_at",
        "reject_reason",
    ])

    return JsonResponse(owner_payload(profile))



@staff_member_required
@require_GET
@sensitive_variables()
def owner_document_file(request, document_id):
    if not request.user.has_perm("main.view_ownerdocument"):
        return HttpResponseForbidden("Нет доступа к документам владельцев")

    if document_id > 2**63 - 1:
        return HttpResponseNotFound()
    documents = OwnerDocument.objects.all()
    cutoff = retention_cutoff()
    if cutoff is not None:
        documents = documents.filter(uploaded_at__gt=cutoff)
    document = get_object_or_404(documents, pk=document_id)
    ciphertext = OwnerDocumentContent.objects.filter(document=document).values_list("ciphertext", flat=True).first()

    try:
        if ciphertext is not None:
            file = BytesIO(decrypt_document(ciphertext))
        elif document.file and not settings.MESTO_PILOT:
            file = document.file.open("rb")
        else:
            return HttpResponseNotFound("Файл не найден")
    except IdentityUnavailable:
        return HttpResponse("Хранилище документов недоступно", status=503)
    except (FileNotFoundError, OSError):
        return HttpResponseNotFound("Файл не найден")

    response = FileResponse(
        file,
        as_attachment=True,
        filename=document.name,
        content_type="application/octet-stream",
    )
    response["X-Content-Type-Options"] = "nosniff"
    response["Cache-Control"] = "private, no-store"
    return response


log = logging.getLogger(__name__)
MAX_SIGNATURE_CHARS = 400_000           # ~300 КБ картинки в base64


def signature_png(signature):
    prefix = "data:image/png;base64,"
    if not isinstance(signature, str) or not signature.startswith(prefix) or len(signature) > MAX_SIGNATURE_CHARS:
        return None
    try:
        png = base64.b64decode(signature[len(prefix):], validate=True)
    except (binascii.Error, ValueError):
        return None
    return png if png.startswith(b"\x89PNG") else None


@require_POST
def contract_copy(request):
    """Сохранить и отправить копию договора по подтверждённой брони арендатора."""
    if settings.MESTO_PILOT and not settings.MESTO_PILOT_EMAIL:
        return HttpResponseNotFound()
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Войдите в аккаунт"}, status=401)
    try:
        data = json.loads(request.body)
        booking_ref = str(data["booking_ref"])
        if not booking_ref.isascii() or not booking_ref.isdecimal() or len(booking_ref) > 19:
            raise ValueError
        booking_id = int(booking_ref)
        if not 0 < booking_id <= 2**63 - 1:
            raise ValueError
    except (ValueError, KeyError, TypeError):
        return JsonResponse({"error": "Укажите номер серверной брони"}, status=400)

    owned = RentalBooking.objects.filter(pk=booking_id, renter=request.user)
    booking_ref = str(booking_id)
    with transaction.atomic():
        # Сериализуем сохранение копий для этой брони, в том числе в SQLite.
        confirmed = owned.filter(status="confirmed")
        if not confirmed.update(status=F("status")):
            if not owned.exists():
                return JsonResponse({"error": "Бронь не найдена"}, status=404)
            return JsonResponse({"error": "Владелец ещё не подтвердил бронь"}, status=409)
        existing = ContractCopy.objects.filter(booking_id=booking_id).first()
        if existing:
            return JsonResponse({"ok": True, "id": existing.id, "emailed": bool(existing.emailed_to)})
        booking = confirmed.select_related("listing__spot", "listing__owner").get()
        listing = booking.listing
        title = "Место с зарядкой" if listing.ev else "Место во дворе"
        place = str(listing.spot.display_number or listing.spot.code)
        owner = listing.owner.get_full_name()
        start = timezone.localtime(booking.starts_at)
        end = timezone.localtime(booking.ends_at)
        when_text = f"{start:%d.%m.%Y %H:%M} — {end:%d.%m.%Y %H:%M}"
        total = booking.total
        png = signature_png(booking.signature)
        if png is None:
            return JsonResponse({"error": "Подпись брони недоступна"}, status=409)
        copy = ContractCopy.objects.create(
            booking=booking, booking_ref=booking_ref, user=request.user, title=title, place=place, owner_name=owner,
            when_text=when_text, total=total, signature=booking.signature,
        )

    recipients = [request.user.email] if request.user.email else []
    sent = False
    if recipients and settings.EMAIL_BACKEND != "django.core.mail.backends.console.EmailBackend":
        name = (request.user.get_full_name() or request.user.email).strip()
        body = (
            "Договор аренды парковочного места принят в приложении «Место есть».\n\n"
            f"Место: {title}" + (f", № {place}" if place else "") + "\n"
            f"Владелец: {owner or 'не указан'}\n"
            f"Пользователь: {name}\n"
            f"Срок: {when_text or 'не указан'}\n"
            f"Цена: {'бесплатно' if not total else str(total) + ' Br'}\n\n"
            "Подпись пользователя во вложении (podpis.png)."
        )
        mail = EmailMessage(subject=f"Договор аренды места: {title}", body=body,
                            from_email=getattr(settings, "DEFAULT_FROM_EMAIL", None), to=recipients)
        mail.attach("podpis.png", png, "image/png")
        try:
            mail.send(fail_silently=False)
            sent = True
            copy.emailed_to = recipients
            copy.save(update_fields=["emailed_to"])
        except Exception:                       # письмо не ушло: договор и подпись всё равно сохранены
            log.exception("contract copy email failed for %s", booking_ref)
    return JsonResponse({"ok": True, "id": copy.id, "emailed": sent}, status=201)
