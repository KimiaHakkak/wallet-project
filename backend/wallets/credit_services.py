"""Credit decisions share the spending lock so limits cannot race with purchases."""
import re
from decimal import Decimal
from uuid import UUID
from django.db import transaction
from django.db.models import Q
from django.core.paginator import Paginator
from django.utils import timezone
from .models import Wallet, CreditRequest, CreditLimitChange, WalletStatusChange
from .services import WalletError, lock_wallet, debt_for, parse_amount


def staff_only(user):
    if not user.is_active or not user.is_staff:
        raise WalletError("Administrator access is required.", 403)


def reason_text(payload):
    value = payload.get("reason")
    if not isinstance(value, str) or not value.strip() or len(value) > 500:
        raise WalletError("Enter a reason (up to 500 characters).")
    return value.strip()


def serialize_request(item):
    return {"id": str(item.pk), "wallet_id": str(item.wallet_id),
            "username": item.wallet.user.username, "requested_limit": str(item.requested_limit), "revision": item.revision,
            "reason": item.reason, "status": item.status, "created_at": item.created_at.isoformat(),
            "decision_reason": item.decision_reason,
            "reviewed_by": item.reviewed_by.username if item.reviewed_by_id else None,
            "reviewed_at": item.reviewed_at.isoformat() if item.reviewed_at else None}


def request_list(user, params):
    entries = CreditRequest.objects.filter(wallet__user=user).select_related("wallet__user", "reviewed_by")
    return page_of(entries.order_by("-id"), params, serialize_request)


def page_of(entries, params, serialize):
    raw = params.get("page", "1")
    if not re.fullmatch(r"[0-9]{1,6}", raw) or int(raw) < 1:
        raise WalletError("Invalid search or page.")
    page = Paginator(entries, 20).get_page(int(raw))
    return {"items": [serialize(item) for item in page], "page": page.number,
            "pages": page.paginator.num_pages, "total": page.paginator.count}


@transaction.atomic
def submit_request(user, payload):
    amount = parse_amount(payload.get("requested_limit"))
    reason = reason_text(payload)
    try:
        key = UUID(str(payload.get("idempotency_key")))
    except (ValueError, TypeError):
        raise WalletError("A valid idempotency key is required.")
    wallet = lock_wallet(user)
    existing = CreditRequest.objects.filter(idempotency_key=key).first()
    if existing:
        if existing.wallet_id != wallet.pk or existing.requested_limit != amount or existing.reason != reason:
            raise WalletError("This request key was already used for a different transaction.", 409)
        return serialize_request(existing), False
    if wallet.status != "ACTIVE":
        raise WalletError("This wallet does not allow that action.", 409)
    if amount <= wallet.credit_limit:
        raise WalletError("Request a total limit greater than your current limit.")
    item = CreditRequest.objects.create(wallet=wallet, requested_limit=amount, reason=reason, idempotency_key=key)
    return serialize_request(item), True


def check_revision(item, payload):
    if payload.get("revision", 0) != item.revision:
        raise WalletError("This request changed. Refresh and try again.", 409)


@transaction.atomic
def update_request(user, request_id, payload):
    wallet = lock_wallet(user)
    if not 0 < request_id < 2**63:
        raise WalletError("Credit request not found.", 404)
    item = CreditRequest.objects.filter(wallet=wallet, pk=request_id).first()
    if not item:
        raise WalletError("Credit request not found.", 404)
    if item.status != "PENDING":
        raise WalletError("This request is no longer pending.", 409)
    check_revision(item, payload)
    action = payload.get("action")
    if action == "cancel":
        item.status = "CANCELLED"
        item.save(update_fields=["status"])
    elif action == "edit":
        if wallet.status != "ACTIVE":
            raise WalletError("This wallet does not allow that action.", 409)
        amount = parse_amount(payload.get("requested_limit"))
        reason = reason_text(payload)
        if amount <= wallet.credit_limit:
            raise WalletError("Request a total limit greater than your current limit.")
        if (amount, reason) != (item.requested_limit, item.reason):
            item.requested_limit, item.reason = amount, reason
            item.revision += 1
            item.save(update_fields=["requested_limit", "reason", "revision"])
    else:
        raise WalletError("Choose a valid wallet action.")
    return serialize_request(item)


def search_term(params):
    query = params.get("q", "").strip()
    if len(query) > 100:
        raise WalletError("Invalid search or page.")
    return query


def admin_requests(user, params):
    staff_only(user)
    status = params.get("status", "PENDING")
    if status not in ("PENDING", "APPROVED", "REJECTED", "CANCELLED", ""):
        raise WalletError("Invalid request status.")
    entries = CreditRequest.objects.select_related("wallet__user", "reviewed_by")
    query = search_term(params)
    if query:
        entries = entries.filter(
            Q(wallet__user__username__icontains=query) | Q(wallet__user__email__icontains=query)
            | Q(reason__icontains=query) | Q(decision_reason__icontains=query))
    if status:
        entries = entries.filter(status=status)
    return page_of(entries.order_by("-id"), params, serialize_request)


def admin_wallets(user, params):
    staff_only(user)
    query = search_term(params)
    entries = Wallet.objects.select_related("user").filter(
        Q(user__username__icontains=query) | Q(user__email__icontains=query)).order_by("id")
    def serialize(wallet):
        return {"id": str(wallet.pk), "username": wallet.user.username, "email": wallet.user.email,
                "status": wallet.status, "credit_limit": str(wallet.credit_limit),
                "outstanding_debt": str(debt_for(wallet))}
    return page_of(entries, params, serialize)


def target_wallet(wallet_id):
    if not 0 < wallet_id < 2**63:
        raise WalletError("Wallet not found.", 404)
    wallet = Wallet.objects.filter(pk=wallet_id).first()
    if wallet is None:
        raise WalletError("Wallet not found.", 404)
    return lock_wallet(wallet.user)


def change_limit(wallet, actor, amount, reason):
    if amount < debt_for(wallet):
        raise WalletError("The credit limit cannot be lower than outstanding debt.")
    if amount == wallet.credit_limit:
        return
    CreditLimitChange.objects.create(wallet=wallet, changed_by=actor,
        old_limit=wallet.credit_limit, new_limit=amount, reason=reason)
    wallet.credit_limit = amount
    wallet.save(update_fields=["credit_limit"])


@transaction.atomic
def review_request(user, request_id, payload):
    staff_only(user)
    reason = reason_text(payload)
    decision = payload.get("decision")
    if decision not in ("APPROVED", "REJECTED"):
        raise WalletError("Choose approve or reject.")
    if not 0 < request_id < 2**63:
        raise WalletError("Credit request not found.", 404)
    item = CreditRequest.objects.filter(pk=request_id).first()
    if not item:
        raise WalletError("Credit request not found.", 404)
    wallet = target_wallet(item.wallet_id)
    item.refresh_from_db()
    check_revision(item, payload)
    if item.status == "CANCELLED":
        raise WalletError("This request is no longer pending.", 409)
    if item.status != "PENDING":
        if item.status == decision and item.decision_reason == reason and item.reviewed_by_id == user.pk:
            return serialize_request(item)
        raise WalletError("This request has already been reviewed.", 409)
    if decision == "APPROVED":
        if wallet.status != "ACTIVE":
            raise WalletError("This wallet does not allow that action.", 409)
        if item.requested_limit <= wallet.credit_limit:
            raise WalletError("The current limit has changed. Reject this outdated request.", 409)
        change_limit(wallet, user, item.requested_limit, reason)
    item.status, item.decision_reason = decision, reason
    item.reviewed_by, item.reviewed_at = user, timezone.now()
    item.save(update_fields=["status", "decision_reason", "reviewed_by", "reviewed_at"])
    return serialize_request(item)


@transaction.atomic
def edit_wallet(user, wallet_id, payload):
    staff_only(user)
    reason = reason_text(payload)
    wallet = target_wallet(wallet_id)
    action = payload.get("action")
    if action == "limit":
        raw = payload.get("credit_limit")
        expected = payload.get("expected_limit")
        if not isinstance(raw, str) or not re.fullmatch(r"[0-9]{1,17}", raw):
            raise WalletError("Enter a non-negative whole credit limit.")
        if not isinstance(expected, str) or not re.fullmatch(r"[0-9]{1,17}(?:\.00)?", expected):
            raise WalletError("Refresh the wallet before changing its limit.", 409)
        if wallet.credit_limit != Decimal(expected):
            raise WalletError("The wallet changed. Refresh and try again.", 409)
        if wallet.status == "CLOSED":
            raise WalletError("This wallet does not allow that action.", 409)
        change_limit(wallet, user, Decimal(raw), reason)
    elif action == "status":
        status = payload.get("status")
        if status not in ("ACTIVE", "FROZEN") or wallet.status == "CLOSED":
            raise WalletError("Choose active or frozen.")
        if payload.get("expected_status") != wallet.status:
            raise WalletError("The wallet changed. Refresh and try again.", 409)
        if wallet.status != status:
            WalletStatusChange.objects.create(wallet=wallet, changed_by=user,
                old_status=wallet.status, new_status=status, reason=reason)
            wallet.status = status
            wallet.save(update_fields=["status"])
    else:
        raise WalletError("Choose a valid wallet action.")
    return {"ok": True}


def audit_history(user, wallet_id, params):
    staff_only(user)
    if not 0 < wallet_id < 2**63 or not Wallet.objects.filter(pk=wallet_id).exists():
        raise WalletError("Wallet not found.", 404)
    # Separate paginated lists retain both financial and status history.
    kind = params.get("kind", "limit")
    if kind not in ("limit", "status"):
        raise WalletError("Choose a valid wallet action.")
    model = CreditLimitChange if kind == "limit" else WalletStatusChange
    def serialize(item):
        return {"id": str(item.pk), "actor": item.changed_by.username, "reason": item.reason,
                "created_at": item.created_at.isoformat(),
                "before": str(item.old_limit) if kind == "limit" else item.old_status,
                "after": str(item.new_limit) if kind == "limit" else item.new_status}
    return page_of(model.objects.filter(wallet_id=wallet_id).select_related("changed_by").order_by("-id"), params, serialize)
