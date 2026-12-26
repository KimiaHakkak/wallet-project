"""Local university demo settings. SQL Server remains the source of truth."""
import json
import os
from pathlib import Path
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent
DEBUG = os.getenv("DJANGO_DEBUG", "1") == "1"
SECRET_KEY = os.getenv("DJANGO_SECRET_KEY")
if not SECRET_KEY:
    secret_file = BASE_DIR / ".django-secret"
    if not DEBUG or not secret_file.exists():
        raise ImproperlyConfigured("Set DJANGO_SECRET_KEY or create backend/.django-secret for local development.")
    SECRET_KEY = secret_file.read_text().strip()
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "[::1]"]
DEMO_MODE = DEBUG and os.getenv("WALLET_DEMO_MODE", "1") == "1"
INSTALLED_APPS = [
    "django.contrib.auth", "django.contrib.contenttypes",
    "django.contrib.sessions", "wallets",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
]
ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
AUTH_USER_MODEL = "wallets.User"
DATABASES = {"default": {
    "ENGINE": "mssql",
    "NAME": os.getenv("DB_NAME", "CreditWallet"),
    "HOST": os.getenv("DB_HOST", "MIA-LAPTOP"),
    "OPTIONS": {
        "driver": os.getenv("DB_DRIVER", "ODBC Driver 17 for SQL Server"),
        "extra_params": "TrustServerCertificate=yes",
        "connection_timeout": 10,
        "connection_retries": 0,
        "return_rows_bulk_insert": False,
    },
}}
# Omitted USER/PASSWORD select Windows integrated authentication.
DATABASE_CONNECTION_POOLING = False
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG
CSRF_FAILURE_VIEW = "wallets.views.csrf_failure"
LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# The reset email must point to the React app, independent of the request Host.
WALLET_ORIGIN = os.getenv("WALLET_ORIGIN", "http://127.0.0.1:5173").rstrip("/")
PASSWORD_RESET_TIMEOUT = 30 * 60
# Local Gmail configuration lives outside the repository. Explicit SMTP settings take precedence.
WALLET_MAIL_FILE = Path(os.getenv("LOCALAPPDATA") or Path.home()) / "CreditWallet" / "gmail.json"
gmail = {}
if DEMO_MODE and not os.getenv("EMAIL_HOST") and WALLET_MAIL_FILE.is_file():
    gmail = json.loads(WALLET_MAIL_FILE.read_text(encoding="utf-8"))
EMAIL_HOST = os.getenv("EMAIL_HOST", "smtp.gmail.com" if gmail.get("password") else "")
EMAIL_BACKEND = ("django.core.mail.backends.console.EmailBackend" if DEMO_MODE and not EMAIL_HOST
                 else "django.core.mail.backends.smtp.EmailBackend")
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "587"))
EMAIL_USE_TLS = True
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", gmail.get("sender", ""))
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", gmail.get("password", ""))
DEFAULT_FROM_EMAIL = os.getenv("DEFAULT_FROM_EMAIL", EMAIL_HOST_USER or "wallet@localhost")
EMAIL_TIMEOUT = 10
