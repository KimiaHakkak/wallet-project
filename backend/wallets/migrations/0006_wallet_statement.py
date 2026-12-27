from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [("wallets", "0005_request_revisions")]
    operations = [
        migrations.RunSQL(
            ["""
CREATE OR ALTER PROCEDURE dbo.WalletStatement
    @UserId bigint, @StartDate date, @EndDate date
AS
BEGIN
    SET NOCOUNT ON;
    IF @StartDate IS NULL OR @EndDate IS NULL OR @StartDate < '19000101'
       OR @EndDate >= '99991231' OR DATEDIFF(day,@StartDate,@EndDate) NOT BETWEEN 0 AND 365
        THROW 51020, 'Invalid statement period.', 1;

    -- Convert local midnight boundaries once so the wallet/date index remains usable.
    DECLARE @First datetime2 = CAST(@StartDate AS datetime2) AT TIME ZONE 'Iran Standard Time' AT TIME ZONE 'UTC',
            @After datetime2 = CAST(DATEADD(day,1,@EndDate) AS datetime2) AT TIME ZONE 'Iran Standard Time' AT TIME ZONE 'UTC';

    ;WITH days AS (
        SELECT @StartDate AS day_key
        UNION ALL
        SELECT DATEADD(day,1,day_key) FROM days WHERE day_key < @EndDate
    ), totals AS (
        SELECT local_day,
               SUM(CASE WHEN t.type = 'PURCHASE' THEN t.amount ELSE 0 END) AS purchases,
               SUM(CASE WHEN t.type = 'REPAYMENT' THEN t.amount ELSE 0 END) AS repayments,
               SUM(CASE WHEN t.type = 'REFUND' THEN t.amount ELSE 0 END) AS refunds
        FROM dbo.wallet AS w
        JOIN dbo.wallet_transaction AS t ON t.wallet_id = w.id
        CROSS APPLY (VALUES (CAST(t.posted_at AT TIME ZONE 'UTC' AT TIME ZONE 'Iran Standard Time' AS date))) AS local_time(local_day)
        WHERE w.user_id = @UserId AND t.posted_at >= @First AND t.posted_at < @After
        GROUP BY local_day
    )
    SELECT day_key, ISNULL(purchases,0) AS purchases, ISNULL(repayments,0) AS repayments, ISNULL(refunds,0) AS refunds
    FROM days LEFT JOIN totals ON local_day = day_key
    ORDER BY day_key OPTION (MAXRECURSION 366);
END;
"""],
            reverse_sql="DROP PROCEDURE IF EXISTS dbo.WalletStatement",
        ),
    ]
