"""Local university demo settings. SQL Server remains the source of truth."""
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
DEMO_CREDIT_LIMIT = 5000000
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
