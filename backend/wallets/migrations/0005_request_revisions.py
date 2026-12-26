from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("wallets", "0004_multiple_credit_requests")]
    operations = [
        migrations.AddField(
            model_name="creditrequest", name="revision", field=models.IntegerField(default=0)
        ),
        migrations.RunSQL("""
ALTER TABLE dbo.credit_request DROP CONSTRAINT CK_credit_request_decision;
ALTER TABLE dbo.credit_request ADD CONSTRAINT CK_credit_request_decision CHECK (
(status IN ('PENDING','CANCELLED') AND reviewed_by_id IS NULL AND reviewed_at IS NULL AND decision_reason = '') OR
(status IN ('APPROVED','REJECTED') AND reviewed_by_id IS NOT NULL AND reviewed_at IS NOT NULL AND reviewed_at >= created_at AND LEN(LTRIM(RTRIM(decision_reason))) > 0));

CREATE TABLE dbo.credit_request_revision (
    request_id bigint NOT NULL REFERENCES dbo.credit_request(id),
    revision int NOT NULL,
    requested_limit decimal(19,2) NOT NULL,
    reason nvarchar(500) NOT NULL,
    changed_at datetime2(6) NOT NULL DEFAULT SYSUTCDATETIME(),
    PRIMARY KEY (request_id, revision)
);
"""),
        migrations.RunSQL("""
ALTER TRIGGER TR_credit_request_history ON dbo.credit_request AFTER UPDATE, DELETE AS
BEGIN
 SET NOCOUNT ON;
 IF EXISTS (SELECT 1 FROM deleted d LEFT JOIN inserted i ON i.id=d.id
 WHERE i.id IS NULL OR d.status <> 'PENDING'
 OR i.wallet_id <> d.wallet_id OR i.created_at <> d.created_at OR i.idempotency_key <> d.idempotency_key
 OR (i.status = 'PENDING' AND i.revision <> d.revision + 1)
 OR (i.status <> 'PENDING' AND (i.revision <> d.revision OR i.requested_limit <> d.requested_limit
     OR CONVERT(varbinary(max),i.reason) <> CONVERT(varbinary(max),d.reason))))
 THROW 51005, 'Only pending requests can be revised or finalized.', 1;

 INSERT INTO dbo.credit_request_revision (request_id, revision, requested_limit, reason)
 SELECT d.id, d.revision, d.requested_limit, d.reason FROM deleted d
 JOIN inserted i ON i.id=d.id WHERE i.status='PENDING';
END;
"""),
        migrations.RunSQL("""
CREATE TRIGGER TR_credit_revision_immutable ON dbo.credit_request_revision INSTEAD OF UPDATE, DELETE AS
BEGIN SET NOCOUNT ON; THROW 51006, 'Request revisions are immutable.', 1; END;
"""),
    ]
