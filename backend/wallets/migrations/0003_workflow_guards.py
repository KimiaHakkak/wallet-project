from django.db import migrations

class Migration(migrations.Migration):
    dependencies = [("wallets", "0002_creditrequest_walletstatuschange")]
    operations = [
        migrations.RunSQL("""
CREATE UNIQUE INDEX UX_credit_request_pending ON dbo.credit_request(wallet_id) WHERE status = 'PENDING';
ALTER TABLE dbo.credit_request ADD CONSTRAINT CK_credit_request_amount CHECK (requested_limit > 0 AND requested_limit = FLOOR(requested_limit));
ALTER TABLE dbo.credit_request ADD CONSTRAINT CK_credit_request_reason CHECK (LEN(LTRIM(RTRIM(reason))) > 0);
ALTER TABLE dbo.credit_request ADD CONSTRAINT CK_credit_request_decision CHECK (
(status = 'PENDING' AND reviewed_by_id IS NULL AND reviewed_at IS NULL AND decision_reason = '') OR
(status IN ('APPROVED','REJECTED') AND reviewed_by_id IS NOT NULL AND reviewed_at IS NOT NULL AND reviewed_at >= created_at AND LEN(LTRIM(RTRIM(decision_reason))) > 0));
ALTER TABLE dbo.wallet_status_change ADD CONSTRAINT CK_wallet_status_change CHECK (
old_status IN ('ACTIVE','FROZEN') AND new_status IN ('ACTIVE','FROZEN') AND old_status <> new_status AND LEN(LTRIM(RTRIM(reason))) > 0);
"""),
        migrations.RunSQL("""
CREATE TRIGGER TR_wallet_status_change_immutable ON dbo.wallet_status_change INSTEAD OF UPDATE, DELETE AS
BEGIN SET NOCOUNT ON; THROW 51004, 'Wallet status audit records are immutable.', 1; END;
"""),
        migrations.RunSQL("""
CREATE TRIGGER TR_credit_request_history ON dbo.credit_request AFTER UPDATE, DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS (SELECT 1 FROM deleted d LEFT JOIN inserted i ON i.id=d.id
 WHERE i.id IS NULL OR d.status <> 'PENDING' OR i.status = 'PENDING'
 OR i.wallet_id <> d.wallet_id OR i.requested_limit <> d.requested_limit
 OR i.reason <> d.reason OR i.created_at <> d.created_at OR i.idempotency_key <> d.idempotency_key)
 THROW 51005, 'Credit requests may only move from pending to a final decision.', 1;
END;
""")
    ]
