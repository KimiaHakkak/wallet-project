# Understanding your backend: a guide for a JavaScript developer

**Project:** Credit Wallet  
**Audience:** You know JavaScript, but have not learned Python yet.  
**Scope:** This explains the backend that is actually in this repository, including refunds and transaction search.

Read sections 1–5 first. Then follow the purchase in section 6 with the source code open.
You do not need to memorize every Django feature before you can understand this app.

This guide does not start either server or change the database.

## Contents

1. [The big picture](#1-the-big-picture)
2. [A map of the files](#2-a-map-of-the-files)
3. [The Python you need first](#3-the-python-you-need-first)
4. [Django models and SQL Server](#4-django-models-and-sql-server)
5. [URLs, views, middleware, and decorators](#5-urls-views-middleware-and-decorators)
6. [Follow one purchase from beginning to end](#6-follow-one-purchase-from-beginning-to-end)
7. [Registration, login, sessions, and CSRF](#7-registration-login-sessions-and-csrf)
8. [Credit, repayments, and refunds](#8-credit-repayments-and-refunds)
9. [Transactions, locking, and duplicate requests](#9-transactions-locking-and-duplicate-requests)
10. [History, searching, and pagination](#10-history-searching-and-pagination)
11. [Configuration and the database connection](#11-configuration-and-the-database-connection)
12. [Migrations: the important exception in this project](#12-migrations-the-important-exception-in-this-project)
13. [Commands and verification](#13-commands-and-verification)
14. [Where to make future changes](#14-where-to-make-future-changes)
15. [A small learning plan](#15-a-small-learning-plan)
16. [What is still a demo](#16-what-is-still-a-demo)
17. [Glossary and self-check](#17-glossary-and-self-check)

## 1. The big picture

The frontend displays the interface. The backend decides what the user is allowed to do.
SQL Server stores the results.

When you click **Confirm purchase**, React does not directly update a SQL table.
It sends an HTTP request to Django. Django validates the request, checks your identity
and credit, and records the purchase in SQL Server. It then returns JSON.

```text
React interface
    |
    | HTTP request containing JSON
    v
Vite development proxy (/api)
    |
    v
Django middleware → URL routing → view → service
                                         |
                                         v
                              Django ORM / parameterized SQL
                                         |
                                         v
                         mssql-django → pyodbc → ODBC driver
                                         |
                                         v
                                     SQL Server
                                         |
                       JSON response ← result
                                         |
                                         v
                           React updates the interface
```

**HTTP** is the request/response protocol. **JSON** is the format of the data we exchange.
An **API endpoint** is an address such as `/api/purchases/` that accepts a particular kind of request.

Our frontend normally runs at `http://127.0.0.1:5173`.
Django normally runs at `http://127.0.0.1:8000`.

Vite forwards requests beginning with `/api` to Django.
From the browser's perspective, the interface and API use the same origin.
That makes development simpler for cookies and CSRF protection.

If you have used Express, these responsibilities may look familiar:

| In an Express-style application | In this Django application |
|---|---|
| Router configuration | `urls.py` |
| Controller/request handler | A function in `views.py` |
| Business-logic helper | A function in `services.py` |
| Database model/query library | Django models and ORM |
| Request middleware | Django `MIDDLEWARE` |
| `res.json(...)` | `JsonResponse(...)` |
| `req.body` after JSON parsing | Our `body(request)` helper |
| `req.query` | `request.GET` |

Knowing JavaScript does not require knowing Express; the table is only a comparison.

We use **ordinary Django JSON views**. We have not installed Django REST Framework.
The word “view” here means a backend request handler, not a React component.

## 2. A map of the files

```text
backend/
├── .venv/                         Installed Python environment and packages
├── .django-secret                 Local secret; ignored by Git
├── requirements.txt              Direct Python dependencies
├── manage.py                     Django command-line entry point
├── config/
│   ├── __init__.py               Marks a Python package
│   ├── settings.py               App configuration and SQL Server connection
│   ├── urls.py                   Root URL routes
│   ├── wsgi.py                   Server entry point for WSGI
│   └── asgi.py                   Server entry point for ASGI
└── wallets/
    ├── __init__.py
    ├── apps.py                   Registers this Django app
    ├── models.py                 Six existing table mappings plus two workflow models
    ├── fields.py                 SQL Server UUID compatibility
    ├── urls.py                   Wallet API routes
    ├── views.py                  HTTP parsing, authentication, responses
    ├── services.py               Credit and transaction rules
    ├── migrations/
    │   ├── __init__.py
    │   └── 0001_initial.py       Initial model-state record
    └── management/
        ├── __init__.py
        └── commands/
            ├── __init__.py
            ├── seed_demo.py     Create sample merchants
            └── verify_demo.py   Integration checks with rollback
```

**Project versus app:** `config` holds configuration for the entire Django project.
`wallets` is a Django “app”: a Python package containing one area of functionality.
A Django project can contain several apps; ours currently has one custom app.

**Files you should read first:**

1. [Wallet routes](../backend/wallets/urls.py)
2. [Request handlers](../backend/wallets/views.py)
3. [Business rules](../backend/wallets/services.py)
4. [Database mappings](../backend/wallets/models.py)

The original table definitions, constraints, and triggers live in
[the SQL schema script](../database/001_initial_schema.sql).

Do not edit code inside `.venv`: it belongs to installed dependencies.
The `__pycache__` directories Python creates are generated caches, not application source.

## 3. The Python you need first

The examples in this section teach syntax. They are not additional files you need to create.

### Variables and basic values

JavaScript:

```javascript
const username = "Kimia";
let amount = 800000;
const active = true;
const merchant = null;
```

Python:

```python
username = "Kimia"
amount = 800000
active = True
merchant = None
```

Python uses `True`, `False`, and `None`.
There is no `let` or `const` declaration. Names can be reassigned.

`#` begins a comment:

```python
# This line explains the code.
amount = 800000
```

Triple-quoted strings often document modules, classes, or functions:

```python
"""Financial writes use one SQL transaction and the same per-wallet lock."""
```

That string at the top of `services.py` is a **docstring**.

### Indentation replaces braces

JavaScript:

```javascript
if (amount <= 0) {
  throw new Error("Amount must be greater than zero.");
}
```

Python:

```python
if amount <= 0:
    raise ValueError("Amount must be greater than zero.")
```

The colon starts the block. The four-space indentation puts the next line inside it.
Indentation is part of Python's syntax.

```python
if amount > 0:
    print("Positive")
else:
    print("Not positive")
```

Python uses `elif` for JavaScript's `else if`.

### Functions and keyword arguments

JavaScript:

```javascript
function availableCredit(limit, debt) {
  return limit - debt;
}
```

Python:

```python
def available_credit(limit, debt):
    return limit - debt
```

`def` means “define a function.”

Python code generally uses `snake_case`, while JavaScript often uses `camelCase`.

In our backend:

```python
WalletTransaction.objects.create(
    wallet=wallet,
    type="PURCHASE",
    amount=amount,
)
```

These are **keyword arguments**: the names say which parameter receives each value.
They are not assignment statements changing local variables.

A rough JavaScript analogy is passing an options object:

```javascript
createTransaction({ wallet, type: "PURCHASE", amount });
```

Python keyword arguments and JavaScript objects are different language features,
but they serve a similar readability purpose here.

### Dictionaries, lists, and missing values

Python dictionaries resemble JavaScript objects used as key/value maps.

```python
payload = {"amount": "800000", "merchant_id": "1"}

payload["amount"]       # "800000"
payload.get("amount")  # "800000"
payload.get("missing") # None
```

Using `payload["missing"]` would raise `KeyError`.
Using `.get("missing")` returns `None`, or a default you supply:

```python
page = payload.get("page", "1")
```

A Python dictionary does **not** let you read these keys as `payload.amount`.
A Django model instance, however, does use attributes such as `wallet.credit_limit`.

Lists resemble JavaScript arrays:

```python
types = ["PURCHASE", "REPAYMENT", "REFUND"]
first_type = types[0]
first_two = types[:2]
```

Slices exclude their end index. `items[20:40]` selects positions 20 through 39.

### Conditions and operators

| JavaScript | Python | Meaning |
|---|---|---|
| `&&` | `and` | Both conditions |
| `\|\|` | `or` | Either condition |
| `!` | `not` | Negation |
| `===` | Usually `==` | Value comparison; semantics are not identical |
| `value === null` | `value is None` | No value |
| `array.includes(x)` | `x in items` | Membership |
| `condition ? a : b` | `a if condition else b` | Conditional expression |

Do not replace Python `==` with `is`: `is` checks object identity.

An important difference: empty Python lists and dictionaries are false in conditions.
Empty JavaScript arrays and objects are truthy.

Our code uses:

```python
total or Decimal(0)
```

If `total` is `None` or zero, the expression gives decimal zero.

### Imports and modules

A `.py` file is a Python **module**.

```python
from decimal import Decimal
from django.db import transaction
from .models import Wallet
```

These import:

- `Decimal` from Python's standard library.
- `transaction` from Django.
- `Wallet` from our own `models.py`.

The leading dot in `.models` means “inside the current package.”

Conceptually this resembles JavaScript `import`, though the syntax and module systems differ.
The empty `__init__.py` files mark the directories we use as Python packages.

### Classes, inheritance, and self

From our code:

```python
class WalletError(Exception):
    def __init__(self, message, status=400):
        self.message = message
        self.status = status
        super().__init__(message)
```

Read this as:

1. Create a class named `WalletError`.
2. Inherit from Python's `Exception` class.
3. `__init__` initializes a new instance, like a JavaScript constructor.
4. `self` is the current instance, roughly like JavaScript's `this`.
5. Store the message and HTTP status on that instance.
6. Initialize the parent exception with `super()`.

Unlike JavaScript's ordinary `this`, `self` is an explicit method parameter.
Python supplies it when you call the method on an object.

### Exceptions

JavaScript uses `throw`, `try`, and `catch`. Python uses `raise`, `try`, and `except`.

```python
try:
    amount = parse_amount(payload.get("amount"))
except WalletError as exc:
    print(exc.message)
```

Our service raises an error when a rule fails.
Our view wrapper catches expected errors and converts them to JSON.

### Tuples and unpacking

Our purchase service returns:

```python
return entry, True
```

That is a two-item **tuple**. The view unpacks it:

```python
entry, created = post_transaction(request.user, "PURCHASE", body(request))
```

It is similar in usage to:

```javascript
const [entry, created] = postTransaction(user, "PURCHASE", payload);
```

A tuple is an ordered container whose elements cannot be reassigned.

### List comprehensions

This actual expression:

```python
[serialize_entry(entry) for entry in entries]
```

means “make a list by serializing each entry.”

Its JavaScript equivalent is approximately:

```javascript
entries.map(entry => serializeEntry(entry));
```

A filter can also be included:

```python
[e.pk for e in entries if e.type == "PURCHASE"]
```

This resembles `.filter(...).map(...)`.

### More syntax you will meet

- `len(value)`: length, like `.length` for strings or arrays.
- `isinstance(value, str)`: check that a value is a string.
- `str(value)`: turn a value into a string.
- `int(value)`: convert a suitable value to an integer.
- `.strip()`: remove surrounding whitespace, similar to `.trim()`.
- `f"Hello {username}"`: formatted string, similar to a JS template literal.
- `**extra`: collect or expand keyword arguments, somewhat like object rest/spread.
- `*args`: collect or expand positional arguments, somewhat like array rest/spread.
- `//`: integer floor division; `21 // 20` is `1`.
- `2**63`: exponentiation.
- `r"[0-9]{1,17}"`: raw string used here for a regular expression.

The backend is written with **synchronous** Django functions. You do not add `await`
to its ordinary ORM queries just because JavaScript database libraries often need it.

## 4. Django models and SQL Server

Open [models.py](../backend/wallets/models.py).

The **ORM**, or object-relational mapper, lets Python code represent rows and express queries.
It translates many model operations into SQL.

A model class represents a table. A model instance represents a row.

```python
class Merchant(models.Model):
    code = models.CharField(max_length=50, unique=True)
    name = models.CharField(max_length=200)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "merchant"
        managed = False
```

The fields describe the columns. `Meta` supplies configuration.

Notice `default=timezone.now`, without parentheses. We pass the function so Django
can call it when a new object needs a timestamp. Calling `timezone.now()` in the
field definition would calculate a value when the module loads.

### Our six original model classes

| Python class | Existing SQL table | Purpose |
|---|---|---|
| `User` | `app_user` | Account and password hash |
| `Wallet` | `wallet` | Owner, credit limit, currency, status |
| `Merchant` | `merchant` | Where demo credit can be spent |
| `PaymentAttempt` | `payment_attempt` | Repayment processing record |
| `WalletTransaction` | `wallet_transaction` | Posted purchases, repayments, refunds |
| `CreditLimitChange` | `credit_limit_change` | Audit trail for credit-limit changes |

The `id` primary key is provided by Django's model machinery even when it is not explicitly
written in the class. Our default is `BigAutoField`, matching the existing bigint identities.
`entry.pk` refers to the primary key; for these models it is `entry.id`.

### Relationships

```python
user = models.OneToOneField(User, on_delete=models.PROTECT)
```

One wallet belongs to one user, and a user can have at most one wallet.

```python
wallet = models.ForeignKey(Wallet, on_delete=models.PROTECT)
```

Many transaction rows can reference the same wallet.

For a foreign key named `wallet`:

- `entry.wallet` gets the related model object.
- `entry.wallet_id` is the underlying key value.
- Accessing `entry.wallet` can run another query unless that relationship was loaded already.

`PROTECT` prevents certain ORM deletions of objects that have dependent records.
The SQL foreign keys also protect references at the database level.
Neither replaces the SQL triggers that reject edits/deletions of financial history.

`ForeignKey("self", ...)` lets a refund reference another transaction: its original purchase.

### Reading and writing

```python
Merchant.objects.filter(is_active=True)
```

This creates a **QuerySet**, a description of a database query. It is generally lazy:
SQL is run when the results are needed.

```python
Wallet.objects.get(user=user)
```

Expect exactly one row. `.get()` raises an exception if no row exists or more than one matches.

```python
WalletTransaction.objects.filter(idempotency_key=key).first()
```

Return the first matching row, or `None`.

```python
Merchant.objects.filter(pk=merchant_id, is_active=True).exists()
```

Ask whether at least one matching row exists.

```python
WalletTransaction.objects.create(
    wallet=wallet,
    merchant_id=merchant_id,
    idempotency_key=key,
    type="PURCHASE",
    amount=amount,
)
```

Insert a new row immediately. This is not just constructing an in-memory object.

```python
wallet.credit_limit = 5000000
wallet.save(update_fields=["credit_limit"])
```

Change an attribute, then save that field to SQL Server.

**Important:** model declarations do not make all validation automatic.
Django does not automatically call `full_clean()` on every `save()`.
We explicitly validate request input, enforce business rules in services, and retain SQL constraints.

### Why managed=False matters

`managed=False` means Django migrations do not manage the lifecycle of these existing tables.
It does **not** make the models read-only. ORM queries and inserts still work.

We created the six tables with SQL before integrating Django, so SQL scripts remain
responsible for their schema. See section 12 before changing a model field.

## 5. URLs, views, middleware, and decorators

### Routes: choosing a handler

[config/urls.py](../backend/config/urls.py) contains:

```python
urlpatterns = [path("api/", include("wallets.urls"))]
```

It forwards routes starting with `api/` to [wallets/urls.py](../backend/wallets/urls.py).

That file contains:

```python
path("purchases/", views.purchase)
```

Together, these produce `/api/purchases/`.

| Method | Endpoint | Handler |
|---|---|---|
| GET | `/api/session/` | `session` |
| POST | `/api/register/` | `register` |
| POST | `/api/login/` | `sign_in` |
| POST | `/api/logout/` | `sign_out` |
| GET | `/api/wallet/` | `summary` |
| POST | `/api/purchases/` | `purchase` |
| POST | `/api/repayments/` | `repay` |
| POST | `/api/refunds/` | `refund` |
| GET | `/api/transactions/` | `history` |

GET reads data. POST submits an action. Opening a POST-only endpoint in a browser address
bar sends GET, so a `405 Method Not Allowed` response is expected.

### A small view

From [views.py](../backend/wallets/views.py):

```python
@require_POST
@endpoint()
def purchase(request):
    entry, created = post_transaction(request.user, "PURCHASE", body(request))
    return JsonResponse({"transaction": serialize_entry(entry)}, status=201 if created else 200)
```

The view's job is to connect HTTP to the business logic.

- `request` contains request data and context.
- `request.user` identifies the authenticated user.
- `body(request)` parses and validates the JSON object.
- `post_transaction(...)` applies the purchase rules.
- `serialize_entry(...)` makes a JSON-friendly dictionary.
- `JsonResponse` sends JSON with the chosen HTTP status.

### Decorators are function wrappers

A Python decorator is a function that takes another function and returns a replacement.
It is not a comment or annotation that Python ignores.

This:

```python
@require_POST
@endpoint()
def purchase(request):
    ...
```

is conceptually equivalent to:

```python
purchase = require_POST(endpoint()(purchase))
```

The bottom decorator wraps the function first. At request time the outer wrapper runs first.

- `require_POST` rejects the wrong HTTP method.
- Our `endpoint()` checks authentication and translates expected errors into JSON.
- `endpoint(False)` allows anonymous requests, needed for login and registration.

Inside `endpoint`, `decorate` receives the view and `wrapped` is the replacement function.
This resembles a JavaScript higher-order function returning a closure.

`@wraps(view)` preserves useful metadata such as the original function's name.

### Middleware runs around views

Middleware participates in handling requests and responses before or after the view.

We configure:

- `SecurityMiddleware`: Django's security-related request/response behavior.
- `SessionMiddleware`: provides `request.session`.
- `CommonMiddleware`: standard request handling, including applicable URL normalization.
- `CsrfViewMiddleware`: checks CSRF protection for unsafe requests.
- `AuthenticationMiddleware`: supplies `request.user` using the session.

A request may be rejected before our view runs, for example if its CSRF token is missing.

### Input and error handling

`body(request)` checks that the content type is JSON, decodes the body with `json.loads`,
and requires a dictionary. A valid JSON list such as `[]` is still rejected.

`json.loads` is similar to `JSON.parse`. JSON becomes ordinary Python values:
objects become dictionaries, arrays become lists, and `null` becomes `None`.

Typical responses:

| Status | Meaning here |
|---|---|
| 200 | Read succeeded, login/logout succeeded, or a financial request was replayed |
| 201 | A new account or transaction was created |
| 400 | Validation or business-rule failure |
| 401 | Sign-in required or credentials incorrect |
| 403 | CSRF failure or demo operation disabled |
| 404 | Requested purchase/wallet not found |
| 405 | Wrong HTTP method |
| 409 | Duplicate/conflicting request, account, or wallet state |
| 415 | Request was not sent as JSON |
| 503 | A database operational error |

The wrapper catches several expected exception types. It does not catch every programming error.
An unexpected bug can still result in a 500 response.

Its message for `IntegrityError` is deliberately general; not every possible SQL constraint
failure has a separate user-friendly message yet.

## 6. Follow one purchase from beginning to end

Imagine a logged-in user with a 5,000,000-rial limit and zero debt buys something for 800,000 rials.

### Step A: React sends the request

Illustrative request data:

```json
{
  "amount": "800000",
  "merchant_id": "1",
  "idempotency_key": "84b6d3c9-2441-4e8f-8ef2-5e7b8e6d9901"
}
```

The merchant ID above is only an example; actual database IDs may differ.

The frontend sends this to `POST /api/purchases/`, together with the session cookie
and a CSRF header.

Notice that **amount is a string**. The backend requires that contract.
The backend also selects the wallet from the session's user; the client does not choose a wallet ID.

### Step B: Django finds the view and parses the body

The route points to `purchase`. Its decorators enforce POST and authentication.
`body(request)` returns a Python dictionary.

### Step C: Validate the amount

`parse_amount` checks:

```python
if not isinstance(value, str) or not re.fullmatch(r"[0-9]{1,17}", value):
    raise WalletError("Enter a positive whole number of rials.")
```

Read the expression as:

- Reject anything that is not a string.
- Reject strings that are not entirely 1–17 ASCII digits.

Then:

```python
amount = Decimal(value)
if amount <= 0:
    raise WalletError("Amount must be greater than zero.")
```

`"800000"` succeeds. `"0"`, `"-1"`, `"1.5"`, and JSON number `800000` are rejected.

The frontend converts Persian/Arabic digits to ASCII before submitting.
The backend itself still expects the ASCII string format.

**Why Decimal?** JavaScript `Number` and Python `float` use binary floating-point arithmetic.
That can introduce decimal rounding artifacts. Python's `Decimal`, constructed from a string,
and SQL Server's `decimal` type keep these money values exact.

### Step D: Validate identifiers and lock the wallet

The service parses the UUID request key and checks the merchant ID.
Then it calls `lock_wallet(user)` inside a database transaction.

```python
cursor.execute(
    "SELECT id FROM dbo.wallet WITH (UPDLOCK, HOLDLOCK) WHERE user_id = %s",
    [user.pk],
)
```

This selects this user's wallet and acquires a lock used by our financial operations.

The value is passed separately as a SQL parameter. It is not inserted into the SQL
text using string interpolation.

### Step E: Check for a repeated request

Before creating a row, the service looks for the same `idempotency_key`.
If an existing row belongs to the same wallet and has the same type, amount, and merchant,
the service returns that row with `created=False`.

If the key has been used for a different operation, it raises a conflict.

### Step F: Check credit and record the purchase

The service requires an active wallet and an active merchant.
It calculates debt from transaction history, then checks:

```python
if amount > wallet.credit_limit - debt:
    raise WalletError("This purchase exceeds your available credit.")
```

If valid, `.objects.create(...)` inserts one purchase row.

We do not decrement a separately stored balance. Future balance queries include this new row.

### Step G: Return JSON

`serialize_entry` converts the model instance into ordinary values:

```python
{
    "id": str(entry.pk),
    "type": entry.type,
    "amount": str(entry.amount),
    "merchant": entry.merchant.name if entry.merchant_id else None,
    "posted_at": entry.posted_at.isoformat(),
}
```

IDs are strings in the API, avoiding JavaScript's safe-integer limit for large bigint IDs.
Money is a string, preserving the API's exact-decimal contract.
The timestamp is an ISO-formatted string.

React receives the response and reloads wallet information.

The new balances are:

```text
Credit limit:       5,000,000
Outstanding debt:     800,000
Available credit:   4,200,000
```

## 7. Registration, login, sessions, and CSRF

### Registration

The `register` view:

1. Requires demo mode.
2. Parses username, email, and password.
3. Runs username, email, and password validators.
4. Starts a database transaction.
5. Calls `User.objects.create_user(...)`.
6. Creates the wallet and initial credit-limit audit record.
7. Commits those account/wallet records if the block succeeds.
8. Logs the user in and returns session information.

The user model inherits `AbstractBaseUser`, which supplies password support and `last_login`.
Our class adds the account fields matching the existing SQL table.

In `UserManager.create_user`:

```python
user.set_password(password)
user.save(using=self._db)
```

`set_password` creates a password hash. The database does not store the submitted plaintext password.
`save` then persists the account.

Password policy validation is explicitly done by the registration view;
the manager's `create_user` method does not itself run all those validators.

The wallet starts and remains at zero credit when `create_demo_wallet` creates it.
The customer then submits a credit request; an administrator approves or rejects it.

This helper relies on the registration view's surrounding transaction.
It does not have its own `@transaction.atomic` decorator.

On approval, `credit_services.review_request` changes the limit and records the administrator as the audit actor.
See [the credit workflow guide](ADMIN_AND_CREDIT_WORKFLOW.md) for the complete implementation.

### Login

`authenticate(...)` checks the submitted credentials using Django authentication.
If successful, `login(request, user)` establishes the session.

The browser holds a session cookie. Server-side session data is stored by Django
in its session table. Future requests can then produce the correct `request.user`.

The password is not sent again with every purchase, and we are not using JWT tokens here.

`logout(request)` clears the login session.

### CSRF is separate from login

Browsers automatically send cookies with appropriate requests. That convenience creates
a risk: another site might try to make a user's browser submit an unwanted action.

CSRF protection helps prevent that by requiring a token the legitimate frontend obtains
and returns in the `X-CSRFToken` header.

Our `GET /api/session/` response includes:

```json
{
  "user": null,
  "csrfToken": "a-token-generated-by-Django",
  "demo": true
}
```

After login, `user` contains a username instead of `null`.
The frontend updates its token from responses, including after authentication changes.

A CSRF token is **not** the password or proof that you are logged in.
Session authentication and CSRF protection solve different problems.

We retain CSRF checks on registration, login, and financial actions.

## 8. Credit, repayments, and refunds

### Debt comes from history

```text
debt = sum(purchases) − sum(repayments) − sum(refunds)
available credit = credit limit − debt
```

`debt_for` performs the sum in SQL through the ORM.

`Case`/`When` choose a positive amount for purchases and a negative amount otherwise.
`F("amount")` refers to the database column.
`Sum(...)` asks the database to add the values.

Conceptually:

```sql
SELECT SUM(
    CASE WHEN type = 'PURCHASE' THEN amount ELSE -amount END
)
FROM dbo.wallet_transaction
WHERE wallet_id = @wallet_id;
```

Our schema also contains a `wallet_balance` SQL view.
The current Django services calculate the same relationship through `debt_for`;
they do not query that SQL view directly.

### A repayment creates two records

For a simulated repayment of 300,000 rials:

1. Check that the repayment does not exceed debt.
2. Create a successful `PaymentAttempt` with provider `SIMULATOR`.
3. Create a `REPAYMENT` transaction linked to it.

These operations are inside one database transaction.

After the example purchase and this repayment:

```text
Debt:             800,000 − 300,000 = 500,000
Available credit: 5,000,000 − 500,000 = 4,500,000
```

There is no real payment provider verification. The simulator intentionally marks the attempt
successful. A real gateway integration would need a different verification and settlement flow.

A frozen wallet cannot make new purchases, but it can repay debt.
A closed wallet cannot create new financial operations through these services.

### A refund creates a new event

A refund does not edit or delete the original purchase.
It creates a `REFUND` transaction whose `original_transaction_id` points to that purchase.

`refund_purchase` checks:

- Demo mode is enabled.
- Amount and request key are valid.
- The original purchase belongs to the authenticated user's wallet.
- The original row is a purchase, not a repayment or refund.
- A repeated key matches the same original purchase and amount.
- The wallet is not closed.
- Previous refunds plus this refund do not exceed the purchase.
- The refund does not exceed current outstanding debt.

The merchant is copied from the original purchase, not trusted from client input.

Example: after the 800,000 purchase and 300,000 repayment, a 100,000 refund gives:

```text
Debt:             500,000 − 100,000 = 400,000
Available credit: 5,000,000 − 400,000 = 4,600,000
```

The original purchase remains 800,000. Its remaining refundable amount is now 700,000.
However, current debt is only 400,000, so this demo currently allows at most 400,000 more
to be refunded without another debt-increasing purchase.

This limitation avoids creating a positive cash balance that our demo does not yet model.

## 9. Transactions, locking, and duplicate requests

These are three related but distinct ideas.

### A business transaction versus a database transaction

A `WalletTransaction` is one financial event row, such as a purchase.

A **database transaction** is a group of database operations that commit or roll back together.

```python
@transaction.atomic
def post_transaction(user, kind, payload):
    ...
```

This decorator wraps the function in a database transaction.
A failure escaping the block causes its changes to roll back.
Nested atomic blocks can use savepoints inside a surrounding transaction.

Likewise:

```python
with transaction.atomic():
    user = User.objects.create_user(username, email, password)
    create_demo_wallet(user)
```

Here `with` introduces a **context manager**: Python enters a controlled context
and exits it correctly even if an exception happens.

JavaScript has no commonly used one-to-one equivalent for this syntax.
The underlying idea resembles a transaction callback or carefully managed `try/finally`.

### Why locking is also necessary

Suppose only 100 rials are available and two requests each try to spend 80.

Without coordination:

1. Request A reads 100 available.
2. Request B also reads 100 available.
3. Both decide 80 is allowed.
4. Both spend, exceeding the limit.

An atomic block alone does not automatically prevent this race.

Our service acquires `UPDLOCK, HOLDLOCK` on the wallet lookup before reading debt.
The operations using that same wallet-lock protocol must take turns.

SQL Server controls the exact lock granularity; it can use row/key or broader locks.
Our design should not be interpreted as a promise that SQL Server will only ever take a row lock.

The dashboard and history services currently use the same lock inside atomic blocks.
That gives them a consistent view relative to our writes, but also means these reads can briefly
block financial operations. A larger app could refine that strategy.

The guarantee depends on **every balance-changing code path following the protocol**.
Direct SQL writes or future code that skips the lock can bypass these business rules.

### Why idempotency is also necessary

A browser might submit a purchase, the database might commit it, and then the response might be lost.

If the user retries, creating another purchase would be wrong.

The frontend assigns a UUID to that logical action and reuses it on a retry.
The backend checks the UUID and its payload:

| Request | Result |
|---|---|
| New key and valid payload | Create a transaction; return 201 |
| Existing key and same payload | Return original transaction; return 200 |
| Existing key and different payload/user | Reject with 409 |

The unique SQL constraint is an additional safeguard against duplicate keys.
The same pattern is used for repayments and refunds.

**Atomicity** prevents partial database operations.  
**Locking** coordinates competing operations.  
**Idempotency** prevents retries from creating duplicate effects.

## 10. History, searching, and pagination

The history endpoint accepts query parameters:

```text
GET /api/transactions/?q=Campus&type=PURCHASE&page=1
```

These become `request.GET`, not a JSON body.

`transaction_history` always begins with the authenticated user's wallet.
No filter allows switching to another user's transactions.

Some useful ORM syntax:

```python
entries.filter(merchant__name__icontains=query)
```

Double underscores express traversal and a lookup:

1. Follow the `merchant` relationship.
2. Examine its `name`.
3. Apply the case-insensitive contains lookup, subject to database text/collation behavior.

```python
Q(merchant__name__icontains=query) | Q(merchant__code__in=codes)
```

`Q` objects describe conditions. `|` combines these conditions with SQL OR.
The second condition supports the Persian names of our three demo merchants.

```python
entries.select_related("merchant")
```

Load the related merchant with the transaction query, avoiding a separate merchant query
for each row.

```python
entries.order_by("-posted_at", "-id")
```

Newest first; the ID breaks timestamp ties.

The API returns 20 entries per page. The frontend displays Previous/Next controls.

For a requested page number `page`:

```python
start = (page - 1) * 20
end = page * 20
```

The service slices the ordered QuerySet using those bounds.
It clamps a page beyond the last page to the final page.

It also sums earlier refunds for the purchases on that page and returns
`remaining_refundable` for each purchase.

The older `/api/wallet/` response still includes the latest 50 transactions for compatibility.
The current history interface uses the separate paginated endpoint, so it is not limited to those 50.

Language and theme preferences are handled in React/localStorage, not in SQL Server.
The backend returns English error messages; the frontend translates known messages for Persian.
Stored timestamps remain UTC; the frontend formats them for display.

## 11. Configuration and the database connection

Open [settings.py](../backend/config/settings.py).

### Dependencies

[requirements.txt](../backend/requirements.txt) currently declares:

| Package | Role |
|---|---|
| Django 5.2.17 | Web framework, ORM, authentication, sessions |
| mssql-django 1.8.0 | Django backend adapter for SQL Server |
| pyodbc 5.3.0 | Python interface to the installed ODBC driver |

Installing these also installs their required dependencies.
Unlike npm's package lock, this file currently pins the direct dependencies, not every transitive dependency.

`.venv` is an isolated Python environment, containing its own interpreter entry point and packages.
It is loosely comparable to a project-specific dependency installation, but it is not identical to
`node_modules`.

### Settings worth recognizing

| Setting | What it means here |
|---|---|
| `INSTALLED_APPS` | Django components and our `wallets` app |
| `AUTH_USER_MODEL` | Use `wallets.User`, matching `app_user` |
| `ROOT_URLCONF` | Start routing in `config.urls` |
| `DATABASES` | SQL Server connection |
| Initial credit | Zero; an administrator must approve a credit request |
| `DEMO_MODE` | Enables simulated registration and financial actions |
| `DEBUG` | Local development behavior |
| `SECRET_KEY` | Django's signing secret |
| `ALLOWED_HOSTS` | Accepted HTTP hostnames |
| `TIME_ZONE / USE_TZ` | UTC and timezone-aware timestamps |

Changing `DEMO_CREDIT_LIMIT` affects future registrations. It does not retroactively
update existing wallets or create their audit records.

### Environment variables

```python
os.getenv("DB_NAME", "CreditWallet")
```

Read `DB_NAME` from the process environment; use `CreditWallet` if it is absent.

The equivalent idea in JavaScript is reading `process.env.DB_NAME` with a fallback.

The defaults are:

- Database: `CreditWallet`
- Server: `MIA-LAPTOP`
- Driver: `ODBC Driver 17 for SQL Server`
- Authentication: Windows integrated authentication

The database username/password settings are omitted, so the connection uses the Windows identity
running the backend. A working connection in one Windows account does not automatically grant access to every account.

`TrustServerCertificate=yes` permits the local SQL Server certificate setup.
It is a development connection choice, not a complete production TLS configuration.

A `.env` file is not automatically read by this code.
Variables must be present in the process environment, unless we later add a loader.

### The local secret

If `DJANGO_SECRET_KEY` is absent in development, settings read the ignored
`backend/.django-secret` file. Do not put its contents in Git or frontend code.

This is different from a user's password and from a SQL Server password.

### SQLServerUUIDField

Open [fields.py](../backend/wallets/fields.py).

The existing SQL tables use native SQL Server `uniqueidentifier` columns.
The installed adapter's normal UUID handling uses a char(32)-style representation.

Our field subclasses `models.UUIDField` and prepares a canonical, hyphenated UUID string
for the existing native columns. It also reports the appropriate database type.

This is a compatibility detail. It does not generate the idempotency keys;
the frontend generates those keys and the service validates them.

## 12. Migrations: the important exception in this project

In a typical new Django app, model changes lead to migrations that create or alter tables.

Our project began with manually created SQL tables. Therefore:

- The six original application models are `managed=False`. The new CreditRequest and WalletStatusChange models are managed by Django migrations.
- The original SQL script creates those tables and their constraints/triggers.
- Django migrations create its framework tables, including sessions and migration tracking.
- The initial `wallets` migration records unmanaged model state; it does not recreate those six tables.

The migration file says `CreateModel`, but the `managed=False` option makes the
database table-creation operation a no-op for those models.

The historical migration is not a complete authoritative specification of our hand-written SQL schema.
In particular, some unmanaged relationships/custom-field changes are not represented there
the same way they are in the current models.

**Do not assume that adding a field in models.py changes SQL Server.**
For an existing financial table, we need an explicit versioned SQL schema change and a matching Python mapping.

Also, `makemigrations --check` finding no changes does not prove that the live unmanaged SQL schema matches the models.
It checks Django's migration state, not every external SQL constraint.

Do not rerun `001_initial_schema.sql` against an already initialized database to make an incremental change.
It intentionally refuses to overwrite existing application tables.

## 13. Commands and verification

Open PowerShell:

```powershell
cd "C:\Users\kimia\Projects\UniProject\backend"
```

### Start the backend

```powershell
.\.venv\Scripts\python.exe manage.py runserver 127.0.0.1:8000
```

Read this command from left to right:

1. Use this project's Python interpreter.
2. Run `manage.py`.
3. Ask Django to start its development server.
4. Listen on the specified local address and port.

Press Ctrl+C to stop it. The normal command reloads the server after many code changes.
It is a development server, not a production deployment.

You do not need to activate the virtual environment when using this explicit interpreter path.

### Useful checks

```powershell
.\.venv\Scripts\python.exe manage.py check
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
```

- `manage.py check`: Django configuration/model checks; not a full API test.
- `-m pip check`: check installed Python dependency compatibility.
- `makemigrations --check --dry-run`: inspect whether Django sees unrecorded model-state changes.

`python -m package` means “run the package's command-line module using this interpreter.”

### Sample merchants

```powershell
.\.venv\Scripts\python.exe manage.py seed_demo
```

This creates the three sample merchants if absent.
It writes persistent data and is designed to be safe to repeat.

Django discovers the command from
[management/commands/seed_demo.py](../backend/wallets/management/commands/seed_demo.py).
Its `Command.handle` method contains the action.

### Integration verification

```powershell
.\.venv\Scripts\python.exe manage.py verify_demo
```

This uses Django's test client to call API views against the actual SQL Server database,
without requiring the development HTTP server to be running.

It uses synthetic users, enables CSRF enforcement on the test client, and checks:

- Registration, hashing, login, logout, and authentication requirements.
- Purchases and balance calculations.
- Invalid amounts and overspending.
- Repayments and overpayments.
- Idempotent retries.
- Wallet status restrictions.
- Refund rules and ownership.
- Search, Persian demo-merchant search, and pagination.

The current version reports **53 checks**. It places its synthetic records inside an outer
database transaction and rolls them back at the end. Identity sequences may still advance;
gaps in IDs are normal.

This command does not prove concurrent-request behavior under load.
The lock protocol is implemented, but dedicated concurrency/load tests remain future work.

The separate Playwright tests exercise desktop/mobile frontend behavior with mocked API responses.
Those tests and the SQL integration checks cover different parts of the app.

### Safe first experiments

These use ordinary Python and do not connect to SQL Server:

```powershell
.\.venv\Scripts\python.exe -c "print('Hello from Python')"
.\.venv\Scripts\python.exe -c "from decimal import Decimal; print(Decimal('5000000') - Decimal('800000'))"
```

For an interactive Python session:

```powershell
.\.venv\Scripts\python.exe
```

Try the syntax examples from section 3. Enter `exit()` to leave.

`manage.py shell` is different: it loads Django and can access the real database.
Treat ORM writes there as real changes to this project's data, not isolated exercises.

## 14. Where to make future changes

| Desired change | Start here | Reason |
|---|---|---|
| Add an API address | `wallets/urls.py` | URL-to-handler mapping |
| Change request parsing/response status | `wallets/views.py` | HTTP behavior |
| Change spending/refund rules | `wallets/services.py` | Business rules |
| Map a new database column | SQL migration + `wallets/models.py` | Existing tables are SQL-owned |
| Change initial demo allowance | `config/settings.py` | Configuration for new accounts |
| Add a sample merchant | `seed_demo.py` | Demo fixtures |
| Add a backend integration check | `verify_demo.py` | Real SQL Server verification |
| Translate interface text or change theme | Frontend files | Presentation/preferences |
| Add a real payment gateway | New payment service and verification flow | Simulator is insufficient |

An example of a good development sequence for a new operation:

1. Define its inputs and expected result.
2. Write the business rule in a service.
3. Keep all financial changes within the transaction/lock protocol.
4. Add the view and route.
5. Add success and failure checks.
6. Connect a frontend form.

Do not place financial rules only in React. Anyone who can call the API can bypass the interface.

## 15. A small learning plan

### Lesson 1: Python without Django

Practice variables, dictionaries, lists, `if`, `def`, and `return`.

Write a pure Python function that calculates available credit.
Check that `available_credit(5000000, 800000)` returns `4200000`.

### Lesson 2: Read one route and view

Open `wallets/urls.py`, find `purchases/`, and follow it to `purchase` in `views.py`.

Explain, in your own words:

- What `request.user` represents.
- Why the request body is parsed.
- Why the view returns 201 for a new transaction and 200 for a retry.

### Lesson 3: Read the business logic

Read `parse_amount`, then `post_transaction`.

Identify the exact checks that reject zero, insufficient credit, and a reused key with a different amount.

### Lesson 4: Connect a model to a table

Read `WalletTransaction` beside the SQL table definition.

Find:

- The primary key.
- The wallet foreign key.
- The link to an original purchase.
- The idempotency key.
- Constraints enforced in SQL beyond the model declarations.

### Lesson 5: Follow a refund and verify it

Read `refund_purchase` and the refund checks in `verify_demo`.

Calculate the expected debt after a purchase, repayment, and partial refund.
Then run `verify_demo` and compare its checks to those rules.

Your first goal is to explain these flows. You do not need to build a production authentication
system or learn asynchronous Python before understanding this synchronous app.

## 16. What is still a demo

These are current boundaries of the implementation, not missing Python knowledge on your part.

- Credit approval is simulated by an administrator; there is no external credit assessment.
- Repayments are marked successful by the simulator.
- Refunds cannot create a customer cash balance after full repayment.
- The React administrator dashboard approves/rejects requests, changes limits, and freezes/unfreezes wallets.
- The dashboard checks is_staff on the server. Django's built-in admin/permissions framework is not configured.
- Use `promote_admin --username YOUR_USERNAME` for an existing account; our custom manager does not provide a `createsuperuser` workflow.
- Password recovery uses a one-time email link. Email verification at registration and login rate limiting are still pending.
- Raw SQL or privileged database access can bypass some application-level rules.
- Some error handling is intentionally broad.
- Reads currently use conservative wallet locking.
- No production hosting or real payment settlement has been configured.

The important foundation is already present: server-side identity, database-backed operations,
exact money handling, validation, atomic writes, request idempotency, and tests of the main flows.

## 17. Glossary and self-check

| Term | Meaning in this project |
|---|---|
| Backend | Python/Django code processing requests |
| Framework | Django's reusable web/database infrastructure |
| Module | A Python source file |
| Package | A group of Python modules |
| View | HTTP request handler |
| Service | Our function containing business rules |
| Model | Python representation of a database table |
| ORM | Converts model operations to SQL |
| QuerySet | Usually-lazy description of a database query |
| Migration | Recorded model/schema evolution operation |
| Session | Server-side login state associated with a browser cookie |
| CSRF | Protection against unwanted cross-site actions |
| Decimal | Exact-decimal numeric type |
| Atomic block | Database operations that commit or roll back together |
| Lock | Coordination between competing database operations |
| Idempotency key | Identifier that prevents a retry from duplicating an action |
| Serialization | Converting model values to JSON-friendly values |
| Audit record | Persistent record of a change and its actor/reason |

**Try answering before reading the answers:**

1. Does `managed=False` stop Django from inserting purchases?
2. Does React decide which user's wallet is charged?
3. Why does a repayment create two rows?
4. Does an atomic transaction alone prevent overspending races?
5. Why not delete the purchase when refunding it?
6. Does approving a 7,000,000-rial request add that amount to the old limit?
7. Where does the frontend's Persian language preference live?

**Answers:**

1. No. It changes schema-management behavior, not normal ORM read/write access.
2. No. The backend derives the wallet from the authenticated user.
3. One row records the simulated payment attempt; one records its financial effect.
4. No. Our shared wallet-lock protocol provides the additional coordination.
5. Keeping the purchase and a linked refund preserves the history.
6. No. The request specifies the new total limit; approval replaces the old limit.
7. In browser localStorage; the current backend does not store it.

When you can follow the purchase view into its service and explain why the service locks,
validates, and inserts a row, you understand the core of this backend.

## 18. Administrator and credit-request milestone

Read [Administrator and credit workflow](ADMIN_AND_CREDIT_WORKFLOW.md) for the two new models, route handlers, transaction-safe service functions, role checks, setup command, and practical walkthrough. The original six tables remain SQL-owned; migrations 0002 and 0003 create and protect the new workflow tables.
