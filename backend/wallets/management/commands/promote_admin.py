from django.core.management.base import BaseCommand, CommandError
from wallets.models import User


class Command(BaseCommand):
    help = "Grant dashboard access to an existing active account. Run locally as the database owner."

    def add_arguments(self, parser):
        parser.add_argument("--username", required=True)

    def handle(self, *args, **options):
        user = User.objects.filter(username=options["username"], is_active=True).first()
        if not user:
            raise CommandError("No active account with that username. Register in the app first.")
        user.is_staff = True
        user.save(update_fields=["is_staff"])
        self.stdout.write(self.style.SUCCESS("Administrator access enabled. Refresh the app."))
