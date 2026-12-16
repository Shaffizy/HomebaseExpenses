import calendar
from datetime import date, datetime, timedelta, timezone as dt_timezone
from decimal import Decimal, ROUND_HALF_UP
import re
from django.db.models import Q
from django.db import transaction, IntegrityError
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from accounts.models import ADMIN_ROLES, Department, Role, can_view_monthly_schedule
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.exceptions import ValidationError

from .models import (
    Expense,
    ExpenseStatus,
    Comment,
    ExpenseCategory,
    ExpenseEvidence,
    ExpenseItem,
    ExpenseNumberSequence,
    HistoricalExpense,
    HistoricalExpenseItem,
)
from .permissions import ExpenseAccessPermission, CategoryAccessPermission
from .serializers import ExpenseSerializer, CommentSerializer, ExpenseEvidenceSerializer, ExpenseCategorySerializer
from .services import (
    TransitionError,
    can_comment,
    can_see_final_approver,
    close_expense,
    transition,
    current_stage_comment,
    current_stage_record,
)

# bookkeeping fields that are not interesting in a history diff
HISTORY_EXCLUDE = {
    "id",
    "created_at",
    "updated_at",
    "history_id",
    "history_type",
    "history_user",
    "history_date",
    "history_change_reason",
}
HISTORY_TYPE_LABEL = {"+": "create", "-": "delete", "~": "update"}


STEALTH_HISTORY_FIELDS = {"assigned_final_approver_id", "final_approved_by_id", "final_approved_at"}
LAGOS_TZ = dt_timezone(timedelta(hours=1))
MONTH_RE = re.compile(r"^(\d{4})-(0[1-9]|1[0-2])$")


def _parse_year_month(value: str | None) -> tuple[int, int, str]:
    if value is None or not str(value).strip():
        now_lagos = timezone.now().astimezone(LAGOS_TZ)
        return now_lagos.year, now_lagos.month, f"{now_lagos.year:04d}-{now_lagos.month:02d}"
    match = MONTH_RE.match(str(value).strip())
    if not match:
        raise ValueError("Invalid month")
    year, month = int(match.group(1)), int(match.group(2))
    return year, month, f"{year:04d}-{month:02d}"


def _parse_iso_date(value: str | None) -> date:
    if value is None or not str(value).strip():
        return timezone.now().astimezone(LAGOS_TZ).date()
    return datetime.strptime(str(value).strip(), "%Y-%m-%d").date()


def _day_date_q(day_date: date) -> Q:
    start_dt = datetime(day_date.year, day_date.month, day_date.day, tzinfo=LAGOS_TZ)
    end_dt = start_dt + timedelta(days=1)
    return (
        Q(due_date=day_date)
        | Q(due_date__isnull=True, treated_at__gte=start_dt, treated_at__lt=end_dt)
        | Q(due_date__isnull=True, treated_at__isnull=True, approved_at__gte=start_dt, approved_at__lt=end_dt)
        | Q(
            due_date__isnull=True,
            treated_at__isnull=True,
            approved_at__isnull=True,
            created_at__gte=start_dt,
            created_at__lt=end_dt,
        )
    )


def _month_date_q(year: int, month: int) -> Q:
    return (
        Q(due_date__year=year, due_date__month=month)
        | Q(due_date__isnull=True, treated_at__year=year, treated_at__month=month)
        | Q(due_date__isnull=True, treated_at__isnull=True, approved_at__year=year, approved_at__month=month)
        | Q(due_date__isnull=True, treated_at__isnull=True, approved_at__isnull=True, created_at__year=year, created_at__month=month)
    )


def _record_fields(record) -> dict:
    return {
        field.attname: getattr(record, field.attname)
        for field in record._meta.local_fields
        if not field.name.startswith("history_")
    }


def _diff_records(records, source: str, include_stealth: bool = True, fallback_approver_username: str | None = None) -> list[dict]:
    """Turn an ordered (oldest first) list of simple-history records into
    entries of {date, user, type, source, changes}."""
    entries = []
    previous = None
    last_approver_username = fallback_approver_username
    for record in records:
        current = _record_fields(record)
        history_user = record.history_user if record.history_user_id else None
        actor_username = history_user.username if history_user else None

        if not include_stealth and source == "expense":
            if history_user and history_user.role == Role.APPROVER and current.get("status") == ExpenseStatus.PENDING_FINAL_APPROVAL:
                last_approver_username = history_user.username
            if current.get("status") == ExpenseStatus.PENDING_FINAL_APPROVAL:
                current["status"] = ExpenseStatus.SUBMITTED
                current["approved_by_id"] = None
                current["approved_at"] = None
            if history_user and history_user.role == Role.FINAL_APPROVER:
                if current.get("status") == ExpenseStatus.APPROVED:
                    actor_username = last_approver_username or "Approval Review"
                elif current.get("status") in (ExpenseStatus.RETURNED, ExpenseStatus.REJECTED):
                    actor_username = "Approval Review"

        old = previous if previous is not None else {}
        changes = {}
        excluded = HISTORY_EXCLUDE if include_stealth else (HISTORY_EXCLUDE | STEALTH_HISTORY_FIELDS)
        for field, new_value in current.items():
            if field in excluded:
                continue
            old_value = old.get(field)
            if old_value != new_value:
                changes[field] = [old_value, new_value]
        if record.history_type == "~" and not changes:
            previous = current
            continue
        entries.append(
            {
                "date": record.history_date,
                "user": actor_username,
                "type": HISTORY_TYPE_LABEL.get(record.history_type, record.history_type),
                "source": source,
                "changes": changes,
            }
        )
        previous = current
    return entries


def expense_history(expense: Expense, include_stealth: bool = True) -> list[dict]:
    from .models import HistoricalExpenseItem

    fallback_approver = expense.approved_by.username if expense.approved_by_id else None
    expense_entries = _diff_records(
        sorted(expense.history.select_related("history_user").all(), key=lambda r: (r.history_date, r.history_id)),
        "expense",
        include_stealth=include_stealth,
        fallback_approver_username=fallback_approver,
    )
    item_records = sorted(
        HistoricalExpenseItem.objects.select_related("history_user").filter(expense_id=expense.id),
        key=lambda r: (r.history_date, r.history_id),
    )
    item_entries = _diff_records(item_records, "item", include_stealth=include_stealth)
    return sorted(
        expense_entries + item_entries, key=lambda e: e["date"], reverse=True
    )


class ExpenseViewSet(viewsets.ModelViewSet):
    serializer_class = ExpenseSerializer
    permission_classes = [IsAuthenticated, ExpenseAccessPermission]
    lookup_field = "pk"

    def get_queryset(self):
        queryset = (
            Expense.objects.filter(organization=self.request.user.organization)
            .select_related(
                "created_by",
                "organization",
                "assigned_reviewer",
                "reviewed_by",
                "fincon_reviewed_by",
                "assigned_approver",
                "approved_by",
                "assigned_final_approver",
                "final_approved_by",
                "treated_by",
                "category",
            )
            .prefetch_related("items")
        )
        if self.request.user.role == Role.REQUESTER:
            if self.request.user.department == Expense.Department.OPERATION:
                queryset = queryset.filter(
                    Q(created_by=self.request.user) | Q(status__in=[ExpenseStatus.APPROVED, ExpenseStatus.TREATED])
                )
            else:
                queryset = queryset.filter(created_by=self.request.user)
        if self.request.user.role == Role.REVIEWER:
            dept = self.request.user.department
            reviewer_filter = Q(created_by=self.request.user) | (
                (Q(assigned_reviewer=self.request.user, department=dept) | Q(reviewed_by=self.request.user, department=dept))
                & ~Q(department="")
            )
            if dept == Expense.Department.FINCON:
                reviewer_filter |= Q(assigned_reviewer=self.request.user, status=ExpenseStatus.IN_FINCON_REVIEW) | Q(
                    fincon_reviewed_by=self.request.user
                )
            elif dept == Expense.Department.OPERATION:
                reviewer_filter |= Q(status__in=[ExpenseStatus.APPROVED, ExpenseStatus.TREATED])
            queryset = queryset.filter(reviewer_filter)
        if self.action == "list":
            queryset = queryset.defer("approved_signature_data", "requested_signature_data", "reviewed_signature_data")
        status_param = self.request.query_params.get("status")
        if status_param in ExpenseStatus.values:
            if status_param == ExpenseStatus.PENDING_FINAL_APPROVAL and not can_see_final_approver(self.request.user):
                return queryset.none()
            if status_param == ExpenseStatus.SUBMITTED and not can_see_final_approver(self.request.user):
                queryset = queryset.filter(status__in=[ExpenseStatus.SUBMITTED, ExpenseStatus.PENDING_FINAL_APPROVAL])
            else:
                queryset = queryset.filter(status=status_param)
        search = self.request.query_params.get("search", "").strip()
        if search:
            queryset = queryset.filter(
                Q(expense_number__icontains=search)
                | Q(category__name__icontains=search) | Q(title__icontains=search)
                | Q(department__icontains=search) | Q(branch__icontains=search)
            )
        department_param = self.request.query_params.get("department", "").strip()
        if department_param in Expense.Department.values:
            queryset = queryset.filter(department=department_param)
        return queryset

    @action(detail=False, methods=["get"])
    def options(self, request):
        return Response({
            "departments": [{"value": value, "label": label} for value, label in Expense.Department.choices],
            "branches": [{"value": value, "label": label} for value, label in Expense.Branch.choices],
            "wht_classifications": [
                {"value": value, "label": label, "rate": f"{Expense.WHT_RATES[value]:.2f}"}
                for value, label in Expense.WhtClassification.choices
            ],
        })

    def _run_action(self, request, action_name: str):
        expense = self.get_object()
        try:
            expense = transition(
                expense,
                request.user,
                action_name,
                comment=request.data.get("comment"),
                wht_classification=request.data.get("wht_classification"),
            )
        except TransitionError as exc:
            return Response({"detail": exc.message}, status=exc.status_code)
        return Response(ExpenseSerializer(expense, context={"request": request}).data)

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        return self._run_action(request, "submit")

    @action(detail=True, methods=["post"])
    def review(self, request, pk=None):
        return self._run_action(request, "review")

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        return self._run_action(request, "approve")

    @action(detail=True, methods=["post"])
    def treat(self, request, pk=None):
        return self._run_action(request, "treat")

    @action(detail=True, methods=["post"], url_path="return", url_name="return")
    def return_expense(self, request, pk=None):
        return self._run_action(request, "return")

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        return self._run_action(request, "reject")

    @action(detail=True, methods=["get", "post"], url_path="comments")
    def comments(self, request, pk=None):
        expense = self.get_object()
        if request.method == "GET":
            queryset = expense.comments.select_related("author").all()
            if not can_see_final_approver(request.user) and expense.status == ExpenseStatus.PENDING_FINAL_APPROVAL:
                queryset = queryset.exclude(author__role=Role.FINAL_APPROVER)
            return Response(CommentSerializer(queryset, many=True, context={"request": request}).data)

        text = request.data.get("text")
        if not isinstance(text, str):
            return Response({"detail": "Text must be a string."}, status=400)
        text = text.strip()
        if not text:
            return Response({"detail": "Text is required."}, status=status.HTTP_400_BAD_REQUEST)
        with transaction.atomic():
            expense = Expense.objects.select_for_update().get(pk=expense.pk)
            if not can_comment(request.user, expense):
                return Response({"detail": "You cannot comment on this expense."}, status=403)
            stage = current_stage_record(expense)
            comment = Comment.objects.create(expense=expense, author=request.user, text=text, stage_history_id=stage.history_id)
        return Response(CommentSerializer(comment, context={"request": request}).data, status=201)

    @action(detail=True, methods=["get"], url_path="action-comment")
    def action_comment(self, request, pk=None):
        expense = self.get_object()
        comment = current_stage_comment(expense, request.user) if can_comment(request.user, expense) else None
        return Response(CommentSerializer(comment, context={"request": request}).data if comment else None)

    @action(detail=True, methods=["post"])
    def close(self, request, pk=None):
        expense = self.get_object()
        try:
            expense = close_expense(expense, request.user)
        except TransitionError as exc:
            return Response({"detail": exc.message}, status=exc.status_code)
        return Response(ExpenseSerializer(expense, context={"request": request}).data)

    @action(detail=True, methods=["get"])
    def history(self, request, pk=None):
        expense = self.get_object()
        return Response(expense_history(expense, include_stealth=can_see_final_approver(request.user)))

    def _can_manage_evidence(self, user, expense):
        return user.role in (Role.REQUESTER, Role.REVIEWER) and expense.created_by_id == user.id and expense.status in (ExpenseStatus.DRAFT, ExpenseStatus.RETURNED)

    @action(detail=True, methods=["get", "post"])
    def evidence(self, request, pk=None):
        expense = self.get_object()
        if request.method == "GET":
            return Response(ExpenseEvidenceSerializer(expense.evidence.all(), many=True).data)
        serializer = ExpenseEvidenceSerializer(data=request.data)
        with transaction.atomic():
            expense = Expense.objects.select_for_update().get(pk=expense.pk)
            if not self._can_manage_evidence(request.user, expense):
                return Response({"detail": "Only the expense owner can attach evidence to a draft or returned expense."}, status=403)
            serializer.is_valid(raise_exception=True)
            file = serializer.validated_data["file"]
            serializer.save(expense=expense, uploaded_by=request.user, original_name=file.name, size=file.size)
        return Response(serializer.data, status=201)

    @action(detail=True, methods=["get", "delete"], url_path=r"evidence/(?P<evidence_id>[0-9]+)")
    def evidence_document(self, request, pk=None, evidence_id=None):
        expense = self.get_object()
        if request.method == "GET":
            document = get_object_or_404(expense.evidence, pk=evidence_id)
            response = FileResponse(document.file.open("rb"), as_attachment=True, filename=document.original_name, content_type="application/octet-stream")
            response["X-Content-Type-Options"] = "nosniff"
            response["Cache-Control"] = "private, no-store"
            return response
        with transaction.atomic():
            expense = Expense.objects.select_for_update().get(pk=expense.pk)
            if not self._can_manage_evidence(request.user, expense):
                return Response({"detail": "Evidence cannot be removed from this expense."}, status=403)
            document = get_object_or_404(expense.evidence, pk=evidence_id)
            document.delete()
        return Response(status=204)

    def _build_report_payload(self, queryset, *, include_status: bool = False, can_see_stealth: bool = True, use_treated_date: bool = True) -> dict:
        rows = []
        gross_sum = Decimal("0.00")
        wht_sum = Decimal("0.00")
        net_sum = Decimal("0.00")

        for exp in queryset:
            gross = (exp.total or Decimal("0.00")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            wht = (exp.wht_amount or Decimal("0.00")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            net = (gross - wht).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            gross_sum += gross
            wht_sum += wht
            net_sum += net
            if use_treated_date:
                row_date = exp.treated_at.astimezone(LAGOS_TZ).date() if exp.treated_at else (exp.due_date or exp.created_at.astimezone(LAGOS_TZ).date())
            else:
                row_date = (
                    exp.due_date
                    or (exp.treated_at.astimezone(LAGOS_TZ).date() if exp.treated_at else None)
                    or (exp.approved_at.astimezone(LAGOS_TZ).date() if exp.approved_at else None)
                    or exp.created_at.astimezone(LAGOS_TZ).date()
                )
            hide_stealth = not can_see_stealth and exp.status == ExpenseStatus.PENDING_FINAL_APPROVAL
            row_status = ExpenseStatus.SUBMITTED if hide_stealth else exp.status
            row_status_label = ExpenseStatus(row_status).label
            approved_by_name = None if hide_stealth else (exp.approved_by.name if exp.approved_by_id else None)
            approved_at = None if hide_stealth else (exp.approved_at.isoformat() if exp.approved_at else None)
            entry = {
                "id": exp.pk,
                "expense_number": exp.expense_number,
                "date": row_date.isoformat() if row_date else "",
                "requested_by": exp.created_by.name if exp.created_by_id else "",
                "department": exp.department,
                "branch": exp.branch,
                "category_name": exp.title or (exp.category.name if exp.category_id else "Untitled expense"),
                "particulars": "; ".join(item.description for item in exp.items.all()),
                "currency": exp.currency,
                "total": f"{gross:.2f}",
                "wht_rate": f"{(exp.wht_rate or Decimal('0.00')):.2f}",
                "wht_amount": f"{wht:.2f}",
                "net_total": f"{net:.2f}",
                "reviewed_by_name": exp.reviewed_by.name if exp.reviewed_by_id else None,
                "fincon_reviewed_by_name": exp.fincon_reviewed_by.name if exp.fincon_reviewed_by_id else None,
                "approved_by_name": approved_by_name,
                "approved_at": approved_at,
                "treated_by_name": exp.treated_by.name if exp.treated_by_id else None,
                "treated_at": exp.treated_at.isoformat() if exp.treated_at else None,
            }
            if include_status:
                entry["status"] = row_status
                entry["status_label"] = row_status_label
            rows.append(entry)

        return {
            "count": len(rows),
            "gross_total": f"{gross_sum.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP):.2f}",
            "wht_total": f"{wht_sum.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP):.2f}",
            "net_total": f"{net_sum.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP):.2f}",
            "expenses": rows,
        }

    @action(detail=False, methods=["get"], url_path="monthly-schedule")
    def monthly_schedule(self, request):
        if not can_view_monthly_schedule(request.user):
            return Response(
                {"detail": "Only Operations, administrators, and super administrators can view the daily treated history."},
                status=403,
            )
        raw_date = request.query_params.get("date")
        raw_month = request.query_params.get("month")
        if raw_month and str(raw_month).strip() and not (raw_date and str(raw_date).strip()):
            try:
                year, month, month_str = _parse_year_month(raw_month)
            except ValueError:
                return Response({"detail": "Choose a valid month in YYYY-MM format."}, status=400)
            period = "month"
            date_str = None
            start_dt = datetime(year, month, 1, tzinfo=LAGOS_TZ)
            end_dt = datetime(year + 1, 1, 1, tzinfo=LAGOS_TZ) if month == 12 else datetime(year, month + 1, 1, tzinfo=LAGOS_TZ)
            month_label = f"{calendar.month_name[month]} {year}"
            period_label = month_label
        else:
            try:
                day_date = _parse_iso_date(raw_date)
            except ValueError:
                return Response({"detail": "Choose a valid date in YYYY-MM-DD format."}, status=400)
            period = "day"
            date_str = day_date.isoformat()
            month_str = f"{day_date.year:04d}-{day_date.month:02d}"
            start_dt = datetime(day_date.year, day_date.month, day_date.day, tzinfo=LAGOS_TZ)
            end_dt = start_dt + timedelta(days=1)
            month_label = f"{calendar.month_name[day_date.month]} {day_date.year}"
            period_label = f"{day_date.day} {calendar.month_name[day_date.month]} {day_date.year}"

        queryset = (
            Expense.objects.filter(
                organization=request.user.organization,
                status=ExpenseStatus.TREATED,
                treated_at__gte=start_dt,
                treated_at__lt=end_dt,
            )
            .select_related("created_by", "category", "reviewed_by", "fincon_reviewed_by", "approved_by", "treated_by")
            .prefetch_related("items")
            .defer("requested_signature_data", "reviewed_signature_data", "approved_signature_data")
            .order_by("treated_at", "id")
        )
        payload = self._build_report_payload(queryset, include_status=False, can_see_stealth=can_see_final_approver(request.user), use_treated_date=True)

        return Response({
            "period": period,
            "date": date_str,
            "month": month_str,
            "period_label": period_label,
            "month_label": month_label,
            "organization_name": request.user.organization.name,
            "currency": "NGN",
            **payload,
        })

    @action(detail=False, methods=["get"], url_path="expense-history")
    def expense_history_report(self, request):
        if not can_view_monthly_schedule(request.user):
            return Response(
                {"detail": "Only Operations, administrators, and super administrators can view expense history."},
                status=403,
            )
        queryset = Expense.objects.filter(organization=request.user.organization)
        dept = request.user.department
        if request.user.role == Role.REQUESTER:
            queryset = queryset.filter(
                Q(created_by=request.user) | Q(status__in=[ExpenseStatus.APPROVED, ExpenseStatus.TREATED])
            )
        elif request.user.role == Role.REVIEWER:
            queryset = queryset.filter(
                Q(created_by=request.user)
                | ((Q(assigned_reviewer=request.user, department=dept) | Q(reviewed_by=request.user, department=dept)) & ~Q(department=""))
                | Q(status__in=[ExpenseStatus.APPROVED, ExpenseStatus.TREATED])
            )

        raw_date = (request.query_params.get("date") or "").strip()
        raw_month = (request.query_params.get("month") or "").strip()
        date_str = None
        month_str = None
        if raw_date:
            try:
                day_date = _parse_iso_date(raw_date)
            except ValueError:
                return Response({"detail": "Choose a valid date in YYYY-MM-DD format."}, status=400)
            period = "day"
            date_str = day_date.isoformat()
            month_str = f"{day_date.year:04d}-{day_date.month:02d}"
            period_label = f"{day_date.day} {calendar.month_name[day_date.month]} {day_date.year}"
            queryset = queryset.filter(_day_date_q(day_date))
        elif raw_month:
            try:
                year, month, month_str = _parse_year_month(raw_month)
            except ValueError:
                return Response({"detail": "Choose a valid month in YYYY-MM format."}, status=400)
            period = "month"
            period_label = f"{calendar.month_name[month]} {year}"
            queryset = queryset.filter(_month_date_q(year, month))
        else:
            period = "all"
            period_label = "All Dates"

        status_param = (request.query_params.get("status") or "").strip()
        if status_param:
            if status_param not in ExpenseStatus.values:
                return Response({"detail": "Choose a valid expense status."}, status=400)
            if status_param == ExpenseStatus.PENDING_FINAL_APPROVAL and not can_see_final_approver(request.user):
                queryset = queryset.none()
            elif status_param == ExpenseStatus.SUBMITTED and not can_see_final_approver(request.user):
                queryset = queryset.filter(status__in=[ExpenseStatus.SUBMITTED, ExpenseStatus.PENDING_FINAL_APPROVAL])
            else:
                queryset = queryset.filter(status=status_param)

        department_param = (request.query_params.get("department") or "").strip()
        if department_param:
            if department_param not in Expense.Department.values:
                return Response({"detail": "Choose a valid department."}, status=400)
            queryset = queryset.filter(department=department_param)

        search = (request.query_params.get("search") or "").strip()
        if search:
            queryset = queryset.filter(
                Q(expense_number__icontains=search)
                | Q(title__icontains=search)
                | Q(category__name__icontains=search)
                | Q(branch__icontains=search)
                | Q(created_by__first_name__icontains=search)
                | Q(created_by__last_name__icontains=search)
                | Q(created_by__username__icontains=search)
            )

        queryset = (
            queryset.select_related("created_by", "category", "reviewed_by", "fincon_reviewed_by", "approved_by", "treated_by")
            .prefetch_related("items")
            .defer("requested_signature_data", "reviewed_signature_data", "approved_signature_data")
            .order_by("-created_at", "-id")
        )
        payload = self._build_report_payload(queryset, include_status=True, can_see_stealth=can_see_final_approver(request.user), use_treated_date=False)

        return Response({
            "period": period,
            "date": date_str,
            "month": month_str,
            "period_label": period_label,
            "status": status_param or "",
            "department": department_param or "",
            "organization_name": request.user.organization.name,
            "currency": "NGN",
            **payload,
        })

    @action(detail=False, methods=["post"], url_path="clear-history")
    def clear_history(self, request):
        if not (request.user.is_active and request.user.role == Role.SUPERADMIN and request.user.is_staff):
            return Response({"detail": "Only a super administrator can clear expense history."}, status=403)
        password = request.data.get("current_password", "")
        if not isinstance(password, str) or not request.user.check_password(password):
            return Response({"current_password": ["Current password is incorrect."]}, status=400)
        scope = request.data.get("scope", "all")
        if scope not in ("all", "month"):
            return Response({"detail": "Choose whether to clear all expenses or a selected month."}, status=400)

        month_str = None
        if scope == "month":
            raw_month = request.data.get("month")
            if not raw_month or not str(raw_month).strip():
                return Response({"detail": "Choose a valid month in YYYY-MM format."}, status=400)
            try:
                year, month, month_str = _parse_year_month(raw_month)
            except ValueError:
                return Response({"detail": "Choose a valid month in YYYY-MM format."}, status=400)

        org = request.user.organization
        with transaction.atomic():
            target_qs = Expense.objects.filter(organization=org)
            if scope == "month":
                target_qs = target_qs.filter(_month_date_q(year, month))
            expense_ids = list(target_qs.values_list("id", flat=True))
            deleted_count = len(expense_ids)

            for ev in ExpenseEvidence.objects.filter(expense_id__in=expense_ids):
                ev.delete()
            Comment.objects.filter(expense_id__in=expense_ids).delete()
            ExpenseItem.objects.filter(expense_id__in=expense_ids).delete()

            if scope == "all":
                Expense.objects.filter(organization=org).delete()
                HistoricalExpenseItem.objects.filter(expense_id__in=expense_ids).delete()
                HistoricalExpense.objects.filter(organization=org).delete()
                ExpenseNumberSequence.objects.filter(organization=org).delete()
            else:
                Expense.objects.filter(organization=org, id__in=expense_ids).delete()
                HistoricalExpenseItem.objects.filter(expense_id__in=expense_ids).delete()
                HistoricalExpense.objects.filter(organization=org, id__in=expense_ids).delete()

        return Response({
            "deleted_expenses": deleted_count,
            "scope": scope,
            "month": month_str,
        })

class ExpenseCategoryViewSet(viewsets.ModelViewSet):
    serializer_class = ExpenseCategorySerializer
    permission_classes = [IsAuthenticated, CategoryAccessPermission]
    pagination_class = None

    def get_queryset(self):
        queryset = ExpenseCategory.objects.filter(organization=self.request.user.organization)
        if self.request.user.role not in ADMIN_ROLES or self.request.query_params.get("include_inactive") != "1":
            queryset = queryset.filter(is_active=True)
        return queryset

    def perform_create(self, serializer):
        try:
            with transaction.atomic():
                serializer.save(organization=self.request.user.organization, created_by=self.request.user)
        except IntegrityError:
            raise ValidationError({"name": "This category already exists."})

    def perform_update(self, serializer):
        try:
            with transaction.atomic():
                serializer.save()
        except IntegrityError:
            raise ValidationError({"name": "This category already exists."})

    def destroy(self, request, *args, **kwargs):
        category = self.get_object()
        category.is_active = False
        category.save(update_fields=["is_active"])
        return Response(status=204)
