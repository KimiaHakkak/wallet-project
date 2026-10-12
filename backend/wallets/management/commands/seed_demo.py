from django.core.management.base import BaseCommand, CommandError
from django.conf import settings
from wallets.models import Merchant


class Command(BaseCommand):
    help = "Create three sample merchants; safe to run again."

    def handle(self, *args, **options):
        if not settings.DEMO_MODE:
            raise CommandError("Demo mode is disabled.")
        for code, name in [("DEMO-BOOKS", "Campus Bookshop"),
                           ("DEMO-CAFE", "Campus Cafe"), ("DEMO-TECH", "Tech Store")]:
            Merchant.objects.get_or_create(code=code, defaults={"name": name})
        self.stdout.write(self.style.SUCCESS("Three sample merchants are ready."))
