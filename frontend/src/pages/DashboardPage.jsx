import { useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { FileSpreadsheet, History } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { ExpenseHistoryModal } from "../components/ExpenseHistoryModal";
import { MonthlyScheduleModal } from "../components/MonthlyScheduleModal";
import { Card, ErrorState, PageHeader, Spinner, StatusBadge, formatMoney } from "../components/ui";
import { errorMessage, listExpenses } from "../lib/api";
import { STATUS_LABELS, canPrintExpenseSchedule, isAdminRole, isOperationsUser, statusesForRole } from "../lib/types";
function actionStatusesFor(role) {
    switch (role) {
        case "REQUESTER":
            return ["DRAFT", "RETURNED"];
        case "REVIEWER":
            return ["IN_REVIEW", "IN_FINCON_REVIEW", "DRAFT", "RETURNED"];
        case "APPROVER":
            return ["SUBMITTED"];
        case "FINAL_APPROVER":
            return ["PENDING_FINAL_APPROVAL"];
        default:
            return [];
    }
}
const ACTION_LIST_LABEL = {
    REQUESTER: "Your drafts & returns",
    REVIEWER: "Your reviews, drafts and returns",
    APPROVER: "Waiting for your approval",
    FINAL_APPROVER: "Waiting for your final approval",
    ADMIN: "All active expenses",
    SUPERADMIN: "All active expenses",
};
const STATUS_ACCENT = {
    DRAFT: "bg-[#a3a3a3]",
    IN_REVIEW: "bg-[#e0e7ff] text-[#3730a3]",
    IN_FINCON_REVIEW: "bg-[#a855f7]",
    SUBMITTED: "bg-[#60a5fa]",
    PENDING_FINAL_APPROVAL: "bg-[#4f46e5]",
    APPROVED: "bg-[#4ade80]",
    TREATED: "bg-[#14b8a6]",
    RETURNED: "bg-[#fbbf24]",
    REJECTED: "bg-[#f87171]",
    CLOSED: "bg-[#a8a29e]",
};
export function DashboardPage() {
    const { user } = useAuth();
    const [today] = useState(() => new Date().toLocaleDateString());
    const [historyOpen, setHistoryOpen] = useState(false);
    const [scheduleOpen, setScheduleOpen] = useState(false);
    const isOps = isOperationsUser(user);
    const canSchedule = canPrintExpenseSchedule(user);
    const statuses = statusesForRole(user?.role);
    const countResults = useQueries({
        queries: statuses.map((status) => ({
            queryKey: ["expenses", "count", status],
            queryFn: () => listExpenses({ status, page: 1 }),
            staleTime: 30_000,
        })),
    });
    const actionStatuses = actionStatusesFor(user?.role);
    const needsActionQuery = useQuery({
        queryKey: ["expenses", "needs-action", user?.role],
        queryFn: async () => {
            const pages = await Promise.all(actionStatuses.map((status) => listExpenses({ status, page: 1 })));
            const items = pages.flatMap((page) => page.results);
            return user?.role === "APPROVER" ? items.filter((item) => item.can_act !== false) : items;
        },
        enabled: actionStatuses.length > 0,
    });
    const toTreatQuery = useQuery({
        queryKey: ["expenses", "to-treat", user?.id],
        queryFn: () => listExpenses({ status: "APPROVED", page: 1 }),
        enabled: isOps,
    });
    const countsLoading = countResults.some((q) => q.isLoading);
    const countsError = countResults.find((q) => q.isError);
    return (<div>
      <PageHeader title="Dashboard" subtitle={isAdminRole(user?.role)
            ? `${user?.role === "SUPERADMIN" ? "Super Admin" : "Admin"} view — workflow overview for your organisation.`
            : `Good to see you, ${user?.name ?? ""}. Here is what needs you.`} actions={canSchedule ? (<>
              <button type="button" onClick={() => setHistoryOpen(true)} className="inline-flex items-center gap-2 rounded-full border border-[var(--color-line)] bg-white px-4 py-2 text-sm font-bold text-[var(--color-ink)] hover:bg-[var(--color-linen)]">
                <History size={16}/>Expense history
              </button>
              <button type="button" onClick={() => setScheduleOpen(true)} className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-bold text-[#115e59] hover:bg-teal-100">
                <FileSpreadsheet size={16}/>Daily treated
              </button>
            </>) : undefined}/>

      {/* strip */}
      <section className="overflow-hidden rounded-lg border border-[var(--color-line)] bg-white shadow-[0_8px_30px_rgba(14,26,46,0.06)]">
        <div className="flex items-center justify-between border-b border-[var(--color-line)] bg-[var(--color-linen)] px-5 py-3">
          <span className="font-mono text-[11px] font-bold uppercase tracking-normal text-black/50">
            Expenses by status
          </span>
          <span className="hidden text-xs font-semibold text-black/40 sm:block">
            {user?.organization.name} · {today}
          </span>
        </div>

        {countsLoading ? (<div className="flex justify-center py-10">
            <Spinner className="h-8 w-8"/>
          </div>) : countsError ? (<div className="p-5">
            <ErrorState message={errorMessage(countsError.error)} onRetry={() => countResults.forEach((q) => q.refetch())}/>
          </div>) : (<div className="grid grid-cols-2 divide-x divide-y divide-[var(--color-line)] sm:grid-cols-5">
            {statuses.map((status, index) => (<div key={status} className="flex flex-col justify-between bg-white px-3 py-3.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${STATUS_ACCENT[status] ?? "bg-black/20"}`}/>
                  <span className="truncate text-[10px] font-bold uppercase tracking-normal text-black/55" title={STATUS_LABELS[status]}>
                    {STATUS_LABELS[status]}
                  </span>
                </div>
                <p className="font-display mt-2 text-[26px] font-extrabold leading-none tracking-normal text-[var(--color-ink)]">
                  {countResults[index].data?.count ?? 0}
                </p>
              </div>))}
          </div>)}
      </section>

      <section className="mt-7">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="font-display text-[15px] font-bold tracking-normal text-[var(--color-ink)]">
            {ACTION_LIST_LABEL[user?.role ?? ""] ?? "Needs your action"}
          </h2>
          <Link to="/expenses" className="text-xs font-semibold text-[var(--color-rust)] hover:underline">
            View all expenses →
          </Link>
        </div>

        {needsActionQuery.isLoading ? (<div className="flex justify-center py-10">
            <Spinner className="h-8 w-8"/>
          </div>) : needsActionQuery.isError ? (<ErrorState message={errorMessage(needsActionQuery.error)} onRetry={() => needsActionQuery.refetch()}/>) : needsActionQuery.data && needsActionQuery.data.length === 0 ? (<Card>
            <p className="text-sm leading-6 text-black/60">Nothing needs your attention right now.</p>
          </Card>) : (<Card className="!p-0 overflow-hidden">
            <ul className="divide-y divide-[var(--color-line)]">
              {needsActionQuery.data?.map((expense) => (<li key={expense.id}>
                  <Link to={`/expenses/${expense.id}`} className="flex items-center justify-between gap-4 px-5 py-4 transition hover:bg-[var(--color-linen)]/60">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs font-bold tracking-normal text-[var(--color-ink)]">
                        {expense.expense_number}
                      </p>
                      <p className="truncate text-sm font-semibold text-[var(--color-ink)]">{expense.category_name}</p>
                      <p className="truncate text-xs text-black/55">
                        {expense.department}
                        {expense.assigned_approver_name ? ` · → ${expense.assigned_approver_name}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="hidden font-mono text-xs font-semibold tabular-nums text-[var(--color-ink)] sm:inline">
                        {formatMoney(expense.currency, expense.total)}
                      </span>
                      <StatusBadge status={expense.status}/>
                    </div>
                  </Link>
                </li>))}
            </ul>
          </Card>)}
      </section>

      {isOps && (
        <section className="mt-7">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="font-display text-[15px] font-bold tracking-normal text-[var(--color-ink)]">
              Expenses to treat ({toTreatQuery.data?.count ?? 0})
            </h2>
            <div className="flex items-center gap-4">
              <button type="button" onClick={() => setScheduleOpen(true)} className="text-xs font-semibold text-[var(--color-ink)] hover:underline">
                Print daily treated →
              </button>
              <Link to="/expenses" className="text-xs font-semibold text-[var(--color-rust)] hover:underline">
                View all expenses →
              </Link>
            </div>
          </div>

          {toTreatQuery.isLoading ? (<div className="flex justify-center py-10">
              <Spinner className="h-8 w-8"/>
            </div>) : toTreatQuery.isError ? (<ErrorState message={errorMessage(toTreatQuery.error)} onRetry={() => toTreatQuery.refetch()}/>) : toTreatQuery.data && toTreatQuery.data.results.length === 0 ? (<Card>
              <p className="text-sm leading-6 text-black/60">No approved expenses are waiting to be treated right now.</p>
            </Card>) : (<Card className="!p-0 overflow-hidden">
              <ul className="divide-y divide-[var(--color-line)]">
                {toTreatQuery.data?.results.map((expense) => (<li key={expense.id}>
                    <Link to={`/expenses/${expense.id}`} className="flex items-center justify-between gap-4 px-5 py-4 transition hover:bg-[var(--color-linen)]/60">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs font-bold tracking-normal text-[var(--color-ink)]">
                          {expense.expense_number}
                        </p>
                        <p className="truncate text-sm font-semibold text-[var(--color-ink)]">{expense.category_name}</p>
                        <p className="truncate text-xs text-black/55">
                          {expense.department} · {expense.requested_by}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="hidden font-mono text-xs font-semibold tabular-nums text-[var(--color-ink)] sm:inline">
                          {formatMoney(expense.currency, expense.net_total ?? expense.total)}
                        </span>
                        <StatusBadge status={expense.status}/>
                      </div>
                    </Link>
                  </li>))}
              </ul>
            </Card>)}
        </section>
      )}
      <ExpenseHistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} />
      <MonthlyScheduleModal open={scheduleOpen} onClose={() => setScheduleOpen(false)} />
    </div>);
}
