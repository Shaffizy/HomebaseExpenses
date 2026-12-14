import secrets
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from accounts.models import Organization, Role, User


class Command(BaseCommand):
    help = "Create or promote a Super Admin account."

    def add_arguments(self, parser):
        parser.add_argument("--username", required=True, help="Username for the Super Admin account.")
        parser.add_argument("--email", default="", help="Email address (required when creating a new user).")
        parser.add_argument("--password", default="", help="Password (auto-generated if omitted for a new user).")
        parser.add_argument("--first-name", default="", help="First name.")
        parser.add_argument("--last-name", default="", help="Last name.")
        parser.add_argument("--org", default="", help="Organization name (defaults to the first existing organization).")
        parser.add_argument("--promote", action="store_true", help="Promote an existing user with this username to SUPERADMIN.")

    @transaction.atomic
    def handle(self, *args, **options):
        username = options["username"].strip()
        email = options["email"].strip()
        password = options["password"]
        first_name = options["first_name"].strip()
        last_name = options["last_name"].strip()
        org_name = options["org"].strip()
        promote = options["promote"]

        if not username:
            raise CommandError("--username cannot be blank.")

        existing = User.objects.filter(username=username).first()
        if existing:
            if not promote:
                raise CommandError(f"User '{username}' already exists. Pass --promote to upgrade them to SUPERADMIN.")
            existing.role = Role.SUPERADMIN
            existing.is_active = True
            if email:
                existing.email = email
            if first_name:
                existing.first_name = first_name
            if last_name:
                existing.last_name = last_name
            if password:
                existing.set_password(password)
            existing.save()
            self.stdout.write(self.style.SUCCESS(f"Promoted '{username}' to SUPERADMIN in '{existing.organization.name}'."))
            return

        if not email:
            raise CommandError("--email is required when creating a new Super Admin.")

        if org_name:
            org, _ = Organization.objects.get_or_create(name=org_name)
        else:
            org = Organization.objects.order_by("id").first()
            if org is None:
                org = Organization.objects.create(name="Homebase Mortgage Bank")

        generated = False
        if not password:
            password = secrets.token_urlsafe(16)
            generated = True

        User.objects.create_user(
            username=username,
            email=email,
            password=password,
            first_name=first_name,
            last_name=last_name,
            role=Role.SUPERADMIN,
            organization=org,
            is_active=True,
        )
        self.stdout.write(self.style.SUCCESS(f"Created SUPERADMIN '{username}' in '{org.name}'."))
        if generated:
            self.stdout.write(f"Generated password (save this now): {password}")
