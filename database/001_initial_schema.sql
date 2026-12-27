/* Credit Wallet v1 - SQL Server 2016 SP1 or later.
   Run the entire file in SSMS. No SQL authentication credentials are required.
   This initial migration refuses to overwrite an existing application schema.
*/
USE [master];
GO
IF DB_ID(N'CreditWallet') IS NULL
    EXEC(N'CREATE DATABASE [CreditWallet]');
GO
USE [CreditWallet];
GO
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET ARITHABORT ON;
SET NUMERIC_ROUNDABORT OFF;

IF DB_NAME() <> N'CreditWallet'
    THROW 51000, 'Run this migration only in CreditWallet.', 1;

BEGIN TRY
    BEGIN TRANSACTION;

    IF EXISTS (SELECT 1 FROM sys.tables WHERE is_ms_shipped = 0)
        THROW 51001, 'CreditWallet already contains tables. Initial migration cancelled; no existing tables were changed.', 1;

    -- Field names intentionally follow Django authentication conventions.
    -- Django must hash passwords; SQL must never receive plaintext passwords here.
    CREATE TABLE dbo.app_user (
        id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_app_user PRIMARY KEY,
        username nvarchar(150) NOT NULL,
        email nvarchar(254) NOT NULL,
        password nvarchar(128) NOT NULL,
        first_name nvarchar(150) NOT NULL CONSTRAINT DF_user_first_name DEFAULT N'',
        last_name nvarchar(150) NOT NULL CONSTRAINT DF_user_last_name DEFAULT N'',
        is_active bit NOT NULL CONSTRAINT DF_user_active DEFAULT 1,
        is_staff bit NOT NULL CONSTRAINT DF_user_staff DEFAULT 0,
        is_superuser bit NOT NULL CONSTRAINT DF_user_superuser DEFAULT 0,
        last_login datetime2(6) NULL,
        date_joined datetime2(6) NOT NULL CONSTRAINT DF_user_joined DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_user_username UNIQUE (username),
        CONSTRAINT UQ_user_email UNIQUE (email),
        CONSTRAINT CK_user_username CHECK (LEN(LTRIM(RTRIM(username))) > 0),
        CONSTRAINT CK_user_email CHECK (LEN(LTRIM(RTRIM(email))) > 0),
        CONSTRAINT CK_user_password CHECK (LEN(password) > 0)
    );

    CREATE TABLE dbo.wallet (
        id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_wallet PRIMARY KEY,
        user_id bigint NOT NULL,
        credit_limit decimal(19,2) NOT NULL CONSTRAINT DF_wallet_limit DEFAULT 0,
        currency char(3) NOT NULL CONSTRAINT DF_wallet_currency DEFAULT 'IRR',
        status varchar(10) NOT NULL CONSTRAINT DF_wallet_status DEFAULT 'ACTIVE',
        created_at datetime2(6) NOT NULL CONSTRAINT DF_wallet_created DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_wallet_user UNIQUE (user_id),
        CONSTRAINT FK_wallet_user FOREIGN KEY (user_id) REFERENCES dbo.app_user(id),
        CONSTRAINT CK_wallet_limit CHECK (credit_limit >= 0 AND credit_limit = FLOOR(credit_limit)),
        CONSTRAINT CK_wallet_currency CHECK (currency = 'IRR'),
        CONSTRAINT CK_wallet_status CHECK (status IN ('ACTIVE', 'FROZEN', 'CLOSED'))
    );

    CREATE TABLE dbo.merchant (
        id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_merchant PRIMARY KEY,
        code nvarchar(50) NOT NULL,
        name nvarchar(200) NOT NULL,
        is_active bit NOT NULL CONSTRAINT DF_merchant_active DEFAULT 1,
        created_at datetime2(6) NOT NULL CONSTRAINT DF_merchant_created DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_merchant_code UNIQUE (code),
        CONSTRAINT CK_merchant_code CHECK (LEN(LTRIM(RTRIM(code))) > 0),
        CONSTRAINT CK_merchant_name CHECK (LEN(LTRIM(RTRIM(name))) > 0)
    );

    CREATE TABLE dbo.payment_attempt (
        id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_payment_attempt PRIMARY KEY,
        wallet_id bigint NOT NULL,
        request_key uniqueidentifier NOT NULL,
        provider nvarchar(50) NOT NULL CONSTRAINT DF_payment_provider DEFAULT N'SIMULATOR',
        provider_reference nvarchar(150) NULL,
        amount decimal(19,2) NOT NULL,
        status varchar(12) NOT NULL CONSTRAINT DF_payment_status DEFAULT 'PENDING',
        created_at datetime2(6) NOT NULL CONSTRAINT DF_payment_created DEFAULT SYSUTCDATETIME(),
        completed_at datetime2(6) NULL,
        CONSTRAINT FK_payment_wallet FOREIGN KEY (wallet_id) REFERENCES dbo.wallet(id),
        CONSTRAINT UQ_payment_request UNIQUE (request_key),
        -- Supports a composite FK ensuring that a repayment matches its payment.
        CONSTRAINT UQ_payment_match UNIQUE (id, wallet_id, amount),
        CONSTRAINT CK_payment_amount CHECK (amount > 0 AND amount = FLOOR(amount)),
        CONSTRAINT CK_payment_provider CHECK (LEN(LTRIM(RTRIM(provider))) > 0),
        CONSTRAINT CK_payment_reference CHECK (provider_reference IS NULL OR LEN(LTRIM(RTRIM(provider_reference))) > 0),
        CONSTRAINT CK_payment_state CHECK (
            (status = 'PENDING' AND completed_at IS NULL)
            OR (status IN ('SUCCEEDED', 'FAILED', 'CANCELLED') AND completed_at IS NOT NULL)
        ),
        CONSTRAINT CK_payment_time CHECK (completed_at IS NULL OR completed_at >= created_at)
    );

    CREATE UNIQUE INDEX UX_payment_provider_reference
        ON dbo.payment_attempt(provider, provider_reference)
        WHERE provider_reference IS NOT NULL;
    CREATE INDEX IX_payment_wallet_created
        ON dbo.payment_attempt(wallet_id, created_at DESC, id DESC)
        INCLUDE (amount, status);

    -- Only posted financial events belong here. Pending and failed payments
    -- stay in payment_attempt and do not change debt.
    CREATE TABLE dbo.wallet_transaction (
        id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_wallet_transaction PRIMARY KEY,
        wallet_id bigint NOT NULL,
        merchant_id bigint NULL,
        original_transaction_id bigint NULL,
        payment_attempt_id bigint NULL,
        idempotency_key uniqueidentifier NOT NULL,
        type varchar(10) NOT NULL,
        amount decimal(19,2) NOT NULL,
        posted_at datetime2(6) NOT NULL CONSTRAINT DF_transaction_posted DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_transaction_wallet FOREIGN KEY (wallet_id) REFERENCES dbo.wallet(id),
        CONSTRAINT FK_transaction_merchant FOREIGN KEY (merchant_id) REFERENCES dbo.merchant(id),
        CONSTRAINT UQ_transaction_idempotency UNIQUE (idempotency_key),
        CONSTRAINT UQ_transaction_original_match UNIQUE (id, wallet_id, merchant_id),
        CONSTRAINT FK_transaction_original FOREIGN KEY (original_transaction_id, wallet_id, merchant_id)
            REFERENCES dbo.wallet_transaction(id, wallet_id, merchant_id),
        CONSTRAINT FK_transaction_payment FOREIGN KEY (payment_attempt_id, wallet_id, amount)
            REFERENCES dbo.payment_attempt(id, wallet_id, amount),
        CONSTRAINT CK_transaction_amount CHECK (amount > 0 AND amount = FLOOR(amount)),
        CONSTRAINT CK_transaction_not_self CHECK (original_transaction_id IS NULL OR original_transaction_id <> id),
        CONSTRAINT CK_transaction_shape CHECK (
            (type = 'PURCHASE' AND merchant_id IS NOT NULL AND original_transaction_id IS NULL AND payment_attempt_id IS NULL)
            OR (type = 'REPAYMENT' AND merchant_id IS NULL AND original_transaction_id IS NULL AND payment_attempt_id IS NOT NULL)
            OR (type = 'REFUND' AND merchant_id IS NOT NULL AND original_transaction_id IS NOT NULL AND payment_attempt_id IS NULL)
        )
    );

    -- A normal UNIQUE constraint would allow only one NULL in SQL Server.
    CREATE UNIQUE INDEX UX_transaction_payment
        ON dbo.wallet_transaction(payment_attempt_id)
        WHERE payment_attempt_id IS NOT NULL;
    CREATE INDEX IX_transaction_wallet_posted
        ON dbo.wallet_transaction(wallet_id, posted_at DESC, id DESC)
        INCLUDE (type, amount, merchant_id);
    CREATE INDEX IX_transaction_original
        ON dbo.wallet_transaction(original_transaction_id)
        INCLUDE (amount)
        WHERE original_transaction_id IS NOT NULL;
    CREATE INDEX IX_transaction_merchant
        ON dbo.wallet_transaction(merchant_id, posted_at DESC)
        WHERE merchant_id IS NOT NULL;

    CREATE TABLE dbo.credit_limit_change (
        id bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_credit_limit_change PRIMARY KEY,
        wallet_id bigint NOT NULL,
        changed_by_id bigint NOT NULL,
        old_limit decimal(19,2) NOT NULL,
        new_limit decimal(19,2) NOT NULL,
        reason nvarchar(500) NOT NULL,
        created_at datetime2(6) NOT NULL CONSTRAINT DF_limit_change_created DEFAULT SYSUTCDATETIME(),
        CONSTRAINT FK_limit_change_wallet FOREIGN KEY (wallet_id) REFERENCES dbo.wallet(id),
        CONSTRAINT FK_limit_change_actor FOREIGN KEY (changed_by_id) REFERENCES dbo.app_user(id),
        CONSTRAINT CK_limit_change_values CHECK (
            old_limit >= 0 AND new_limit >= 0 AND old_limit <> new_limit
            AND old_limit = FLOOR(old_limit) AND new_limit = FLOOR(new_limit)
        ),
        CONSTRAINT CK_limit_change_reason CHECK (LEN(LTRIM(RTRIM(reason))) > 0)
    );
    CREATE INDEX IX_limit_change_wallet_created
        ON dbo.credit_limit_change(wallet_id, created_at DESC, id DESC);
    CREATE INDEX IX_limit_change_actor ON dbo.credit_limit_change(changed_by_id);

    EXEC(N'CREATE VIEW dbo.wallet_balance AS
        SELECT w.id AS wallet_id, w.user_id, w.currency, w.status, w.credit_limit,
            COALESCE(t.outstanding_debt, CONVERT(decimal(38,2), 0)) AS outstanding_debt,
            w.credit_limit - COALESCE(t.outstanding_debt, CONVERT(decimal(38,2), 0)) AS available_credit
        FROM dbo.wallet AS w
        LEFT JOIN (
            SELECT wallet_id,
                SUM(CASE WHEN type = ''PURCHASE'' THEN amount ELSE -amount END) AS outstanding_debt
            FROM dbo.wallet_transaction
            GROUP BY wallet_id
        ) AS t ON t.wallet_id = w.id;');

    EXEC(N'CREATE TRIGGER dbo.TR_transaction_immutable
        ON dbo.wallet_transaction
        INSTEAD OF UPDATE, DELETE
        AS
        BEGIN
            SET NOCOUNT ON;
            THROW 51002, ''Posted transactions cannot be updated or deleted.'', 1;
        END;');

    EXEC(N'CREATE TRIGGER dbo.TR_limit_change_immutable
        ON dbo.credit_limit_change
        INSTEAD OF UPDATE, DELETE
        AS
        BEGIN
            SET NOCOUNT ON;
            THROW 51003, ''Credit limit audit records cannot be updated or deleted.'', 1;
        END;');

    EXEC(N'CREATE OR ALTER PROCEDURE dbo.WalletStatement
    @UserId bigint, @StartDate date, @EndDate date
AS
BEGIN
    SET NOCOUNT ON;
    IF @StartDate IS NULL OR @EndDate IS NULL OR @StartDate < ''19000101''
       OR @EndDate >= ''99991231'' OR DATEDIFF(day,@StartDate,@EndDate) NOT BETWEEN 0 AND 365
        THROW 51020, ''Invalid statement period.'', 1;

    -- Convert local midnight boundaries once so the wallet/date index remains usable.
    DECLARE @First datetime2 = CAST(@StartDate AS datetime2) AT TIME ZONE ''Iran Standard Time'' AT TIME ZONE ''UTC'',
            @After datetime2 = CAST(DATEADD(day,1,@EndDate) AS datetime2) AT TIME ZONE ''Iran Standard Time'' AT TIME ZONE ''UTC'';

    ;WITH days AS (
        SELECT @StartDate AS day_key
        UNION ALL
        SELECT DATEADD(day,1,day_key) FROM days WHERE day_key < @EndDate
    ), totals AS (
        SELECT local_day,
               SUM(CASE WHEN t.type = ''PURCHASE'' THEN t.amount ELSE 0 END) AS purchases,
               SUM(CASE WHEN t.type = ''REPAYMENT'' THEN t.amount ELSE 0 END) AS repayments,
               SUM(CASE WHEN t.type = ''REFUND'' THEN t.amount ELSE 0 END) AS refunds
        FROM dbo.wallet AS w
        JOIN dbo.wallet_transaction AS t ON t.wallet_id = w.id
        CROSS APPLY (VALUES (CAST(t.posted_at AT TIME ZONE ''UTC'' AT TIME ZONE ''Iran Standard Time'' AS date))) AS local_time(local_day)
        WHERE w.user_id = @UserId AND t.posted_at >= @First AND t.posted_at < @After
        GROUP BY local_day
    )
    SELECT day_key, ISNULL(purchases,0) AS purchases, ISNULL(repayments,0) AS repayments, ISNULL(refunds,0) AS refunds
    FROM days LEFT JOIN totals ON local_day = day_key
    ORDER BY day_key OPTION (MAXRECURSION 366);
END;');

    COMMIT TRANSACTION;
    PRINT 'CreditWallet schema created successfully: 6 application tables, 1 balance view, 1 statement procedure, 2 immutability triggers.';
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
GO
