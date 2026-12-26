import getpass
import json
import os
import smtplib
import sys
import tempfile
from pathlib import Path

from django.conf import settings
from django.core.mail import get_connection, send_mail
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = "Check Gmail SMTP with a message to the sender and save local demo settings."

    def add_arguments(self, parser):
        parser.add_argument("--test-only", action="store_true", help="Test the saved Gmail configuration.")

    def handle(self, *args, **options):
        if not settings.DEMO_MODE or os.getenv("EMAIL_HOST"):
            raise CommandError("Use local demo mode with EMAIL_HOST unset.")
        path = settings.WALLET_MAIL_FILE
        if not path.is_file():
            raise CommandError("Local Gmail sender is missing.")
        config = json.loads(path.read_text(encoding="utf-8"))
        sender = config["sender"]
        self.stdout.write(f"Sending a test to {sender} from the same account.")
        if options["test_only"]:
            password = config.get("password", "")
        else:
            if not sys.stdin.isatty():
                raise CommandError("Run setup_gmail in an interactive terminal.")
            password = "".join(getpass.getpass("Google app password (hidden): ").split())
        if len(password) != 16 or not password.isascii() or not password.isalnum():
            raise CommandError("Use the 16-character Google app password for this account.")
        smtp = get_connection("django.core.mail.backends.smtp.EmailBackend",
                              host="smtp.gmail.com", port=587, use_tls=True,
                              username=sender, password=password, timeout=15)
        try:
            sent = send_mail("Credit Wallet SMTP test",
                             "Credit Wallet sent this test through Gmail. No password was changed.",
                             sender, [sender], connection=smtp)
        except smtplib.SMTPAuthenticationError:
            raise CommandError("Gmail rejected authentication. Check the account and app password.") from None
        except OSError as exc:
            raise CommandError(f"SMTP failed ({type(exc).__name__}). Check connectivity and retry.") from None
        if sent != 1:
            raise CommandError("Gmail did not accept the test message.")
        self.stdout.write(self.style.SUCCESS("Gmail accepted the test. Check your inbox and spam folder."))
        if not options["test_only"]:
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as f:
                json.dump({"sender": sender, "password": password}, f)
            Path(f.name).replace(path)
            self.stdout.write("Saved locally. Restart Django for the changes to take effect.")
