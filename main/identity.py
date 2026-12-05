import json
import os
import re

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.debug import sensitive_variables
from django.views.decorators.http import require_http_methods

from .models import UserProfile


PID_PATTERN = re.compile(r"[0-9]{7}[A-Z][0-9]{3}[A-Z]{2}[0-9]")


class IdentityUnavailable(Exception):
    pass


def cipher(keyring="MESTO_IDENTITY_KEYS"):
    keys = [key.strip() for key in os.environ.get(keyring, "").split(",") if key.strip()]
    try:
        if not keys:
            raise ValueError
        return MultiFernet([Fernet(key) for key in keys])
    except ValueError:
        raise IdentityUnavailable from None


@sensitive_variables("value")
def encrypt(value):
    return cipher().encrypt(value.encode("utf-8")).decode("ascii")


def decrypt(value):
    try:
        return cipher().decrypt(value.encode("ascii")).decode("utf-8")
    except (InvalidToken, UnicodeError):
        raise IdentityUnavailable from None


def identity_status(profile):
    saved = bool(profile and profile.identity_ciphertext)
    return {
        "passport_set": saved,
        "identity_verified": False,
        "pid_masked": "•" * 14 if saved else None,
        "passport_masked": None,
    }


@never_cache
@require_http_methods(["GET", "PUT"])
@sensitive_variables()
def identity_detail(request):
    if not request.user.is_authenticated:
        return JsonResponse({"error": "Войдите в аккаунт"}, status=401)
    if request.method == "GET":
        profile = UserProfile.objects.filter(user=request.user).first()
        return JsonResponse(identity_status(profile))
    try:
        payload = json.loads(request.body)
        pid = payload["pid"]
        if not isinstance(pid, str):
            raise ValueError
        pid = pid.strip().upper()
        if not PID_PATTERN.fullmatch(pid):
            raise ValueError
    except (ValueError, KeyError, TypeError):
        return JsonResponse({"error": "Проверьте формат идентификационного номера"}, status=400)

    try:
        encrypted = encrypt(pid)
    except IdentityUnavailable:
        return JsonResponse({"error": "Хранилище идентификационных данных недоступно"}, status=503)
    profile, _ = UserProfile.objects.update_or_create(
        user=request.user, defaults={"identity_ciphertext": encrypted},
    )
    return JsonResponse(identity_status(profile))
