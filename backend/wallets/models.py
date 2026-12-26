"""Existing wallet tables are SQL-owned; workflow tables use Django migrations."""
from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.db import models
from django.utils import timezone
from .fields import SQLServerUUIDField


class UserManager(BaseUserManager):
    def create_user(self, username, email, password=None, **extra):
        user = self.model(username=username, email=self.normalize_email(email), **extra)
        user.set_password(password)
        user.save(using=self._db)
        return user


class User(AbstractBaseUser):
    username = models.CharField(max_length=150, unique=True)
    email = models.EmailField(max_length=254, unique=True)
    first_name = models.CharField(max_length=150, blank=True, default="")
    last_name = models.CharField(max_length=150, blank=True, default="")
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    is_superuser = models.BooleanField(default=False)
    date_joined = models.DateTimeField(default=timezone.now)
    objects = UserManager()
    USERNAME_FIELD = "username"
    REQUIRED_FIELDS = ["email"]

    class Meta:
        db_table = "app_user"
        managed = False


class Wallet(models.Model):
    user = models.OneToOneField(User, on_delete=models.PROTECT)
    credit_limit = models.DecimalField(max_digits=19, decimal_places=2, default=0)
    currency = models.CharField(max_length=3, default="IRR")
    status = models.CharField(max_length=10, default="ACTIVE")
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "wallet"
        managed = False


class Merchant(models.Model):
    code = models.CharField(max_length=50, unique=True)
    name = models.CharField(max_length=200)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "merchant"
        managed = False


class PaymentAttempt(models.Model):
    wallet = models.ForeignKey(Wallet, on_delete=models.PROTECT)
    request_key = SQLServerUUIDField(unique=True)
    provider = models.CharField(max_length=50, default="SIMULATOR")
    provider_reference = models.CharField(max_length=150, null=True)
    amount = models.DecimalField(max_digits=19, decimal_places=2)
    status = models.CharField(max_length=12, default="PENDING")
    created_at = models.DateTimeField(default=timezone.now)
    completed_at = models.DateTimeField(null=True)

    class Meta:
        db_table = "payment_attempt"
        managed = False


class WalletTransaction(models.Model):
    wallet = models.ForeignKey(Wallet, on_delete=models.PROTECT)
    merchant = models.ForeignKey(Merchant, on_delete=models.PROTECT, null=True)
    original_transaction = models.ForeignKey("self", on_delete=models.PROTECT, null=True)
    payment_attempt = models.ForeignKey(PaymentAttempt, on_delete=models.PROTECT, null=True)
    idempotency_key = SQLServerUUIDField(unique=True)
    type = models.CharField(max_length=10)
    amount = models.DecimalField(max_digits=19, decimal_places=2)
    posted_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "wallet_transaction"
        managed = False


class CreditLimitChange(models.Model):
    wallet = models.ForeignKey(Wallet, on_delete=models.PROTECT)
    changed_by = models.ForeignKey(User, on_delete=models.PROTECT)
    old_limit = models.DecimalField(max_digits=19, decimal_places=2)
    new_limit = models.DecimalField(max_digits=19, decimal_places=2)
    reason = models.CharField(max_length=500)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "credit_limit_change"
        managed = False


class CreditRequest(models.Model):
    revision = models.IntegerField(default=0)
    wallet = models.ForeignKey(Wallet, on_delete=models.PROTECT)
    idempotency_key = SQLServerUUIDField(unique=True)
    requested_limit = models.DecimalField(max_digits=19, decimal_places=2)
    reason = models.CharField(max_length=500)
    status = models.CharField(max_length=10, default="PENDING")
    created_at = models.DateTimeField(default=timezone.now)
    reviewed_by = models.ForeignKey(User, on_delete=models.PROTECT, null=True)
    reviewed_at = models.DateTimeField(null=True)
    decision_reason = models.CharField(max_length=500, default="")

    class Meta:
        db_table = "credit_request"


class WalletStatusChange(models.Model):
    wallet = models.ForeignKey(Wallet, on_delete=models.PROTECT)
    changed_by = models.ForeignKey(User, on_delete=models.PROTECT)
    old_status = models.CharField(max_length=10)
    new_status = models.CharField(max_length=10)
    reason = models.CharField(max_length=500)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "wallet_status_change"
