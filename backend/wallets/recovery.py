"""Email-based recovery for the wallet's unmanaged User model."""
import logging
from hashlib import sha256
from django.conf import settings
from django.contrib.auth import logout
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.cache import cache
from django.core.mail import send_mail
from django.core.validators import validate_email
from django.db import connection, transaction
from django.http import JsonResponse
from django.views.decorators.debug import sensitive_variables
from django.views.decorators.http import require_POST
from .models import User
from .services import WalletError
from .views import body, endpoint, session_data, text_field

logger = logging.getLogger(__name__)


@require_POST
@endpoint(False)
def request_reset(request):
    data = body(request)
    email = text_field(data, "email", 254)
    validate_email(email)
    # Limit repeated mail to the same address, including unknown addresses.
    key = "reset:" + sha256(email.casefold().encode()).hexdigest()
    if cache.add(key, True, timeout=60):
        user = User.objects.filter(email__iexact=email, is_active=True).first()
        if user and user.has_usable_password():
            token = default_token_generator.make_token(user)
            link = f"{settings.WALLET_ORIGIN}/#reset/{user.pk}/{token}"
            if data.get("language") == "fa":
                subject = "بازیابی رمز عبور کیف پول"
                message = "برای تغییر رمز عبور تا ۳۰ دقیقه آینده روی لینک زیر بزنید. اگر درخواست نداده‌اید این پیام را نادیده بگیرید."
            else:
                subject = "Reset your Credit Wallet password"
                message = "Use this link within 30 minutes. If you did not request a reset, ignore this email."
            try:
                send_mail(subject, message + "\n\n" + link, settings.DEFAULT_FROM_EMAIL, [user.email])
            except Exception:
                logger.error("Password reset delivery failed. Check email configuration.")
    return JsonResponse({"ok": True})


@require_POST
@endpoint(False)
@sensitive_variables()
@transaction.atomic
def confirm_reset(request):
    data = body(request)
    uid = data.get("uid")
    token = data.get("token")
    invalid = WalletError("This reset link is invalid or expired. Request a new one.")
    if (not isinstance(uid, str) or not uid.isascii() or not uid.isdigit()
            or len(uid) > 19 or not 0 < int(uid) < 2**63
            or not isinstance(token, str) or len(token) > 100):
        raise invalid
    # Serialize concurrent submissions so only one can use the same link.
    with connection.cursor() as cursor:
        cursor.execute("SELECT id FROM dbo.app_user WITH (UPDLOCK, HOLDLOCK) WHERE id = %s", [int(uid)])
        if not cursor.fetchone():
            raise invalid
    user = User.objects.get(pk=int(uid))
    if not user.is_active or not user.has_usable_password() or not default_token_generator.check_token(user, token):
        raise invalid
    password = text_field(data, "password", 128, strip=False)
    if password != data.get("confirmation"):
        raise WalletError("Passwords do not match.")
    validate_password(password, user)
    user.set_password(password)
    user.save(update_fields=["password"])
    if request.user.is_authenticated:
        logout(request)
    return JsonResponse(session_data(request))
