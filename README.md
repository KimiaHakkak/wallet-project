# Credit Wallet — university demo

A small working credit wallet using SQL Server, Django, and React/JavaScript.

## What works

- Register and sign in with a hashed password and a cookie-based session.
- New accounts receive **5,000,000 IRR of simulated credit**, with an audit record.
- View available credit, outstanding debt, and searchable, paginated transaction history.
- Make simulated purchases at three sample merchants.
- Simulate repayments to restore credit. No bank account is charged.
- Overspending, overpayments, invalid amounts, and duplicate requests are rejected.
- Each wallet's financial writes are serialized using SQL Server row locks.
- Responsive screens with loading, empty, success, and error states.

All amounts are whole **Iranian rials**, not toman. This is a local educational demo.
Staff credit management, real payment gateways, and production deployment are later milestones.

## Start the app

Run these commands in two PowerShell terminals, starting in this project folder.

Backend:

```powershell
cd backend
.\.venv\Scripts\python.exe manage.py runserver 127.0.0.1:8000
```

Frontend:

```powershell
cd frontend
npm run dev
```

Open **http://127.0.0.1:5173** and choose **New here? Create a wallet**.
The frontend proxies /api to Django, so sessions and CSRF protection work without CORS configuration.
Keep both terminals running; use Ctrl+C to stop them.

## Installation on another machine

Install Python 3.13, Node.js compatible with Vite 8, SQL Server, and Microsoft ODBC Driver 17.
For a new empty installation, run database/001_initial_schema.sql in SSMS first.

```powershell
cd backend
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -c "import secrets; from pathlib import Path; p=Path('.django-secret'); p.exists() or p.write_text(secrets.token_urlsafe(64))"
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py seed_demo
cd ..\frontend
npm ci
```

The six application tables are **SQL-owned**. Their Django models use managed=False;
the initial wallets migration records model state and does not create, alter, or replace those tables.
Normal migrate creates Django's framework/session tables. Do not use --fake-initial.
Future financial schema changes require versioned SQL migrations and matching model updates.

## Configuration

Default database: CreditWallet on MIA-LAPTOP, using Windows authentication.
Set DB_HOST, DB_NAME, or DB_DRIVER in the terminal environment to override.
The adapter uses TrustServerCertificate=yes for the local SQL Server certificate.
No SQL password is stored.

DJANGO_SECRET_KEY can override the local, ignored backend/.django-secret.
DJANGO_DEBUG defaults to 1; WALLET_DEMO_MODE defaults to 1 and only works with DEBUG enabled.
Turn demo mode off with WALLET_DEMO_MODE=0 to disable self-service demo registration and transactions.
Environment variables are read from the process; .env files are not automatically loaded.

The demo grants credit automatically at registration; this is explicitly not an administrator-approved real credit facility.
The first version has no admin panel, permission-management UI, rate limiting, password recovery, or live payment processing.
Before exposing it publicly, replace the demo grant/payment flows and add deployment hardening and abuse protection.

## Verify

```powershell
cd backend
.\.venv\Scripts\python.exe manage.py check
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
.\.venv\Scripts\python.exe manage.py verify_demo
cd ..\frontend
npm run build
npm run lint
npx playwright test
```

verify_demo runs integration checks against the actual SQL Server database.
It uses synthetic accounts and rolls back all its users, payments, and transactions.
Identity counters may advance during rollback. It does not test concurrency.
The three merchants created by seed_demo are persistent fixtures; that command is idempotent.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | /api/session/ | Current user and CSRF token |
| POST | /api/register/ | Create a demo user and wallet |
| POST | /api/login/ | Sign in |
| POST | /api/logout/ | Sign out |
| GET | /api/wallet/ | Balances, merchants, latest transactions |
| POST | /api/purchases/ | Simulated purchase |
| POST | /api/repayments/ | Simulated repayment |

POST requests require a CSRF token. Financial requests require an amount as a decimal
string containing whole rials and an idempotency_key UUID. Purchases also require merchant_id.
The authenticated user's wallet is always selected by the server.
Reuse the same key and payload when retrying a request after a network error.
A successful replay returns 200; a newly recorded transaction returns 201.

Browser checks use installed Microsoft Edge (headless) and run at desktop and mobile sizes. They mock API responses to verify UI behavior; verify_demo tests the actual SQL Server API separately. The Vite-to-Django proxy was also checked live.

## Language, theme, help, and refunds

- Use the EN / فا toolbar control to switch English/Persian. Persian uses RTL layout, Persian numerals, and Persian-calendar dates. Persian and Arabic digits are accepted in money inputs.
- Language and light/dark theme preferences are stored in this browser. Theme initially follows the system preference. The Persian font is bundled locally.
- The ? button opens a translated, keyboard-accessible guide. Escape closes the guide.
- Search all transaction history by merchant, filter purchases/repayments/refunds, and navigate 20 entries per page. Demo merchants can also be searched by their Persian names.
- Choose Refund purchase on a purchase to issue a full or partial simulated refund. The backend locks the wallet and validates ownership, remaining refundable amount, current debt, and request idempotency. Refunds cannot exceed outstanding debt in this demo; returning money after repayment is a future workflow.
- Additional APIs: GET /api/transactions/?q=&type=&page=1 and POST /api/refunds/. Refund requests contain amount, original_transaction_id, and idempotency_key.
- This update adds no SQL tables or schema changes.