import json
import logging
from datetime import date
from functools import wraps
from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.validators import UnicodeUsernameValidator
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import connection, IntegrityError, OperationalError, transaction
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.http import require_GET, require_POST
from .models import User, Wallet
from .credit_services import staff_only
from .services import WalletError, create_demo_wallet, dashboard, post_transaction, serialize_entry, refund_purchase, transaction_history

logger = logging.getLogger(__name__)


def csrf_failure(request, reason=""):
    return JsonResponse({"error": "Your session token expired. Refresh the page and try again."}, status=403)


def endpoint(auth_required=True):
    def decorate(view):
        @wraps(view)
        def wrapped(request, *args, **kwargs):
            if auth_required and not request.user.is_authenticated:
                return JsonResponse({"error": "Please sign in."}, status=401)
            try:
                return view(request, *args, **kwargs)
            except WalletError as exc:
                return JsonResponse({"error": exc.message}, status=exc.status)
            except ValidationError as exc:
                return JsonResponse({"error": " ".join(exc.messages)}, status=400)
            except IntegrityError:
                return JsonResponse({"error": "This account or request already exists. Use different account details, or retry the same transaction."}, status=409)
            except OperationalError:
                logger.exception("Database operation failed")
                return JsonResponse({"error": "The database is temporarily unavailable. Please retry."}, status=503)
        return wrapped
    return decorate


def body(request):
    if request.content_type != "application/json":
        raise WalletError("Send a JSON request.", 415)
    try:
        value = json.loads(request.body)
    except (ValueError, UnicodeDecodeError):
        raise WalletError("Invalid JSON.")
    if not isinstance(value, dict):
        raise WalletError("Expected a JSON object.")
    return value


def text_field(data, key, maximum, strip=True):
    value = data.get(key)
    if not isinstance(value, str) or not value or len(value) > maximum:
        raise WalletError(f"Enter a valid {key} (up to {maximum} characters).")
    return value.strip() if strip else value


def session_data(request):
    return {"user": {"username": request.user.username, "is_staff": request.user.is_staff} if request.user.is_authenticated else None,
            "csrfToken": get_token(request), "demo": settings.DEMO_MODE}


@require_GET
@endpoint(False)
def session(request):
    return JsonResponse(session_data(request))


@require_POST
@endpoint(False)
def register(request):
    if not settings.DEMO_MODE:
        raise WalletError("Demo registration is disabled.", 403)
    data = body(request)
    username = text_field(data, "username", 150)
    email = text_field(data, "email", 254)
    password = text_field(data, "password", 128, strip=False)
    UnicodeUsernameValidator()(username)
    validate_email(email)
    candidate = User(username=username, email=email)
    validate_password(password, candidate)
    with transaction.atomic():
        user = User.objects.create_user(username, email, password)
        create_demo_wallet(user)
    login(request, user, backend="django.contrib.auth.backends.ModelBackend")
    return JsonResponse(session_data(request), status=201)


@require_POST
@endpoint(False)
def sign_in(request):
    data = body(request)
    user = authenticate(request, username=text_field(data, "username", 150),
                        password=text_field(data, "password", 128, strip=False))
    if user is None:
        raise WalletError("Incorrect username or password.", 401)
    login(request, user)
    return JsonResponse(session_data(request))


@require_POST
@endpoint()
def sign_out(request):
    logout(request)
    return JsonResponse(session_data(request))


@require_GET
@endpoint()
def summary(request):
    return JsonResponse(dashboard(request.user))


@require_POST
@endpoint()
def purchase(request):
    entry, created = post_transaction(request.user, "PURCHASE", body(request))
    return JsonResponse({"transaction": serialize_entry(entry)}, status=201 if created else 200)


@require_POST
@endpoint()
def repay(request):
    entry, created = post_transaction(request.user, "REPAYMENT", body(request))
    return JsonResponse({"transaction": serialize_entry(entry)}, status=201 if created else 200)


@require_POST
@endpoint()
def refund(request):
    entry, created = refund_purchase(request.user, body(request))
    return JsonResponse({"transaction": serialize_entry(entry)}, status=201 if created else 200)


@require_GET
@endpoint()
def history(request):
    return JsonResponse(transaction_history(request.user, request.GET))

@require_GET
@endpoint()
def statement(request):
    try:
        start = date.fromisoformat(request.GET.get("start", ""))
        end = date.fromisoformat(request.GET.get("end", ""))
    except ValueError:
        raise WalletError("Choose a valid date range.")
    if not date(1900, 1, 1) <= start <= end < date.max or (end - start).days > 365:
        raise WalletError("Choose a date range of 1 to 366 days.")

    owner_id = request.user.pk
    target = request.GET.get("user_id")
    if target is not None:
        staff_only(request.user)
        if not (target.isascii() and target.isdigit() and len(target) <= 19
                and 0 < int(target) < 2**63):
            raise WalletError("Invalid user.")
        owner_id = int(target)
        if not Wallet.objects.filter(user_id=owner_id).exists():
            raise WalletError("Wallet not found.", 404)

    with connection.cursor() as cursor:
        cursor.execute("EXEC dbo.WalletStatement %s, %s, %s", [owner_id, start, end])
        days = [
            {"date": day.isoformat(), "purchases": str(spent),
             "repayments": str(paid), "refunds": str(refunded)}
            for day, spent, paid, refunded in cursor.fetchall()
        ]
    data = {"days": days}
    if request.user.is_active and request.user.is_staff:
        accounts = Wallet.objects.exclude(user_id=request.user.pk).order_by("user__username")
        data["accounts"] = [
            {"id": str(pk), "username": name}
            for pk, name in accounts.values_list("user_id", "user__username")
        ]
    response = JsonResponse(data)
    response["Cache-Control"] = "private, no-store"
    return response
