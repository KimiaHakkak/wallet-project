"""Financial writes use one SQL transaction and the same per-wallet lock."""
import re
from decimal import Decimal
from uuid import UUID
from django.conf import settings
from django.db import connection, transaction
from django.db.models import Sum, Case, When, F, DecimalField, Q
from django.utils import timezone
from .models import Wallet, Merchant, WalletTransaction, PaymentAttempt


class WalletError(Exception):
    def __init__(self, message, status=400):
        self.message = message
        self.status = status
        super().__init__(message)


def parse_amount(value):
    # Decimal strings keep money exact across JSON and JavaScript.
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{1,17}", value):
        raise WalletError("Enter a positive whole number of rials.")
    amount = Decimal(value)
    if amount <= 0:
        raise WalletError("Amount must be greater than zero.")
    return amount


def debt_for(wallet):
    return WalletTransaction.objects.filter(wallet=wallet).aggregate(
        total=Sum(Case(When(type="PURCHASE", then=F("amount")),
                       default=-F("amount"), output_field=DecimalField(max_digits=19, decimal_places=2)))
    )["total"] or Decimal(0)


def lock_wallet(user):
    # All spending and repayment paths acquire this lock BEFORE reading debt.
    with connection.cursor() as cursor:
        cursor.execute("SELECT id FROM dbo.wallet WITH (UPDLOCK, HOLDLOCK) WHERE user_id = %s", [user.pk])
        row = cursor.fetchone()
    if not row:
        raise WalletError("This account has no wallet.", 404)
    return Wallet.objects.get(pk=row[0])


def create_demo_wallet(user):
    if not settings.DEMO_MODE:
        raise WalletError("Demo registration is disabled.", 403)
    return Wallet.objects.create(user=user, credit_limit=0)


@transaction.atomic
def post_transaction(user, kind, payload):
    if not settings.DEMO_MODE:
        raise WalletError("Simulated transactions are disabled.", 403)
    amount = parse_amount(payload.get("amount"))
    try:
        key = UUID(str(payload.get("idempotency_key")))
    except (ValueError, TypeError, AttributeError):
        raise WalletError("A valid idempotency key is required.")
    merchant_id = None
    if kind == "PURCHASE":
        raw_id = payload.get("merchant_id")
        if isinstance(raw_id, bool) or not isinstance(raw_id, (str, int)) or not str(raw_id).isdigit():
            raise WalletError("Choose a merchant.")
        merchant_id = int(raw_id)
        if not 0 < merchant_id < 2**63:
            raise WalletError("Choose a valid merchant.")

    wallet = lock_wallet(user)
    existing = WalletTransaction.objects.filter(idempotency_key=key).first()
    if existing:
        if (existing.wallet_id != wallet.pk or existing.type != kind or
                existing.amount != amount or existing.merchant_id != merchant_id):
            raise WalletError("This request key was already used for a different transaction.", 409)
        return existing, False
    if wallet.status == "CLOSED" or (kind == "PURCHASE" and wallet.status != "ACTIVE"):
        raise WalletError("This wallet does not allow that action.", 409)

    debt = debt_for(wallet)
    if kind == "PURCHASE":
        if not Merchant.objects.filter(pk=merchant_id, is_active=True).exists():
            raise WalletError("This merchant is unavailable.")
        if amount > wallet.credit_limit - debt:
            raise WalletError("This purchase exceeds your available credit.")
        entry = WalletTransaction.objects.create(wallet=wallet, merchant_id=merchant_id,
            idempotency_key=key, type=kind, amount=amount)
    elif kind == "REPAYMENT":
        if amount > debt:
            raise WalletError("Repayment cannot exceed your outstanding debt.")
        now = timezone.now()
        payment = PaymentAttempt.objects.create(wallet=wallet, request_key=key, amount=amount,
            provider_reference=str(key), status="SUCCEEDED", created_at=now, completed_at=now)
        entry = WalletTransaction.objects.create(wallet=wallet, payment_attempt=payment,
            idempotency_key=key, type=kind, amount=amount)
    else:
        raise WalletError("Unsupported transaction.")
    return entry, True


def serialize_entry(entry):
    return {"id": str(entry.pk), "type": entry.type, "amount": str(entry.amount),
            "merchant": entry.merchant.name if entry.merchant_id else None,
            "posted_at": entry.posted_at.isoformat()}


@transaction.atomic
def dashboard(user):
    wallet = lock_wallet(user)
    debt = debt_for(wallet)
    entries = WalletTransaction.objects.filter(wallet=wallet).select_related("merchant").order_by("-posted_at", "-id")[:50]
    return {"wallet": {"currency": wallet.currency, "status": wallet.status,
                      "credit_limit": str(wallet.credit_limit), "outstanding_debt": str(debt),
                      "available_credit": str(wallet.credit_limit - debt)},
            "transactions": [serialize_entry(entry) for entry in entries],
            "merchants": [{"id": str(m.pk), "name": m.name} for m in Merchant.objects.filter(is_active=True).order_by("name")]}


@transaction.atomic
def refund_purchase(user, payload):
    if not settings.DEMO_MODE:
        raise WalletError("Simulated transactions are disabled.", 403)
    amount = parse_amount(payload.get("amount"))
    try:
        key = UUID(str(payload.get("idempotency_key")))
        original_id = str(payload.get("original_transaction_id"))
        if not re.fullmatch(r"[0-9]{1,19}", original_id) or not 0 < int(original_id) < 2**63:
            raise ValueError
    except (ValueError, TypeError):
        raise WalletError("Choose a valid purchase and request key.")
    wallet = lock_wallet(user)
    original = WalletTransaction.objects.filter(pk=int(original_id), wallet=wallet, type="PURCHASE").first()
    if not original:
        raise WalletError("Purchase not found.", 404)
    existing = WalletTransaction.objects.filter(idempotency_key=key).first()
    if existing:
        if (existing.wallet_id != wallet.pk or existing.type != "REFUND" or
                existing.original_transaction_id != original.pk or existing.amount != amount):
            raise WalletError("This request key was already used for a different transaction.", 409)
        return existing, False
    if wallet.status == "CLOSED":
        raise WalletError("This wallet does not allow that action.", 409)
    refunded = WalletTransaction.objects.filter(original_transaction=original, type="REFUND").aggregate(total=Sum("amount"))["total"] or Decimal(0)
    if amount > original.amount - refunded:
        raise WalletError("Refund exceeds the remaining purchase amount.")
    if amount > debt_for(wallet):
        raise WalletError("Refund cannot exceed outstanding debt in this demo.")
    entry = WalletTransaction.objects.create(wallet=wallet, merchant_id=original.merchant_id,
        original_transaction=original, idempotency_key=key, type="REFUND", amount=amount)
    return entry, True


@transaction.atomic
def transaction_history(user, params):
    wallet = lock_wallet(user)
    kind = params.get("type", "")
    query = params.get("q", "").strip()
    raw_page = params.get("page", "1")
    if kind not in ("", "PURCHASE", "REPAYMENT", "REFUND"):
        raise WalletError("Invalid transaction filter.")
    if len(query) > 100 or not re.fullmatch(r"[0-9]{1,6}", raw_page) or int(raw_page) < 1:
        raise WalletError("Invalid search or page.")
    entries = WalletTransaction.objects.filter(wallet=wallet).select_related("merchant")
    if kind:
        entries = entries.filter(type=kind)
    if query:
        # Localized names of the three demo fixtures remain searchable in Persian.
        aliases = {"DEMO-BOOKS": "کتاب‌فروشی دانشگاه", "DEMO-CAFE": "کافه دانشگاه", "DEMO-TECH": "فروشگاه فناوری"}
        # Match the Persian names shown by React even with Arabic keyboard variants.
        def normalized(value):
            return re.sub(r"[\s\u200c\u200d]", "", value.translate(str.maketrans("كي", "کی"))).casefold()

        needle = normalized(query)
        codes = [code for code, label in aliases.items() if needle and needle in normalized(label)]
        labels = {"PURCHASE": "خرید", "REPAYMENT": "بازپرداخت آزمایشی", "REFUND": "بازگشت وجه"}
        kinds = [key for key, label in labels.items()
                 if needle and (needle in normalized(label) or needle in key.casefold())]
        matches = Q(merchant__name__icontains=query) | Q(merchant__code__in=codes) | Q(type__in=kinds)
        digits = re.sub(r"[,٬]", "", query)
        if re.fullmatch(r"\d{1,17}", digits):
            matches |= Q(amount=Decimal(digits))
        entries = entries.filter(matches)
    total = entries.count()
    pages = max(1, (total + 19) // 20)
    page = min(int(raw_page), pages)
    entries = list(entries.order_by("-posted_at", "-id")[(page - 1) * 20:page * 20])
    refunds = dict(WalletTransaction.objects.filter(wallet=wallet, type="REFUND",
        original_transaction_id__in=[e.pk for e in entries if e.type == "PURCHASE"])
        .values("original_transaction_id").annotate(total=Sum("amount")).values_list("original_transaction_id", "total"))
    result = []
    for entry in entries:
        item = serialize_entry(entry)
        if entry.type == "PURCHASE":
            item["remaining_refundable"] = str(entry.amount - refunds.get(entry.pk, Decimal(0)))
        result.append(item)
    return {"transactions": result, "page": page, "pages": pages, "total": total}
