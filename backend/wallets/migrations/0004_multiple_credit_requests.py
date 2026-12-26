from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("wallets", "0003_workflow_guards")]
    operations = [
        migrations.RunSQL("""
            DROP INDEX UX_credit_request_pending ON dbo.credit_request;
            CREATE INDEX IX_credit_request_pending ON dbo.credit_request(wallet_id, id)
            WHERE status = 'PENDING';
        """)
    ]
