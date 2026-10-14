# Database setup

## Run in SSMS

1. Connect to `MIA-LAPTOP` using Windows Authentication.
2. Open `001_initial_schema.sql` and execute the entire file.
3. Refresh Object Explorer and expand **Databases > CreditWallet > Tables**.
4. Run `002_verify_schema.sql` to verify constraints and balance calculations.

The initial script creates `CreditWallet` if absent and creates its schema in one transaction.
It refuses to run if the database already contains application tables. It does not drop or overwrite existing tables.
Database creation itself is outside the schema transaction; a schema error can leave an empty database for retry.

Verification inserts synthetic data inside transactions and rolls it back. It does not leave demo users or purchases.
SQL Server identity counters can advance despite rollback; gaps in IDs are normal.
No database password is saved in this project.

## Design decisions

- Six core tables: `app_user`, `wallet`, `merchant`, `wallet_transaction`, `payment_attempt`, `credit_limit_change`.
- `bigint IDENTITY` primary keys; UTC `datetime2(6)` timestamps.
- One wallet per user. Accounts and merchants are deactivated rather than deleted.
- Initial currency: **IRR (Iranian rial), not toman**. All amounts are whole rials.
- Money uses `decimal(19,2)` with integer-value checks for IRR. Fractional amounts are rejected.
- Wallet states: `ACTIVE`, `FROZEN`, `CLOSED`.
- Transaction types: `PURCHASE`, `REPAYMENT`, `REFUND`. Rows represent posted events only.
- Payment states: `PENDING`, `SUCCEEDED`, `FAILED`, `CANCELLED`.
- The payment provider starts as `SIMULATOR`; no live gateway is integrated.
- The caller supplies a stable UUID for each idempotent operation and reuses it when retrying.
- Unique provider references are scoped to a provider and exclude NULL values.
- Refund links must match the original transaction's wallet and merchant.
- Repayment links must match the payment attempt's wallet and amount.
- Posted transactions and credit limit audit records reject UPDATE and DELETE through triggers.
- No cascading deletes. A privileged database administrator can still alter or bypass database protections.
- `wallet_balance` calculates debt and available credit from posted transactions; neither is stored independently.

```sql
SELECT * FROM dbo.wallet_balance;
SELECT * FROM dbo.wallet_transaction ORDER BY posted_at DESC, id DESC;
```

## Backend rules still required

This migration provides storage and structural constraints, **not a complete financial service**.
Direct SQL INSERTs can bypass business rules. Before exposing transaction APIs, implement:

1. Lock the wallet row (SQL Server `UPDLOCK, HOLDLOCK`) within one database transaction before reading debt and posting any purchase, repayment, refund, or credit-limit change. Every balance-changing path must use the same locking protocol.
2. Purchases: require an active user, wallet, and merchant; reject amounts exceeding available credit.
3. Repayments: verify the provider result; atomically mark the attempt successful and insert exactly one repayment. Never treat a browser redirect alone as proof of payment. Reject overpayments in the simulator. A future live gateway needs a separate workflow for money already received in excess of debt.
4. Refunds: require the original event to be a PURCHASE; total refunds cannot exceed that purchase. For this bounded MVP, reject a refund exceeding current debt. Supporting refunds after repayment requires a customer-credit or external-refund workflow before relaxing this rule.
5. Credit limits: require an authorized administrator; reject a limit below current debt; update the wallet and insert the matching audit record atomically. Start wallets at zero and record initial credit assignment as a change from zero.
6. Idempotency: a retry with the same key and same payload returns the original result; a changed payload with the same key is rejected. Unique constraints alone do not implement this response behavior.
7. Permit repayments on frozen wallets; define and enforce closure rules (zero debt and no pending payments).
8. Keep payment wallet, amount, provider, and terminal status immutable after completion; verify legal state transitions.
9. Configure a least-privilege application login, and ensure all financial writes go through these services.

Concurrency tests belong with those service implementations. Current SQL verification does not claim to test purchase authorization or concurrent spending.

## Django integration

`app_user` uses Django-style field names (`password`, `date_joined`, `last_login`, staff flags). Django must generate password hashes; do not insert plaintext passwords.

Before the first Django migration, define the custom user model and `AUTH_USER_MODEL`. Map models to these table names using `Meta.db_table`. Django permissions, groups, sessions, and migrations introduce additional framework tables.

Because SQL created the initial tables, reconcile the initial Django migrations with the existing columns, constraints, indexes, view, and triggers. Do not blindly run table-creating migrations or fake migrations against an unverified schema. The SQL initialization script is for a fresh installation only; use versioned migrations for future changes.

## ERD

```mermaid
erDiagram
    app_user ||--o| wallet : owns
    app_user ||--o{ credit_limit_change : authorizes
    wallet ||--o{ credit_limit_change : records
    wallet ||--o{ wallet_transaction : contains
    wallet ||--o{ payment_attempt : receives
    merchant o|--o{ wallet_transaction : associated_with
    payment_attempt o|--o| wallet_transaction : produces_repayment
    wallet_transaction o|--o{ wallet_transaction : original_for_refund
```

## Credit workflow extension

After the initial SQL schema, run Django manage.py migrate. Migrations 0002 and 0003 add credit_request and wallet_status_change, foreign keys, validation checks, a single-pending-request filtered index, and history-protection triggers. These two tables are Django-managed; the original six remain SQL-owned. Existing credit limits are preserved. See ../docs/ADMIN_AND_CREDIT_WORKFLOW.md.
