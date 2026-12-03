from datetime import datetime, timezone
from ipaddress import ip_address
from time import time

from django.conf import settings
from django.db.models import F
from django.http import JsonResponse
from django.utils.crypto import salted_hmac

from .models import RateLimitWindow


DOCUMENT_UPLOAD_PATH = "/api/me/owner/documents/"


def rate_limit(scope, subject):
    limit, seconds = settings.MESTO_RATE_LIMITS[scope]
    now = int(time())
    end = now - now % seconds + seconds
    key = salted_hmac("mesto-rate-limit", f"{scope}:{end}:{subject}", algorithm="sha256").hexdigest()
    RateLimitWindow.objects.get_or_create(
        key=key, defaults={"expires_at": datetime.fromtimestamp(end, tz=timezone.utc)},
    )
    if RateLimitWindow.objects.filter(key=key, count__lt=limit).update(count=F("count") + 1):
        return None
    return JsonResponse(
        {"error": "Слишком много попыток. Попробуйте позже."},
        status=429, headers={"Retry-After": str(end - now), "Cache-Control": "no-store"},
    )


def client_ip(request):
    address = request.META.get("REMOTE_ADDR", "")
    if settings.MESTO_TRUST_PROXY:
        address = request.META.get("HTTP_X_REAL_IP", address)
    try:
        return str(ip_address(address))
    except ValueError:
        return "unknown"


class DocumentRequestSizeMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.method == "POST" and request.path_info == DOCUMENT_UPLOAD_PATH:
            try:
                size = int(request.META.get("CONTENT_LENGTH") or "0")
            except ValueError:
                size = 0
            if size <= 0:
                return JsonResponse({"error": "Укажите размер запроса"}, status=411)
            if size > settings.MESTO_MAX_DOCUMENT_REQUEST_SIZE:
                return JsonResponse({"error": "Размер файла не должен превышать 10 МБ"}, status=413)
        return self.get_response(request)


class RequestRateLimitMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def process_view(self, request, view, args, kwargs):
        if request.method != "POST":
            return None
        path = request.path_info
        if path in ("/api/auth/login/", "/admin/login/"):
            blocked = rate_limit("login_ip", client_ip(request))
            if blocked is None and path == "/admin/login/":
                username = request.POST.get("username", "").strip().lower()
                if 0 < len(username) <= 150:
                    blocked = rate_limit("login_account", f"admin:{username}")
            return blocked
        if not request.user.is_authenticated:
            return None
        if path == DOCUMENT_UPLOAD_PATH:
            return rate_limit("document", request.user.pk)
        if path.startswith("/api/spots/") and path.endswith("/status/"):
            return rate_limit("map_mark", request.user.pk)
        return None

    def __call__(self, request):
        return self.get_response(request)
