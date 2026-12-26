# Credit approval and administrator dashboard

New accounts start with zero credit. Existing limits are preserved. Customers request a **total limit**, so a request for 7,000,000 rials replaces a 5,000,000-rial limit with 7,000,000 when approved; it does not add 7,000,000.

## Enable your administrator account

Register an account normally, then run this from the project folder in PowerShell, replacing YOUR_USERNAME:

```powershell
.\backend\.venv\Scripts\python.exe backend\manage.py promote_admin --username "YOUR_USERNAME"
```

Refresh the browser. Use **Admin dashboard** beside **My wallet**. No default administrator password is created. This local command grants is_staff to the specified existing active user; public registration cannot grant administrator privileges. This is our custom React dashboard, not Django's built-in admin.

For a realistic demo, use two accounts: a customer and an administrator, with separate browsers or a private window. Staff can manage any wallet, including their own; separation of duties is a future enhancement.

## Try the workflow

1. As the customer, enter a desired total limit and reason under Request credit.
2. As the administrator, open Credit requests, choose Approve request or Reject request, and supply a decision reason.
3. As the customer, press Refresh in Request credit to update both the decision history and wallet balance.
4. In Users and wallets, search by username/email. Change credit limits, freeze/unfreeze wallets, or inspect Audit history.
5. Purchases are blocked when frozen; repayment and eligible refunds remain available.

No real lending decision or bank payment takes place. This remains an educational simulation.

## Database changes

The six original tables remain unmanaged Django mappings. Two new tables are **managed by Django migrations**:

| Table | Keys and important fields |
|---|---|
| credit_request | bigint primary key; wallet_id FK; unique UUID idempotency_key; requested_limit; reason; status; created_at; nullable reviewed_by_id FK to app_user; reviewed_at; decision_reason |
| wallet_status_change | bigint primary key; wallet_id FK; changed_by_id FK to app_user; old_status; new_status; reason; created_at |

Migration 0002 creates the tables. Migration 0003 adds database checks, an initial pending-request index, and triggers protecting request history and status audit records. Migration 0004 allows multiple pending requests per wallet. Each amount is a desired total limit. An approval cannot lower the current limit. Credit changes still use the original credit_limit_change table and its immutable audit trigger.

Apply on another installation after the initial SQL schema:

```powershell
.\backend\.venv\Scripts\python.exe backend\manage.py migrate
```

The guard migration deliberately has no automatic reverse operation: deleting financial history is not a routine rollback.

## Backend explanation for a JavaScript developer

Read credit_views.py first. Each function resembles an Express route handler: it receives the request, parses input, calls a service, and returns JSON. The endpoint decorator requires a signed-in account and converts expected exceptions to HTTP errors.

credit_services.py contains business rules. staff_only resembles authorization middleware, but is called inside each administrative service, so hiding a button is never the security boundary.

The @transaction.atomic decorator makes each write a single SQL transaction. Every financial/admin write locks the same wallet row before checking debt or updating its limit. This ensures a simultaneous purchase and limit reduction cannot both act on an old balance.

submit_request validates a positive whole-rial amount and nonblank reason. Its UUID key gives retries the same result instead of creating duplicates. Requests belong to the authenticated user's wallet, regardless of any wallet ID supplied by the client.

review_request only permits PENDING → APPROVED or PENDING → REJECTED. Approval changes the total limit and writes its audit record in the same transaction as the decision. An exact retry by the same reviewer returns the existing decision. A conflicting second decision returns HTTP 409.

edit_wallet accepts either a limit change or a freeze/unfreeze. The browser sends the limit/status it originally saw. The service compares that value with the locked current row; if they differ, it returns 409 and the administrator must refresh. Limits cannot fall below outstanding debt. Every actual change records actor, reason, time, and old/new values.

request_list only selects the current customer's requests. Admin lists and audits require is_staff and paginate 20 records per page. Admin wallet balances are informational snapshots; all mutations recheck current debt under the wallet lock.

## Editing and cancelling

Under Your requests, choose Edit request to change a pending total or reason. Cancel request asks for confirmation. Cancelled requests remain in history. Migration 0005 preserves earlier edits in credit_request_revision. Each edit increments revision, so reviewers must refresh if the customer edits a request during review.

## API

| Method | URL | Access |
|---|---|---|
| POST | /api/credit-requests/ID/update/ | Owner only, pending requests. Send action (edit or cancel) and revision. Edits also require requested_limit and reason. |
| GET / POST | /api/credit-requests/ | Customer's own requests / submit |
| GET | /api/admin/credit-requests/?status=PENDING&page=1 | Administrator |
| POST | /api/admin/credit-requests/ID/review/ | Administrator |
| GET | /api/admin/wallets/?q=NAME&page=1 | Administrator |
| POST | /api/admin/wallets/ID/edit/ | Administrator |
| GET | /api/admin/wallets/ID/audit/?kind=limit&page=1 | Administrator; kind can be status |

All POST endpoints require the session's CSRF token. Submit payload: requested_limit (string), reason, idempotency_key. Review payload: decision (APPROVED/REJECTED), reason, revision. Limit edit: action=limit, credit_limit (whole-number string), expected_limit, reason. Status edit: action=status, status (ACTIVE/FROZEN), expected_status, reason.

English/Persian, RTL, theme preferences, and Persian digit input remain supported. User-written reasons are preserved as entered.

## Verification and limits

verify_demo exercises SQL Server using fixtures rolled back afterward, including permissions, credit decisions, retries, audit attribution, stale edits, debt floors, freezing, and the existing purchase/repayment/refund flows. Playwright verifies customer submission and administrator actions at desktop/mobile sizes using mocked API responses.

These are sequential integration tests, not a concurrency stress test. The app does not yet provide login rate limiting, notifications, real payment processing, or production deployment configuration. Request changes are visible after Refresh; there is no background polling.
