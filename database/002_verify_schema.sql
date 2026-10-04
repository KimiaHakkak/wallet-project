/* Run after 001_initial_schema.sql. All test data is rolled back. */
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

IF DB_NAME() <> N'CreditWallet' OR OBJECT_ID(N'dbo.wallet_balance', N'V') IS NULL
    THROW 51900, 'Install the CreditWallet schema before verification.', 1;
IF @@TRANCOUNT <> 0
    THROW 51901, 'Run verification without an existing transaction.', 1;
GO
CREATE PROCEDURE #verify_wallet_schema
    @test_name nvarchar(150),
    @test_sql nvarchar(max),
    @expected_error int = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    BEGIN TRY
        BEGIN TRANSACTION;
        DECLARE @suffix nvarchar(36) = CONVERT(nvarchar(36), NEWID());
        INSERT dbo.app_user(username, email, password)
            VALUES (N'test-' + @suffix, @suffix + N'@example.invalid', N'!unusable-test-password');
        DECLARE @user bigint = SCOPE_IDENTITY();
        INSERT dbo.wallet(user_id, credit_limit) VALUES (@user, 5000000);
        DECLARE @wallet bigint = SCOPE_IDENTITY();
        INSERT dbo.merchant(code, name) VALUES (@suffix, N'Test merchant');
        DECLARE @merchant bigint = SCOPE_IDENTITY();
        DECLARE @key uniqueidentifier = NEWID();
        INSERT dbo.wallet_transaction(wallet_id, merchant_id, idempotency_key, type, amount)
            VALUES (@wallet, @merchant, @key, 'PURCHASE', 800000);
        DECLARE @purchase bigint = SCOPE_IDENTITY();
        INSERT dbo.credit_limit_change(wallet_id, changed_by_id, old_limit, new_limit, reason)
            VALUES (@wallet, @user, 0, 5000000, N'Test initial assignment');

        EXEC sys.sp_executesql @test_sql,
            N'@user bigint, @wallet bigint, @merchant bigint, @purchase bigint, @key uniqueidentifier',
            @user, @wallet, @merchant, @purchase, @key;

        ROLLBACK TRANSACTION;
        IF @expected_error IS NOT NULL
            THROW 51902, 'Expected rejection did not occur.', 1;
        PRINT N'PASS: ' + @test_name;
    END TRY
    BEGIN CATCH
        DECLARE @actual_error int = ERROR_NUMBER();
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        IF @expected_error IS NOT NULL AND @actual_error = @expected_error
            PRINT N'PASS: ' + @test_name;
        ELSE
        BEGIN
            PRINT N'FAIL: ' + @test_name;
            THROW;
        END;
    END CATCH;
END;
GO
EXEC #verify_wallet_schema N'Purchase, repayment, refund, and balance calculation', N'
    IF NOT EXISTS (SELECT 1 FROM dbo.wallet_balance WHERE wallet_id = @wallet AND outstanding_debt = 800000 AND available_credit = 4200000)
        THROW 51910, ''Incorrect purchase balance.'', 1;
    INSERT dbo.payment_attempt(wallet_id, request_key, amount)
        VALUES (@wallet, NEWID(), 300000);
    DECLARE @payment bigint = SCOPE_IDENTITY();
    UPDATE dbo.payment_attempt SET status = ''SUCCEEDED'', completed_at = SYSUTCDATETIME() WHERE id = @payment;
    INSERT dbo.wallet_transaction(wallet_id, payment_attempt_id, idempotency_key, type, amount)
        VALUES (@wallet, @payment, NEWID(), ''REPAYMENT'', 300000);
    IF NOT EXISTS (SELECT 1 FROM dbo.wallet_balance WHERE wallet_id = @wallet AND outstanding_debt = 500000 AND available_credit = 4500000)
        THROW 51911, ''Incorrect repayment balance.'', 1;
    INSERT dbo.wallet_transaction(wallet_id, merchant_id, original_transaction_id, idempotency_key, type, amount)
        VALUES (@wallet, @merchant, @purchase, NEWID(), ''REFUND'', 100000);
    IF NOT EXISTS (SELECT 1 FROM dbo.wallet_balance WHERE wallet_id = @wallet AND outstanding_debt = 400000 AND available_credit = 4600000)
        THROW 51912, ''Incorrect refund balance.'', 1;
';

EXEC #verify_wallet_schema N'Empty wallet balance and multiple NULL payment references', N'
    DECLARE @suffix nvarchar(36) = CONVERT(nvarchar(36), NEWID());
    INSERT dbo.app_user(username, email, password) VALUES (@suffix, @suffix + N''@example.invalid'', N''!unusable'');
    DECLARE @other_user bigint = SCOPE_IDENTITY();
    INSERT dbo.wallet(user_id) VALUES (@other_user);
    DECLARE @other_wallet bigint = SCOPE_IDENTITY();
    IF NOT EXISTS (SELECT 1 FROM dbo.wallet_balance WHERE wallet_id = @other_wallet AND outstanding_debt = 0 AND available_credit = 0)
        THROW 51913, ''Incorrect empty wallet balance.'', 1;
    INSERT dbo.payment_attempt(wallet_id, request_key, amount) VALUES (@wallet, NEWID(), 100), (@wallet, NEWID(), 200);
    INSERT dbo.wallet_transaction(wallet_id, merchant_id, idempotency_key, type, amount)
        VALUES (@wallet, @merchant, NEWID(), ''PURCHASE'', 100);
';

EXEC #verify_wallet_schema N'One wallet per user', N'
    INSERT dbo.wallet(user_id) VALUES (@user);
', 2627;

EXEC #verify_wallet_schema N'Positive transaction amount', N'
    INSERT dbo.wallet_transaction(wallet_id, merchant_id, idempotency_key, type, amount)
        VALUES (@wallet, @merchant, NEWID(), ''PURCHASE'', 0);
', 547;

EXEC #verify_wallet_schema N'Whole rial amounts', N'
    INSERT dbo.payment_attempt(wallet_id, request_key, amount) VALUES (@wallet, NEWID(), 1.5);
', 547;

EXEC #verify_wallet_schema N'Purchase requires a merchant', N'
    INSERT dbo.wallet_transaction(wallet_id, idempotency_key, type, amount)
        VALUES (@wallet, NEWID(), ''PURCHASE'', 100);
', 547;

EXEC #verify_wallet_schema N'Duplicate transaction key rejected', N'
    INSERT dbo.wallet_transaction(wallet_id, merchant_id, idempotency_key, type, amount)
        VALUES (@wallet, @merchant, @key, ''PURCHASE'', 100);
', 2627;

EXEC #verify_wallet_schema N'Repayment must match payment amount', N'
    INSERT dbo.payment_attempt(wallet_id, request_key, amount)
        VALUES (@wallet, NEWID(), 300000);
    DECLARE @payment bigint = SCOPE_IDENTITY();
    UPDATE dbo.payment_attempt SET status = ''SUCCEEDED'', completed_at = SYSUTCDATETIME() WHERE id = @payment;
    INSERT dbo.wallet_transaction(wallet_id, payment_attempt_id, idempotency_key, type, amount)
        VALUES (@wallet, @payment, NEWID(), ''REPAYMENT'', 200000);
', 547;

EXEC #verify_wallet_schema N'Payment can be posted only once', N'
    INSERT dbo.payment_attempt(wallet_id, request_key, amount)
        VALUES (@wallet, NEWID(), 100);
    DECLARE @payment bigint = SCOPE_IDENTITY();
    UPDATE dbo.payment_attempt SET status = ''SUCCEEDED'', completed_at = SYSUTCDATETIME() WHERE id = @payment;
    INSERT dbo.wallet_transaction(wallet_id, payment_attempt_id, idempotency_key, type, amount)
        VALUES (@wallet, @payment, NEWID(), ''REPAYMENT'', 100);
    INSERT dbo.wallet_transaction(wallet_id, payment_attempt_id, idempotency_key, type, amount)
        VALUES (@wallet, @payment, NEWID(), ''REPAYMENT'', 100);
', 2601;

EXEC #verify_wallet_schema N'Refund must match original wallet', N'
    DECLARE @suffix nvarchar(36) = CONVERT(nvarchar(36), NEWID());
    INSERT dbo.app_user(username, email, password) VALUES (@suffix, @suffix + N''@example.invalid'', N''!unusable'');
    DECLARE @other_user bigint = SCOPE_IDENTITY();
    INSERT dbo.wallet(user_id) VALUES (@other_user);
    DECLARE @other_wallet bigint = SCOPE_IDENTITY();
    INSERT dbo.wallet_transaction(wallet_id, merchant_id, original_transaction_id, idempotency_key, type, amount)
        VALUES (@other_wallet, @merchant, @purchase, NEWID(), ''REFUND'', 100);
', 547;

EXEC #verify_wallet_schema N'Completed payment requires completion time', N'
    INSERT dbo.payment_attempt(wallet_id, request_key, amount, status) VALUES (@wallet, NEWID(), 100, ''SUCCEEDED'');
', 547;

EXEC #verify_wallet_schema N'Provider reference cannot be reused', N'
    DECLARE @reference nvarchar(36) = CONVERT(nvarchar(36), NEWID());
    INSERT dbo.payment_attempt(wallet_id, request_key, amount, provider_reference)
        VALUES (@wallet, NEWID(), 100, @reference), (@wallet, NEWID(), 100, @reference);
', 2601;

EXEC #verify_wallet_schema N'Posted transactions cannot be updated', N'
    UPDATE dbo.wallet_transaction SET amount = 1 WHERE id = @purchase;
', 51002;

EXEC #verify_wallet_schema N'Posted transactions cannot be deleted', N'
    DELETE dbo.wallet_transaction WHERE id = @purchase;
', 51002;

EXEC #verify_wallet_schema N'Credit limit history cannot be edited', N'
    UPDATE dbo.credit_limit_change SET reason = N''Changed'' WHERE wallet_id = @wallet;
', 51003;

EXEC #verify_wallet_schema N'Financial history prevents wallet deletion', N'
    DELETE dbo.wallet WHERE id = @wallet;
', 547;
GO
DROP PROCEDURE #verify_wallet_schema;
PRINT 'Schema verification finished. All test data was rolled back.';
GO
