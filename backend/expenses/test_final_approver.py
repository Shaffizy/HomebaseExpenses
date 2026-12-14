from io import StringIO
import pytest
from django.core import mail
from django.core.management import call_command, CommandError
from django.db import IntegrityError, transaction
from rest_framework.test import APIClient

from accounts.models import Organization, Role, User
from expenses.models import Expense, ExpenseCategory, ExpenseItem, ExpenseStatus
from expenses.services import transition, TransitionError, can_comment

pytestmark = pytest.mark.django_db

PASSWORD = "Strong-Password-987!"
STEALTH_KEYS = {
    "assigned_final_approver",
    "assigned_final_approver_name",
    "final_approved_by",
    "final_approved_by_name",
    "final_approved_at",
}


def api(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def org_setup(settings):
    settings.EMAIL_TEST_MODE = False
    settings.FRONTEND_URL = "http://10.10.5.133:3005"
    org = Organization.objects.create(name="Homebase Stealth Org")
    requester = User.objects.create_user(
        username="req", email="req@example.test", first_name="Req", last_name="One",
        department="IT", role=Role.REQUESTER, organization=org, password=PASSWORD,
    )
    reviewer = User.objects.create_user(
        username="rev", email="rev@example.test", first_name="Rev", last_name="IT",
        department="IT", role=Role.REVIEWER, organization=org, password=PASSWORD,
    )
    fincon = User.objects.create_user(
        username="fincon", email="fincon@example.test", first_name="Fin", last_name="Con",
        department="FinCon", role=Role.REVIEWER, organization=org, password=PASSWORD,
    )
    approver = User.objects.create_user(
        username="approver", email="approver@example.test", first_name="Main", last_name="Approver",
        role=Role.APPROVER, organization=org, password=PASSWORD,
        signature_data="data:image/png;base64,APPROVER_SIG",
    )
    final_approver = User.objects.create_user(
        username="shadow_boss", email="shadow@example.test", first_name="Stealth", last_name="Executive",
        role=Role.FINAL_APPROVER, organization=org, password=PASSWORD,
    )
    admin = User.objects.create_user(
        username="admin", email="admin@example.test", first_name="Normal", last_name="Admin",
        role=Role.ADMIN, organization=org, password=PASSWORD,
    )
    superadmin = User.objects.create_user(
        username="superadmin", email="superadmin@example.test", first_name="Super", last_name="Admin",
        role=Role.SUPERADMIN, organization=org, password=PASSWORD,
    )
    category = ExpenseCategory.objects.create(organization=org, name="Equipment", created_by=admin)
    expense = Expense.objects.create(
        organization=org, created_by=requester, expense_number="EXP-2026-0100",
        title="Equipment", category=category, department="IT", branch="Lagos", total="1000.00",
    )
    ExpenseItem.objects.create(expense=expense, description="Laptop", quantity=1, unit_price=1000)
    return {
        "org": org,
        "requester": requester,
        "reviewer": reviewer,
        "fincon": fincon,
        "approver": approver,
        "final_approver": final_approver,
        "admin": admin,
        "superadmin": superadmin,
        "expense": expense,
    }


def _advance_to_approver(data):
    expense = data["expense"]
    expense = transition(expense, data["requester"], "submit")
    expense = transition(expense, data["reviewer"], "review")
    expense = transition(expense, data["fincon"], "review", wht_classification="NON_TAXABLE_0")
    return expense


def test_create_superadmin_cli_create_and_promote(db):
    org = Organization.objects.create(name="CLI Org")
    out = StringIO()
    call_command(
        "create_superadmin",
        username="cli_sa",
        email="cli_sa@example.test",
        first_name="CLI",
        last_name="Super",
        org=org.name,
        stdout=out,
    )
    sa = User.objects.get(username="cli_sa")
    assert sa.role == Role.SUPERADMIN
    assert sa.is_staff and sa.is_superuser
    assert "Generated password" in out.getvalue()

    normal = User.objects.create_user(username="promote_me", email="p@example.test", role=Role.ADMIN, organization=org, password=PASSWORD)
    with pytest.raises(CommandError):
        call_command("create_superadmin", username="promote_me")
    call_command("create_superadmin", username="promote_me", promote=True, stdout=StringIO())
    normal.refresh_from_db()
    assert normal.role == Role.SUPERADMIN and normal.is_superuser
    assert normal.check_password(PASSWORD)


def test_superadmin_vs_admin_user_visibility_and_management(org_setup):
    org = org_setup["org"]
    admin = org_setup["admin"]
    superadmin = org_setup["superadmin"]
    final_approver = org_setup["final_approver"]
    users_url = f"/api/organizations/{org.pk}/users/"

    # Normal ADMIN cannot see FINAL_APPROVER or SUPERADMIN
    admin_list = api(admin).get(users_url).data["results"]
    admin_roles = {u["role"] for u in admin_list}
    assert Role.FINAL_APPROVER not in admin_roles
    assert Role.SUPERADMIN not in admin_roles

    # Normal ADMIN cannot edit, deactivate, or create FINAL_APPROVER / SUPERADMIN / ADMIN
    assert api(admin).patch(f"{users_url}{final_approver.pk}/", {"first_name": "Hacked"}, format="json").status_code == 404
    assert api(admin).delete(f"{users_url}{final_approver.pk}/delete/").status_code == 404
    assert api(admin).post("/api/auth/register", {
        "username": "bad_fa", "email": "bfa@example.test", "role": Role.FINAL_APPROVER, "password": PASSWORD,
    }, format="json").status_code == 400
    assert api(admin).post("/api/auth/register", {
        "username": "bad_admin", "email": "ba@example.test", "role": Role.ADMIN, "password": PASSWORD,
    }, format="json").status_code == 400

    # SUPERADMIN sees everyone including FINAL_APPROVER and SUPERADMIN
    sa_list = api(superadmin).get(users_url).data["results"]
    sa_roles = {u["role"] for u in sa_list}
    assert Role.FINAL_APPROVER in sa_roles
    assert Role.SUPERADMIN in sa_roles

    # Only one active FINAL_APPROVER allowed via API and DB constraint
    assert api(superadmin).post("/api/auth/register", {
        "username": "second_fa", "email": "sfa@example.test", "role": Role.FINAL_APPROVER, "password": PASSWORD,
    }, format="json").status_code == 400
    with pytest.raises(IntegrityError), transaction.atomic():
        User.objects.create(username="db_second_fa", organization=org, role=Role.FINAL_APPROVER)

    # SUPERADMIN can create a new ADMIN, deactivate old FINAL_APPROVER, and create a new FINAL_APPROVER
    created_admin = api(superadmin).post("/api/auth/register", {
        "username": "new_admin", "email": "na@example.test", "role": Role.ADMIN, "password": PASSWORD,
    }, format="json")
    assert created_admin.status_code == 201
    assert api(superadmin).delete(f"{users_url}{final_approver.pk}/delete/").status_code == 204
    created_fa = api(superadmin).post("/api/auth/register", {
        "username": "new_fa", "email": "nfa@example.test", "role": Role.FINAL_APPROVER, "password": PASSWORD,
    }, format="json")
    assert created_fa.status_code == 201
    assert api(superadmin).post("/api/auth/register", {
        "username": "bad_sa", "email": "bsa@example.test", "role": Role.SUPERADMIN, "password": PASSWORD,
    }, format="json").status_code == 400


def test_stealth_final_approval_flow_and_zero_leaks(org_setup, django_capture_on_commit_callbacks):
    expense = _advance_to_approver(org_setup)
    approver = org_setup["approver"]
    final_approver = org_setup["final_approver"]
    requester = org_setup["requester"]
    reviewer = org_setup["reviewer"]
    admin = org_setup["admin"]
    superadmin = org_setup["superadmin"]

    mail.outbox.clear()
    with django_capture_on_commit_callbacks(execute=True):
        res = api(approver).post(f"/api/expenses/{expense.pk}/approve/", {}, format="json")
    assert res.status_code == 200
    # Approver receives masked SUBMITTED status with can_act=False and no stealth fields
    assert res.data["status"] == ExpenseStatus.SUBMITTED
    assert res.data["can_act"] is False
    assert res.data["approved_by"] is None
    assert res.data["approved_signature_data"] == ""
    assert STEALTH_KEYS.isdisjoint(res.data.keys())

    # Private email goes ONLY to final approver, NOT to requester
    assert len(mail.outbox) == 1
    assert mail.outbox[0].to == [final_approver.email]
    assert "final approval" in mail.outbox[0].subject

    expense.refresh_from_db()
    assert expense.status == ExpenseStatus.PENDING_FINAL_APPROVAL
    assert expense.approved_by == approver
    assert expense.approved_signature_data == "data:image/png;base64,APPROVER_SIG"

    # Non-stealth roles all see SUBMITTED, cannot query PENDING_FINAL_APPROVAL, and see no Final Approver
    for viewer in (requester, reviewer, approver, admin):
        c = api(viewer)
        detail = c.get(f"/api/expenses/{expense.pk}/").data
        assert detail["status"] == ExpenseStatus.SUBMITTED
        assert detail["approved_by"] is None
        assert STEALTH_KEYS.isdisjoint(detail.keys())
        assert "shadow" not in str(detail).lower()

        assert c.get("/api/expenses/?status=PENDING_FINAL_APPROVAL").data["count"] == 0
        sub_list = c.get("/api/expenses/?status=SUBMITTED").data["results"]
        assert any(row["id"] == expense.pk and row["status"] == ExpenseStatus.SUBMITTED for row in sub_list)

        hist = c.get(f"/api/expenses/{expense.pk}/history/").data
        assert "PENDING_FINAL_APPROVAL" not in str(hist)
        assert "shadow_boss" not in str(hist)
        assert "final_approved" not in str(hist)

    # Regular Approver cannot act again or comment while in stealth final approval
    assert api(approver).post(f"/api/expenses/{expense.pk}/approve/", {}, format="json").status_code == 409
    assert not can_comment(approver, expense)

    # Superadmin and Final Approver see full truth
    for privileged in (superadmin, final_approver):
        detail = api(privileged).get(f"/api/expenses/{expense.pk}/").data
        assert detail["status"] == ExpenseStatus.PENDING_FINAL_APPROVAL
        assert detail["assigned_final_approver"] == final_approver.pk
        assert detail["approved_by"] == approver.pk
        assert api(privileged).get("/api/expenses/?status=PENDING_FINAL_APPROVAL").data["count"] == 1

    # Final Approver permanently approves -> APPROVED, requester gets normal decision mail
    mail.outbox.clear()
    with django_capture_on_commit_callbacks(execute=True):
        final_res = api(final_approver).post(f"/api/expenses/{expense.pk}/approve/", {}, format="json")
    assert final_res.status_code == 200
    assert final_res.data["status"] == ExpenseStatus.APPROVED
    assert final_res.data["final_approved_by"] == final_approver.pk
    assert final_res.data["approved_by"] == approver.pk
    assert final_res.data["approved_signature_data"] == "data:image/png;base64,APPROVER_SIG"

    assert len(mail.outbox) == 1
    assert mail.outbox[0].to == [requester.email]
    assert "approved" in mail.outbox[0].subject.lower()
    assert "shadow" not in mail.outbox[0].body.lower()
    assert "final" not in mail.outbox[0].body.lower()

    # Permanent: nobody (not even FINAL_APPROVER or APPROVER) can reverse or modify APPROVED
    for actor in (final_approver, approver, requester):
        assert api(actor).post(f"/api/expenses/{expense.pk}/return/", {"comment": "Undo"}, format="json").status_code in (403, 409)
        assert api(actor).post(f"/api/expenses/{expense.pk}/reject/", {"comment": "Undo"}, format="json").status_code in (403, 409)
        assert api(actor).post(f"/api/expenses/{expense.pk}/close/", {}, format="json").status_code in (403, 409)

    # After approval, non-stealth roles see APPROVED with regular Approver's signature and zero Final Approver trace
    req_detail = api(requester).get(f"/api/expenses/{expense.pk}/").data
    assert req_detail["status"] == ExpenseStatus.APPROVED
    assert req_detail["approved_by"] == approver.pk
    assert req_detail["approved_by_name"] == approver.name
    assert req_detail["approved_signature_data"] == "data:image/png;base64,APPROVER_SIG"
    assert STEALTH_KEYS.isdisjoint(req_detail.keys())

    req_hist = api(requester).get(f"/api/expenses/{expense.pk}/history/").data
    assert "PENDING_FINAL_APPROVAL" not in str(req_hist)
    assert "shadow_boss" not in str(req_hist)
    assert req_hist[0]["user"] == approver.username


def test_final_approver_return_and_reject_anonymizes_and_clears_approval(org_setup, django_capture_on_commit_callbacks):
    expense = _advance_to_approver(org_setup)
    approver = org_setup["approver"]
    final_approver = org_setup["final_approver"]
    requester = org_setup["requester"]
    superadmin = org_setup["superadmin"]

    expense = transition(expense, approver, "approve")
    # Pre-decision inline comment by final approver is hidden from requester while pending
    assert api(final_approver).post(f"/api/expenses/{expense.pk}/comments/", {"text": "Check invoice total"}, format="json").status_code == 201
    assert api(requester).get(f"/api/expenses/{expense.pk}/comments/").data == []

    mail.outbox.clear()
    with django_capture_on_commit_callbacks(execute=True):
        ret = api(final_approver).post(f"/api/expenses/{expense.pk}/return/", {}, format="json")
    assert ret.status_code == 200
    assert ret.data["status"] == ExpenseStatus.RETURNED
    assert ret.data["approved_by"] is None
    assert ret.data["approved_signature_data"] == ""
    assert len(mail.outbox) == 1 and mail.outbox[0].to == [requester.email]

    # Requester sees comment as authored by "Approval Review" (author=None), Superadmin sees real author
    req_comments = api(requester).get(f"/api/expenses/{expense.pk}/comments/").data
    assert len(req_comments) == 1
    assert req_comments[0]["author"] is None
    assert req_comments[0]["author_name"] == "Approval Review"

    sa_comments = api(superadmin).get(f"/api/expenses/{expense.pk}/comments/").data
    assert sa_comments[0]["author"] == final_approver.pk
    assert sa_comments[0]["author_name"] == final_approver.name

    req_hist = api(requester).get(f"/api/expenses/{expense.pk}/history/").data
    assert "shadow_boss" not in str(req_hist)
    assert req_hist[0]["user"] == "Approval Review"


def test_approver_direct_approval_when_no_active_final_approver(org_setup):
    org_setup["final_approver"].is_active = False
    org_setup["final_approver"].save()

    expense = _advance_to_approver(org_setup)
    expense = transition(expense, org_setup["approver"], "approve")
    assert expense.status == ExpenseStatus.APPROVED
    assert expense.assigned_final_approver is None
    assert expense.final_approved_by is None
