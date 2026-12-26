"""Integration checks on the actual SQL Server schema, with all fixtures rolled back."""
import json
from uuid import uuid4
from decimal import Decimal
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from django.test import Client, override_settings
from wallets.models import User, Wallet, Merchant, WalletTransaction, CreditLimitChange, PaymentAttempt, CreditRequest, WalletStatusChange


class Command(BaseCommand):
    help = "Verify the demo API against SQL Server, rolling back all test accounts and transactions."

    def handle(self, *args, **options):
        if not settings.DEMO_MODE or connection.vendor != "microsoft":
            raise CommandError("Run this command against SQL Server with local demo mode enabled.")
        self.passed = 0
        with override_settings(ALLOWED_HOSTS=["localhost", "testserver"]):
            with transaction.atomic():
                try:
                    self.verify()
                finally:
                    transaction.set_rollback(True)
        self.stdout.write(self.style.SUCCESS(f"{self.passed} integration checks passed; all test data rolled back."))

    def verify_condition(self, condition, label):
        if not condition:
            raise CommandError(label)
        self.passed += 1
        self.stdout.write("PASS: " + label)

    def verify(self):
        client = Client(enforce_csrf_checks=True)
        self.verify_condition(client.get("/api/wallet/").status_code == 401, "Anonymous wallet access denied")
        client.get("/api/session/")
        self.verify_condition(client.post("/api/register/", "{}", content_type="application/json").status_code == 403, "CSRF enforced")

        def post(path, payload, target=client):
            return target.post("/api/" + path + "/", json.dumps(payload), content_type="application/json",
                               HTTP_X_CSRFTOKEN=target.cookies["csrftoken"].value)

        suffix = uuid4().hex[:12]
        password = "Demo-Verification-7!" + uuid4().hex
        username = "verify_" + suffix
        fields = {"username": username, "email": suffix + "@example.invalid", "password": password, "is_staff": True, "is_superuser": True}
        response = post("register", fields)
        self.verify_condition(response.status_code == 201, "Registration succeeds")
        user = User.objects.get(username=username)
        self.verify_condition(user.password != password and user.check_password(password), "Passwords are hashed")
        wallet = Wallet.objects.get(user=user)
        self.verify_condition(wallet.credit_limit == 0, "New accounts start with zero credit")
        self.verify_condition(not user.is_staff, "Registration does not grant admin access")
        self.verify_condition(not CreditLimitChange.objects.filter(wallet=wallet).exists(), "No automatic credit grant")
        self.verify_condition(client.get("/api/admin/wallets/").status_code == 403, "Customer cannot list admin wallets")
        self.verify_condition(client.get("/api/admin/credit-requests/").status_code == 403, "Customer cannot list other credit requests")
        admin_user = User.objects.create_user("admin_" + suffix, "admin" + fields["email"], password, is_staff=True)
        admin = Client(enforce_csrf_checks=True)
        admin.force_login(admin_user)
        admin.get("/api/session/")
        self.verify_condition(admin.get("/api/session/").json()["user"]["is_staff"], "Session reports administrator role")
        credit = {"requested_limit": "5000000", "reason": "University project", "idempotency_key": str(uuid4())}
        response = post("credit-requests", credit)
        self.verify_condition(response.status_code == 201, "Customer submits credit request")
        request_id = response.json()["request"]["id"]
        self.verify_condition(post("credit-requests", credit).status_code == 200, "Credit request retry is idempotent")
        self.verify_condition(post("credit-requests", {**credit, "requested_limit": "6000000"}).status_code == 409, "Changed credit retry rejected")
        second = post("credit-requests", {**credit, "requested_limit": "4000000", "idempotency_key": str(uuid4())})
        self.verify_condition(second.status_code == 201 and CreditRequest.objects.filter(wallet=wallet, status="PENDING").count() == 2, "Two concurrent pending requests")
        requests_url = "/api/admin/credit-requests/"
        self.verify_condition(admin.get(requests_url, {"q": fields["email"]}).json()["total"] == 2, "Pending requests by email")
        self.verify_condition(admin.get(requests_url, {"q": username, "status": "APPROVED"}).json()["total"] == 0, "Request status and search combine")
        self.verify_condition(admin.get(requests_url, {"q": "University project"}).json()["total"] >= 2, "Request reason search")
        self.verify_condition(admin.get(requests_url, {"q": "absent_" + suffix}).json()["total"] == 0, "Unrelated requests excluded")
        self.verify_condition(admin.get("/api/admin/wallets/", {"q": fields["email"]}).json()["total"] == 1, "Wallet email search")
        second_path = "admin/credit-requests/" + second.json()["request"]["id"] + "/review"
        review_path = "admin/credit-requests/" + request_id + "/review"
        decision = {"decision": "APPROVED", "reason": "Approved for learning"}
        self.verify_condition(post(review_path, decision).status_code == 403, "Customer cannot approve own request")
        self.verify_condition(admin.post("/api/" + review_path + "/", json.dumps(decision), content_type="application/json").status_code == 403, "Admin mutations require CSRF")
        self.verify_condition(post(review_path, {**decision, "reason": " "}, admin).status_code == 400, "Decision requires a nonblank reason")
        self.verify_condition(post(review_path, decision, admin).status_code == 200, "Administrator approves request")
        self.verify_condition(post(review_path, decision, admin).status_code == 200, "Approval retry does not regrant credit")
        self.verify_condition(post(review_path, {**decision, "decision": "REJECTED"}, admin).status_code == 409, "Final decision cannot be changed")
        wallet.refresh_from_db()
        self.verify_condition(wallet.credit_limit == 5000000, "Approval sets total limit")
        self.verify_condition(CreditLimitChange.objects.filter(wallet=wallet, changed_by=admin_user, old_limit=0, new_limit=5000000).count() == 1, "Approval produces one attributed audit record")
        self.verify_condition([r["status"] for r in client.get("/api/credit-requests/").json()["items"]] == ["PENDING", "APPROVED"], "Independent decisions")
        self.verify_condition(post(second_path, decision, admin).status_code == 409, "Outdated request cannot lower the limit")
        self.verify_condition(post(second_path, {"decision": "REJECTED", "reason": "Superseded"}, admin).status_code == 200, "Outdated request can be declined")
        response = post("credit-requests", {**credit, "requested_limit": "6000000", "idempotency_key": str(uuid4())})
        reject_path = "admin/credit-requests/" + response.json()["request"]["id"] + "/review"
        self.verify_condition(post(reject_path, {"decision": "REJECTED", "reason": "Not yet"}, admin).status_code == 200, "Administrator rejects a request")
        wallet.refresh_from_db()
        self.verify_condition(wallet.credit_limit == 5000000, "Rejection leaves limit unchanged")
        self.verify_condition(post("register", fields).status_code == 409, "Duplicate registration rejected")
        self.verify_condition(client.post("/api/purchases/", "[]", content_type="application/json",
                   HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value).status_code == 400, "Non-object JSON rejected")
        merchant = Merchant.objects.create(code="VERIFY-" + suffix, name="Verification shop")
        key = str(uuid4())
        purchase = {"amount": "800000", "merchant_id": str(merchant.pk), "idempotency_key": key}
        self.verify_condition(post("purchases", purchase).status_code == 201, "Purchase recorded")
        self.verify_condition(post("purchases", purchase).status_code == 200, "Duplicate request returns original")
        self.verify_condition(WalletTransaction.objects.filter(wallet=wallet).count() == 1, "Retry does not double-spend")
        self.verify_condition(post("purchases", {**purchase, "amount": "900000"}).status_code == 409, "Changed retry payload rejected")
        summary = client.get("/api/wallet/").json()
        self.verify_condition(Decimal(summary["wallet"]["available_credit"]) == 4200000, "Available credit reflects purchase")
        self.verify_condition(post("purchases", {**purchase, "idempotency_key": str(uuid4()), "amount": "4200001"}).status_code == 400, "Overspending rejected")
        for amount in ["0", "-1", "1.5", "NaN", "1e4", "9" * 18, 100, None]:
            self.verify_condition(post("purchases", {**purchase, "idempotency_key": str(uuid4()), "amount": amount}).status_code == 400,
                       f"Invalid amount rejected: {amount}")
        self.verify_condition(post("repayments", {"amount": "800001", "idempotency_key": str(uuid4())}).status_code == 400, "Overpayment rejected")
        repay = {"amount": "300000", "idempotency_key": str(uuid4())}
        self.verify_condition(post("repayments", repay).status_code == 201, "Simulated repayment recorded")
        self.verify_condition(post("repayments", repay).status_code == 200, "Repayment retry is idempotent")
        self.verify_condition(PaymentAttempt.objects.filter(wallet=wallet, status="SUCCEEDED").count() == 1, "One payment for one repayment")
        summary = client.get("/api/wallet/").json()
        self.verify_condition(Decimal(summary["wallet"]["outstanding_debt"]) == 500000 and
                   Decimal(summary["wallet"]["available_credit"]) == 4500000, "Repayment updates balances")
        edit_path = "admin/wallets/" + str(wallet.pk) + "/edit"
        self.verify_condition(post(edit_path, {"action": "limit", "credit_limit": "499999", "expected_limit": "5000000.00", "reason": "Test floor"}, admin).status_code == 400, "Limit cannot fall below debt")
        self.verify_condition(post(edit_path, {"action": "limit", "credit_limit": "6000000", "expected_limit": "1", "reason": "Stale screen"}, admin).status_code == 409, "Stale limit edit rejected")
        freeze = {"action": "status", "status": "FROZEN", "expected_status": "ACTIVE", "reason": "Account review"}
        self.verify_condition(post(edit_path, freeze).status_code == 403, "Customer cannot freeze a wallet")
        self.verify_condition(post(edit_path, freeze, admin).status_code == 200, "Admin freezes wallet")
        self.verify_condition(WalletStatusChange.objects.filter(wallet=wallet, changed_by=admin_user).count() == 1, "Freeze is audited")
        self.verify_condition(post(edit_path, freeze, admin).status_code == 409, "Stale status mutation rejected")
        self.verify_condition(client.get("/api/admin/wallets/" + str(wallet.pk) + "/audit/").status_code == 403, "Customer cannot read admin audit")
        self.verify_condition(admin.get("/api/admin/wallets/" + str(wallet.pk) + "/audit/?kind=status").json()["total"] == 1, "Admin can read status audit")

        self.verify_condition(post("purchases", {**purchase, "idempotency_key": str(uuid4())}).status_code == 409, "Frozen wallet cannot spend")
        self.verify_condition(post("repayments", {"amount": "500000", "idempotency_key": str(uuid4())}).status_code == 201, "Frozen wallet can repay")
        self.verify_condition(Decimal(client.get("/api/wallet/").json()["wallet"]["outstanding_debt"]) == 0, "Full repayment clears debt")

        other = Client(enforce_csrf_checks=True)
        other.get("/api/session/")
        self.verify_condition(post("register", {**fields, "username": "other_" + suffix, "email": "other" + fields["email"]}, other).status_code == 201, "Second account registered")
        self.verify_condition(other.get("/api/wallet/").json()["transactions"] == [], "Users cannot see each other's history")
        self.verify_condition(post("purchases", purchase, other).status_code == 409, "Request key cannot be reused across users")
        self.verify_condition(post("logout", {}).status_code == 200 and client.get("/api/wallet/").status_code == 401, "Logout clears access")
        self.verify_condition(post("login", {"username": username, "password": "incorrect"}).status_code == 401, "Incorrect password rejected")
        self.verify_condition(post("login", {"username": username, "password": password}).status_code == 200, "Login restores session")

        # Refund and history checks use a fresh purchase after the earlier full repayment.
        self.verify_condition(post(edit_path, {"action": "status", "status": "ACTIVE", "expected_status": "FROZEN", "reason": "Review complete"}, admin).status_code == 200, "Admin unfreezes wallet")
        self.verify_condition(post(edit_path, {"action": "limit", "credit_limit": "5500000", "expected_limit": "5000000.00", "reason": "Manual review"}, admin).status_code == 200, "Admin adjusts limit with reason")
        self.verify_condition(admin.get("/api/admin/wallets/?q=" + username).json()["items"][0]["credit_limit"] == "5500000.00", "Admin search shows updated limit")
        self.verify_condition(other.get("/api/credit-requests/").json()["total"] == 0, "Credit request history is private")

        response = post("purchases", {**purchase, "idempotency_key": str(uuid4()), "amount": "100000"})
        original_id = response.json()["transaction"]["id"]
        refund = {"original_transaction_id": original_id, "amount": "40000", "idempotency_key": str(uuid4())}
        self.verify_condition(post("refunds", refund).status_code == 201, "Partial refund recorded")
        self.verify_condition(post("refunds", refund).status_code == 200, "Refund retry is idempotent")
        self.verify_condition(post("refunds", {**refund, "amount": "1"}).status_code == 409, "Changed refund retry rejected")
        self.verify_condition(post("refunds", {**refund, "amount": "60001", "idempotency_key": str(uuid4())}).status_code == 400, "Excess cumulative refund rejected")
        self.verify_condition(post("refunds", {**refund, "idempotency_key": str(uuid4())}, other).status_code == 404, "Cannot refund another user's purchase")
        refund_id = WalletTransaction.objects.get(idempotency_key=refund["idempotency_key"]).pk
        self.verify_condition(post("refunds", {**refund, "original_transaction_id": str(refund_id), "idempotency_key": str(uuid4())}).status_code == 404, "Cannot refund a refund")
        history = client.get("/api/transactions/", {"type": "REFUND"}).json()
        self.verify_condition(history["total"] == 1 and history["transactions"][0]["type"] == "REFUND", "History type filter")
        history = client.get("/api/transactions/", {"q": "Verification shop", "type": "PURCHASE"}).json()
        self.verify_condition(history["total"] == 2, "History searches merchant names")
        self.verify_condition(history["transactions"][0]["remaining_refundable"] == "60000.00", "History reports remaining refund")
        self.verify_condition(other.get("/api/transactions/").json()["total"] == 0, "History is scoped to authenticated user")
        self.verify_condition(client.get("/api/transactions/", {"page": "-1"}).status_code == 400, "Invalid page rejected")
        self.verify_condition(client.get("/api/transactions/", {"type": "INVALID"}).status_code == 400, "Invalid type rejected")
        self.verify_condition(post("repayments", {"amount": "60000", "idempotency_key": str(uuid4())}).status_code == 201, "Debt after refund can be repaid")
        self.verify_condition(post("refunds", {**refund, "amount": "1", "idempotency_key": str(uuid4())}).status_code == 400, "Refund after full repayment rejected")
        # Verify pagination using actual posted purchases, not mocked rows.
        for _ in range(21):
            post("purchases", {**purchase, "idempotency_key": str(uuid4()), "amount": "1"})
        page1 = client.get("/api/transactions/", {"type": "PURCHASE"}).json()
        page2 = client.get("/api/transactions/", {"type": "PURCHASE", "page": "2"}).json()
        self.verify_condition(len(page1["transactions"]) == 20 and len(page2["transactions"]) == 3, "History pagination covers older transactions")
        self.verify_condition(not ({x["id"] for x in page1["transactions"]} & {x["id"] for x in page2["transactions"]}), "History pages do not overlap")

        bookshop, _ = Merchant.objects.get_or_create(code="DEMO-BOOKS", defaults={"name": "Campus Bookshop"})
        post("purchases", {"amount": "1", "merchant_id": str(bookshop.pk), "idempotency_key": str(uuid4())})
        self.verify_condition(client.get("/api/transactions/", {"q": "کتاب"}).json()["total"] == 1, "Persian merchant search")
        self.verify_condition(client.get("/api/transactions/", {"q": "كتاب فروشي"}).json()["total"] == 1, "Persian search ignores spacing and Arabic letter variants")
        self.verify_condition(client.get("/api/transactions/", {"q": "۸۰۰,۰۰۰"}).json()["total"] == 1, "Formatted amount search")
        self.verify_condition(client.get("/api/transactions/", {"q": "بازپرداخت"}).json()["total"] == 3, "Localized repayment search")

        own = post("credit-requests", {**credit, "requested_limit": "7000000", "idempotency_key": str(uuid4())}).json()["request"]
        update = "credit-requests/" + own["id"] + "/update"
        edit = {"action": "edit", "requested_limit": "8000000", "reason": "Tuition", "revision": 0}
        cancel = {"action": "cancel", "revision": 1}
        self.verify_condition(post(update, edit, other).status_code == 404, "Only the requester can edit")
        self.verify_condition(post(update, cancel, other).status_code == 404, "Only the requester can cancel")
        self.verify_condition(post(update, {**edit, "requested_limit": "1"}).status_code == 400, "Edit must exceed current limit")
        changed = post(update, edit).json()["request"]
        self.verify_condition(changed["reason"] == "Tuition" and Decimal(changed["requested_limit"]) == 8000000 and changed["revision"] == 1, "Pending request updated")
        with connection.cursor() as cursor:
            cursor.execute("SELECT requested_limit FROM dbo.credit_request_revision WHERE request_id=%s AND revision=0", [int(own["id"])])
            self.verify_condition(cursor.fetchone()[0] == 7000000, "Original request preserved")
        review = "admin/credit-requests/" + own["id"] + "/review"
        self.verify_condition(post(review, decision, admin).status_code == 409, "Stale approval blocked")
        self.verify_condition(post(update, edit).status_code == 409, "Stale edit blocked")
        self.verify_condition(post(update, cancel).json()["request"]["status"] == "CANCELLED", "Owner cancels edited request")
        self.verify_condition(post(update, {**edit, "revision": 1}).status_code == 409, "Cancelled request locked")
        self.verify_condition(post(review, {**decision, "revision": 1}, admin).status_code == 409, "Cancelled request cannot be approved")
        self.verify_condition(post("credit-requests/" + request_id + "/update", {"action": "cancel"}).status_code == 409, "Approved request locked")
        self.verify_condition(admin.get(requests_url, {"status": "CANCELLED", "q": username}).json()["total"] == 1, "Cancelled request visible in history")
        wallet.refresh_from_db()
        self.verify_condition(wallet.credit_limit == 5500000, "Edits and cancellation leave credit unchanged")

        # Exercise the real token and password code without sending external mail.
        from django.core import mail
        from django.core.cache import cache
        from hashlib import sha256
        with override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend"):
            recovery = Client(enforce_csrf_checks=True)
            recovery.get("/api/session/")
            email = fields["email"]
            unknown = "missing" + email
            missing = post("password-reset", {"email": unknown}, recovery)
            self.verify_condition(not getattr(mail, "outbox", []), "Unknown email gets no reset link")
            sent = post("password-reset", {"email": email}, recovery)
            self.verify_condition(sent.status_code == missing.status_code == 200 and
                                  sent.json() == missing.json() == {"ok": True}, "Uniform reset response")
            post("password-reset", {"email": email}, recovery)
            self.verify_condition(len(mail.outbox) == 1 and mail.outbox[0].to == [email], "One reset email to account owner")
            uid, token = mail.outbox[0].body.strip().split("#reset/")[1].split("/")
            new = "Changed-7!" + uuid4().hex
            payload = {"uid": uid, "token": token, "password": new, "confirmation": new}
            path = "password-reset/confirm"
            self.verify_condition(post(path, {**payload, "token": token + "a"}, recovery).status_code == 400, "Invalid reset token rejected")
            with override_settings(PASSWORD_RESET_TIMEOUT=-1):
                self.verify_condition(post(path, payload, recovery).status_code == 400, "Expired reset rejected")
            self.verify_condition(post(path, {**payload, "confirmation": "different"}, recovery).status_code == 400, "Password confirmation required")
            self.verify_condition(post(path, {**payload, "password": "short", "confirmation": "short"}, recovery).status_code == 400, "Password policy enforced")
            self.verify_condition(post(path, payload, recovery).status_code == 200, "Valid reset accepted")
            self.verify_condition(post(path, payload, recovery).status_code == 400, "Reset link cannot be reused")
            self.verify_condition(client.get("/api/wallet/").status_code == 401, "Existing session invalidated")
            self.verify_condition(post("login", {"username": username, "password": password}, recovery).status_code == 401, "Old password rejected")
            self.verify_condition(post("login", {"username": username, "password": new}, recovery).status_code == 200, "New password accepted")
            for address in (email, unknown):
                cache.delete("reset:" + sha256(address.casefold().encode()).hexdigest())
