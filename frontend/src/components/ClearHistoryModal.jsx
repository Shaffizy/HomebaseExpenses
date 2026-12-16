import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Trash2 } from "lucide-react";
import toast from "../lib/notifications";
import { clearExpenseHistory, errorMessage } from "../lib/api";
import { Modal } from "./ui";

function currentLagosMonth() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Lagos",
        year: "numeric",
        month: "2-digit",
    }).format(new Date());
}

export function ClearHistoryModal({ open, onClose }) {
    const queryClient = useQueryClient();
    const [scope, setScope] = useState("all");
    const [month, setMonth] = useState(currentLagosMonth);
    const [password, setPassword] = useState("");

    const mutation = useMutation({
        mutationFn: () => clearExpenseHistory({
            scope,
            ...(scope === "month" ? { month } : {}),
            current_password: password,
        }),
        onSuccess: (data) => {
            const count = data?.deleted_expenses ?? 0;
            toast.success(
                data?.scope === "month"
                    ? `Cleared ${count} expense record${count === 1 ? "" : "s"} for ${data.month}.`
                    : `Cleared all ${count} expense record${count === 1 ? "" : "s"} and reset expense numbering.`
            );
            setPassword("");
            queryClient.invalidateQueries({ queryKey: ["expenses"] });
            queryClient.invalidateQueries({ queryKey: ["monthly-schedule"] });
            onClose();
        },
        onError: (err) => toast.error(errorMessage(err)),
    });

    if (!open) return null;

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!password || mutation.isPending) return;
        if (scope === "month" && !month) return;
        mutation.mutate();
    };

    return (
        <Modal
            open={open}
            title="Clear expense history"
            onClose={() => { if (!mutation.isPending) { setPassword(""); onClose(); } }}
        >
            <form onSubmit={handleSubmit} className="space-y-4">
                <div className="flex gap-3 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs leading-5 text-red-900">
                    <AlertTriangle size={18} className="mt-0.5 shrink-0 text-red-700" />
                    <div>
                        <p className="font-bold">This permanently deletes expense records, audit history, comments, and attached invoices.</p>
                        <p className="mt-1 text-red-800">User accounts, electronic signatures, and categories are preserved.</p>
                    </div>
                </div>

                <div className="space-y-2">
                    <p className="text-xs font-bold uppercase tracking-normal text-black/55">What to clear</p>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--color-line)] p-3 text-sm hover:bg-[var(--color-linen)]/50">
                        <input
                            type="radio"
                            name="clear-scope"
                            value="all"
                            checked={scope === "all"}
                            onChange={() => setScope("all")}
                            className="mt-1"
                        />
                        <span>
                            <strong className="block text-[var(--color-ink)]">All expenses &amp; history (full reset)</strong>
                            <span className="text-xs text-black/55">Deletes all expenses in the organisation and resets numbering back to 0001.</span>
                        </span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--color-line)] p-3 text-sm hover:bg-[var(--color-linen)]/50">
                        <input
                            type="radio"
                            name="clear-scope"
                            value="month"
                            checked={scope === "month"}
                            onChange={() => setScope("month")}
                            className="mt-1"
                        />
                        <span>
                            <strong className="block text-[var(--color-ink)]">Selected month only</strong>
                            <span className="text-xs text-black/55">Deletes only expenses and history from the chosen month without resetting numbering.</span>
                        </span>
                    </label>
                </div>

                {scope === "month" && (
                    <div>
                        <label htmlFor="clear-month" className="mb-1.5 block text-xs font-bold uppercase tracking-normal text-black/55">
                            Month to clear
                        </label>
                        <input
                            id="clear-month"
                            type="month"
                            required
                            value={month}
                            onChange={(e) => setMonth(e.target.value)}
                            className="w-full rounded-lg border border-[var(--color-line)] bg-white px-3 py-2 text-sm font-semibold"
                        />
                    </div>
                )}

                <div>
                    <label htmlFor="clear-history-password" className="mb-1.5 block text-xs font-bold uppercase tracking-normal text-black/55">
                        Confirm your Super Admin password <span className="text-[var(--color-wine)]">*</span>
                    </label>
                    <input
                        id="clear-history-password"
                        type="password"
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full rounded-lg border border-[var(--color-line)] bg-white px-3 py-2.5 text-sm"
                    />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                    <button
                        type="button"
                        disabled={mutation.isPending}
                        onClick={() => { setPassword(""); onClose(); }}
                        className="rounded-full border border-[var(--color-line)] bg-white px-4 py-2 text-sm font-bold text-[var(--color-ink)] hover:bg-[var(--color-linen)]"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={!password || (scope === "month" && !month) || mutation.isPending}
                        className="inline-flex items-center gap-2 rounded-full bg-[var(--color-wine)] px-5 py-2 text-sm font-bold text-white hover:bg-[#7a2530] disabled:opacity-50"
                    >
                        <Trash2 size={15} />
                        {mutation.isPending ? "Clearing..." : "Clear expense history"}
                    </button>
                </div>
            </form>
        </Modal>
    );
}
