from datetime import date
from decimal import Decimal
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from accounts.models import Department, Organization, Role, User
from expenses.models import (
    Comment,
    Expense,
    ExpenseCategory,
    ExpenseEvidence,
    ExpenseItem,
    ExpenseNumberSequence,
    ExpenseStatus,
    HistoricalExpense,
    HistoricalExpenseItem,
)
from expenses.services import transition

pytestmark = pytest.mark.django_db

PASSWORD = "Strong-Password-987!"


def api(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def org_data(settings, tmp_path):
    settings.PRIVATE_EVIDENCE_ROOT = str(tmp_path)
    org = Organization.objects.create(name="Homebase Ops Org")
    other_org = Organization.objects.create(name="Other Org")

    it_req = User.objects.create_user(username="it_req", email="it_req@example.test", department=Department.IT, role=Role.REQUESTER, organization=org, password=PASSWORD)
    it_rev = User.objects.create_user(username="it_rev", email="it_rev@example.test", department=Department.IT, role=Role.REVIEWER, organization=org, password=PASSWORD)
    ops_req = User.objects.create_user(username="ops_req", email="ops_req@example.test", department=Department.OPERATION, role=Role.REQUESTER, organization=org, password=PASSWORD)
    ops_rev = User.objects.create_user(username="ops_rev", email="ops_rev@example.test", department=Department.OPERATION, role=Role.REVIEWER, organization=org, password=PASSWORD)
    fincon = User.objects.create_user(username="fincon_rev", email="fincon@example.test", department=Department.FINCON, role=Role.REVIEWER, organization=org, password=PASSWORD)
    approver = User.objects.create_user(username="approver", email="approver@example.test", first_name="Main", last_name="Approver", role=Role.APPROVER, organization=org, password=PASSWORD)
    final_approver = User.objects.create_user(username="final_approver", email="fa@example.test", first_name="Stealth", last_name="Boss", role=Role.FINAL_APPROVER, organization=org, password=PASSWORD)
    admin = User.objects.create_user(username="admin", email="admin@example.test", role=Role.ADMIN, organization=org, password=PASSWORD)
    superadmin = User.objects.create_user(username="superadmin", email="sa@example.test", role=Role.SUPERADMIN, organization=org, password=PASSWORD)

    other_superadmin = User.objects.create_user(username="other_sa", email="osa@example.test", role=Role.SUPERADMIN, organization=other_org, password=PASSWORD)
    other_req = User.objects.create_user(username="other_req", email="oreq@example.test", department=Department.IT, role=Role.REQUESTER, organization=other_org, password=PASSWORD)

    cat = ExpenseCategory.objects.create(organization=org, name="Operations Supplies", created_by=admin)
    other_cat = ExpenseCategory.objects.create(organization=other_org, name="Other Supplies", created_by=other_superadmin)

    # Expense 1: Approved in 2026-12 across IT department with 5% WHT
    e1 = Expense.objects.create(
        organization=org, created_by=it_req, expense_number="EXP-2026-0001",
        title="Software License", category=cat, department=Department.IT, branch="Lagos",
        due_date=date(2026, 12, 5), total=Decimal("1000.00"),
    )
    ExpenseItem.objects.create(expense=e1, description="Annual seat", quantity=1, unit_price=1000)
    e1 = transition(e1, it_req, "submit")
    e1 = transition(e1, it_rev, "review")
    e1 = transition(e1, fincon, "review", wht_classification="RATE_5_TECH_ICT")
    e1 = transition(e1, approver, "approve")
    e1 = transition(e1, final_approver, "approve")

    # Expense 2: Approved in 2026-12 across Operation department with 0% WHT + evidence
    e2 = Expense.objects.create(
        organization=org, created_by=ops_req, expense_number="EXP-2026-0002",
        title="Stationery", category=cat, department=Department.OPERATION, branch="Abuja",
        due_date=date(2026, 12, 10), total=Decimal("500.00"),
    )
    ExpenseItem.objects.create(expense=e2, description="Paper reams", quantity=5, unit_price=100)
    ExpenseEvidence.objects.create(
        expense=e2, uploaded_by=ops_req, category=ExpenseEvidence.Category.INVOICE_RECEIPT,
        file=SimpleUploadedFile("inv.pdf", b"%PDF-1.4 inv"), original_name="inv.pdf", size=12,
    )
    e2 = transition(e2, ops_req, "submit")
    e2 = transition(e2, ops_rev, "review")
    e2 = transition(e2, fincon, "review", wht_classification="NON_TAXABLE_0")
    e2 = transition(e2, approver, "approve")
    e2 = transition(e2, final_approver, "approve")

    # Expense 3: Pending final approval in 2026-12 (must NOT appear in approved schedule)
    e3 = Expense.objects.create(
        organization=org, created_by=it_req, expense_number="EXP-2026-0003",
        title="Router", category=cat, department=Department.IT, branch="Lagos",
        due_date=date(2026, 12, 12), total=Decimal("200.00"),
    )
    ExpenseItem.objects.create(expense=e3, description="Router", quantity=1, unit_price=200)
    e3 = transition(e3, it_req, "submit")
    e3 = transition(e3, it_rev, "review")
    e3 = transition(e3, fincon, "review", wht_classification="NON_TAXABLE_0")
    e3 = transition(e3, approver, "approve")

    # Expense 4: Approved in 2026-11 (previous month)
    e4 = Expense.objects.create(
        organization=org, created_by=it_req, expense_number="EXP-2026-0004",
        title="November Bill", category=cat, department=Department.IT, branch="Lagos",
        due_date=date(2026, 11, 20), total=Decimal("300.00"),
    )
    ExpenseItem.objects.create(expense=e4, description="Courier", quantity=1, unit_price=300)
    e4 = transition(e4, it_req, "submit")
    e4 = transition(e4, it_rev, "review")
    e4 = transition(e4, fincon, "review", wht_classification="NON_TAXABLE_0")
    e4 = transition(e4, approver, "approve")
    e4 = transition(e4, final_approver, "approve")
    Comment.objects.create(expense=e4, author=it_req, text="November note")

    # Other org expense (must never be touched or leaked)
    other_exp = Expense.objects.create(
        organization=other_org, created_by=other_req, expense_number="EXP-2026-0001",
        title="Other Org Item", category=other_cat, department=Department.IT, branch="Lagos",
        due_date=date(2026, 12, 5), status=ExpenseStatus.APPROVED, total=Decimal("999.00"),
    )

    ExpenseNumberSequence.objects.create(organization=org, year=2026, last_number=4)
    ExpenseNumberSequence.objects.create(organization=other_org, year=2026, last_number=1)

    return {
        "org": org, "other_org": other_org,
        "it_req": it_req, "it_rev": it_rev, "ops_req": ops_req, "ops_rev": ops_rev,
        "fincon": fincon, "approver": approver, "final_approver": final_approver,
        "admin": admin, "superadmin": superadmin, "other_exp": other_exp,
        "cat": cat, "e1": e1, "e2": e2, "e3": e3, "e4": e4,
    }


def test_monthly_schedule_permissions_and_contents(org_data):
    url = "/api/expenses/monthly-schedule/?month=2026-12"

    # Denied for non-Operation, FinCon, Approver, Final Approver
    for denied in (org_data["it_req"], org_data["it_rev"], org_data["fincon"], org_data["approver"], org_data["final_approver"]):
        assert api(denied).get(url).status_code == 403

    # Allowed for Operation department (Requester & Reviewer), Admin, Super Admin
    for allowed in (org_data["ops_req"], org_data["ops_rev"], org_data["admin"], org_data["superadmin"]):
        res = api(allowed).get(url)
        assert res.status_code == 200, res.data
        assert res.data["month"] == "2026-12"
        assert res.data["month_label"] == "December 2026"
        assert res.data["count"] == 2
        assert res.data["gross_total"] == "1500.00"
        assert res.data["wht_total"] == "50.00"
        assert res.data["net_total"] == "1450.00"
        numbers = [row["expense_number"] for row in res.data["expenses"]]
        assert numbers == ["EXP-2026-0001", "EXP-2026-0002"]
        assert res.data["expenses"][0]["reviewed_by_name"] == org_data["it_rev"].name
        assert res.data["expenses"][1]["reviewed_by_name"] == org_data["ops_rev"].name
        assert [row["approved_by_name"] for row in res.data["expenses"]] == ["Main Approver", "Main Approver"]
        # Stealth Final Approver & digital signature blobs must never appear in schedule
        payload_text = str(res.data)
        assert "Stealth" not in payload_text
        assert "final_approved" not in payload_text
        assert "signature_data" not in payload_text

    # Invalid month returns 400
    assert api(org_data["ops_rev"]).get("/api/expenses/monthly-schedule/?month=2026-13").status_code == 400


def test_clear_history_permissions_and_month_vs_all_scopes(org_data):
    url = "/api/expenses/clear-history/"

    # Only SUPERADMIN can clear expense history
    for denied in (org_data["admin"], org_data["approver"], org_data["final_approver"], org_data["ops_rev"], org_data["it_req"]):
        assert api(denied).post(url, {"scope": "all", "current_password": PASSWORD}, format="json").status_code == 403

    sa = org_data["superadmin"]

    # Wrong password rejected
    assert api(sa).post(url, {"scope": "all", "current_password": "wrong"}, format="json").status_code == 400
    assert Expense.objects.filter(organization=org_data["org"]).count() == 4

    # Clear single month (2026-11): deletes only e4 and its history/comments, preserves 2026-12 & sequence
    res_month = api(sa).post(url, {"scope": "month", "month": "2026-11", "current_password": PASSWORD}, format="json")
    assert res_month.status_code == 200, res_month.data
    assert res_month.data["deleted_expenses"] == 1
    assert Expense.objects.filter(organization=org_data["org"]).count() == 3
    assert not Expense.objects.filter(pk=org_data["e4"].pk).exists()
    assert not HistoricalExpense.objects.filter(organization=org_data["org"], id=org_data["e4"].pk).exists()
    assert ExpenseNumberSequence.objects.get(organization=org_data["org"], year=2026).last_number == 4

    # Clear all: deletes all remaining org expenses, evidence, items, history, and resets sequence;
    # preserves users, categories, and other organization data
    ev_path = org_data["e2"].evidence.first().file.name
    assert org_data["e2"].evidence.first().file.storage.exists(ev_path)

    res_all = api(sa).post(url, {"scope": "all", "current_password": PASSWORD}, format="json")
    assert res_all.status_code == 200, res_all.data
    assert res_all.data["deleted_expenses"] == 3
    assert Expense.objects.filter(organization=org_data["org"]).count() == 0
    assert HistoricalExpense.objects.filter(organization=org_data["org"]).count() == 0
    assert HistoricalExpenseItem.objects.filter(expense_id=org_data["e1"].pk).count() == 0
    assert ExpenseNumberSequence.objects.filter(organization=org_data["org"]).count() == 0
    assert ExpenseNumberSequence.next_number(org_data["org"]) == f"EXP-{date.today().year}-0001"

    # Preserved users, categories, and other org
    assert User.objects.filter(organization=org_data["org"]).count() == 9
    assert ExpenseCategory.objects.filter(organization=org_data["org"]).count() == 1
    assert Expense.objects.filter(organization=org_data["other_org"]).count() == 1
