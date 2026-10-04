# Credit Wallet

University web application: receive a credit limit, spend at a merchant, then repay.

Target stack: SQL Server, Python 3.13 / Django 5.2 LTS, React with JavaScript and Vite.

## Framework starters

- `backend/`: Python 3.13 virtual environment (`.venv`), Django 5.2.17, and the generated Django project named `config`.
- `frontend/`: the official Vite React JavaScript starter, with dependencies recorded in `package-lock.json`.
- `database/`: the existing SQL Server schema and verification scripts.

Both framework starters are installed. Django's system and dependency checks and React's build and lint checks pass. There are no wallet models, API endpoints, or custom frontend features yet. The React frontend and Django backend are not connected to each other yet.

### Run locally

Open two PowerShell terminals from the project folder.

Backend:

```powershell
cd backend
.\.venv\Scripts\python.exe manage.py runserver
```

Frontend:

```powershell
cd frontend
npm run dev
```

The backend normally runs at `http://127.0.0.1:8000/`; Vite prints the frontend URL (normally `http://localhost:5173/`). Press Ctrl+C in each terminal to stop it.

Django's starter currently uses SQLite configuration. SQL Server integration and the custom user model are the next step. **Do not run `migrate` yet**: first configure SQL Server and reconcile Django's initial migrations with the existing schema. An unapplied-migrations warning is expected at this stage.

### Reinstall project dependencies

With Python 3.13 and Node.js installed:

```powershell
cd backend
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ..\frontend
npm ci
```

### Verify the starters

```powershell
cd backend
.\.venv\Scripts\python.exe manage.py check
.\.venv\Scripts\python.exe -m pip check
cd ..\frontend
npm run build
npm run lint
```

The initial database schema is in [`database/001_initial_schema.sql`](database/001_initial_schema.sql).
See [`database/README.md`](database/README.md) for setup, schema details, and the backend rules still to implement.

## Development steps

1. Create and verify the database schema.
2. Set up Django, a custom user model, and migrations matching this schema.
3. Implement transactional services for credit assignment, purchases, simulated repayments, and refunds.
4. Add authentication, API endpoints, authorization, and concurrency tests.
5. Build the React frontend.
6. Add deployment instructions, screenshots, and portfolio documentation.
