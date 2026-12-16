import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download, LoaderCircle, Printer } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import toast from "../lib/notifications";
import { useAuth } from "../auth/AuthContext";
import { errorMessage, getExpenseHistoryReport } from "../lib/api";
import { DEPARTMENTS, STATUS_LABELS, statusesForRole } from "../lib/types";
import { StyledSelect } from "./StyledSelect";
import { ErrorState, Modal, Spinner, StatusBadge, formatMoney } from "./ui";

function currentLagosDate() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Lagos",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(new Date());
}

function currentLagosMonth() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Lagos",
        year: "numeric",
        month: "2-digit",
    }).format(new Date());
}

const money = (value) =>
    "NGN " + Number(value || 0).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const reviewedByName = (row) => row.reviewed_by_name || row.fincon_reviewed_by_name || "—";

const historyPrintStyles = `
    @page { size: A4 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #1b1b1b; background: white; font-family: Arial, sans-serif; font-size: 8pt; }
    main { width: 277mm; margin: 16px auto; }
    header { display: flex; align-items: center; justify-content: center; gap: 3mm; margin-bottom: 4mm; border-bottom: 1.5pt solid #0b2545; padding-bottom: 3mm; }
    .bank-mark { position: relative; flex-shrink: 0; width: 12mm; height: 12mm; overflow: hidden; }
    .bank-mark img { position: absolute; width: 38mm; height: 19mm; max-width: none; left: -0.3mm; top: -3.8mm; }
    h1 { font-size: 11pt; margin: 0 0 1mm; color: #111827; letter-spacing: 0.03em; }
    h2 { font-size: 9pt; margin: 0; color: #52525b; text-transform: uppercase; letter-spacing: 0.04em; }
    .meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4mm; margin-bottom: 3mm; font-size: 8pt; }
    .meta strong { color: #52525b; text-transform: uppercase; font-size: 7pt; letter-spacing: 0.04em; }
    .meta span { color: #0b2545; font-family: Georgia, "Times New Roman", serif; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; margin-bottom: 4mm; }
    th, td { border: 0.5pt solid #64748b; padding: 1.3mm 1.4mm; overflow-wrap: anywhere; vertical-align: top; }
    th { background: #f3f4f6; color: #52525b; font-size: 6.8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; text-align: left; }
    th.number, td.number { text-align: right; }
    td.fill { color: #0b2545; font-family: Georgia, "Times New Roman", serif; font-weight: 700; font-size: 7.8pt; }
    td.number { color: #0b2545; font-family: Consolas, "Courier New", monospace; font-weight: 700; font-size: 7.3pt; white-space: nowrap; }
    tfoot td { background: #f8fafc; font-weight: 700; border-top: 1.2pt solid #0b2545; }
    tfoot td.label { color: #52525b; text-transform: uppercase; font-size: 7.5pt; text-align: right; }
    tr { break-inside: avoid; }
    thead { display: table-header-group; }
    tfoot { display: table-row-group; }
    .footer-note { margin-top: 3mm; font-size: 7pt; color: #52525b; text-align: center; }
    nav { display: flex; gap: 10px; justify-content: center; padding: 14px; border-bottom: 1px solid #ddd; }
    nav button { padding: 8px 16px; cursor: pointer; background: white; border: 1px solid #888; border-radius: 6px; font-weight: 600; }
    @media print { nav { display: none; } main { margin: 0; width: 100%; } }
`;

function filterSummary(report) {
    const parts = [report.period_label || "All Dates"];
    if (report.status) parts.push(STATUS_LABELS[report.status] || report.status);
    if (report.department) parts.push(report.department);
    return parts.join(" · ");
}

function PrintableExpenseHistory({ report, logoUrl }) {
    const generatedAt = new Date().toLocaleString("en-NG", {
        timeZone: "Africa/Lagos",
        dateStyle: "medium",
        timeStyle: "short",
    });
    return (
        <main>
            <header>
                <span className="bank-mark"><img src={logoUrl} alt="Homebase Mortgage Bank" /></span>
                <div>
                    <h1>HOMEBASE MORTGAGE BANK LTD</h1>
                    <h2>EXPENSE HISTORY &mdash; {filterSummary(report)}</h2>
                </div>
            </header>
            <section className="meta">
                <div><strong>Organisation:</strong> <span>{report.organization_name}</span></div>
                <div><strong>Filter:</strong> <span>{filterSummary(report)}</span></div>
                <div><strong>Count:</strong> <span>{report.count}</span></div>
                <div><strong>Generated:</strong> <span>{generatedAt} (Lagos time)</span></div>
            </section>
            <table>
                <colgroup>
                    <col style={{ width: "3%" }} />
                    <col style={{ width: "6.5%" }} />
                    <col style={{ width: "8.5%" }} />
                    <col style={{ width: "7.5%" }} />
                    <col style={{ width: "7%" }} />
                    <col style={{ width: "5%" }} />
                    <col style={{ width: "9%" }} />
                    <col style={{ width: "7.5%" }} />
                    <col style={{ width: "7.5%" }} />
                    <col style={{ width: "14.5%" }} />
                    <col style={{ width: "8%" }} />
                    <col style={{ width: "7.5%" }} />
                    <col style={{ width: "8.5%" }} />
                </colgroup>
                <thead>
                    <tr>
                        <th>S/N</th>
                        <th>Date</th>
                        <th>Expense No.</th>
                        <th>Status</th>
                        <th>Department</th>
                        <th>Branch</th>
                        <th>Requested By</th>
                        <th>Reviewed By</th>
                        <th>Approved By</th>
                        <th>Purpose / Particulars</th>
                        <th className="number">Gross (₦)</th>
                        <th className="number">WHT (₦)</th>
                        <th className="number">Net Payable (₦)</th>
                    </tr>
                </thead>
                <tbody>
                    {report.expenses.map((row, idx) => (
                        <tr key={row.id}>
                            <td className="fill">{idx + 1}</td>
                            <td className="fill">{row.date}</td>
                            <td className="fill">{row.expense_number}</td>
                            <td className="fill">{row.status_label || STATUS_LABELS[row.status] || row.status}</td>
                            <td className="fill">{row.department}</td>
                            <td className="fill">{row.branch}</td>
                            <td className="fill">{row.requested_by}</td>
                            <td className="fill">{reviewedByName(row)}</td>
                            <td className="fill">{row.approved_by_name || "—"}</td>
                            <td className="fill">
                                {row.category_name}
                                {row.particulars && row.particulars !== row.category_name ? ` — ${row.particulars}` : ""}
                            </td>
                            <td className="number">{Number(row.total).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                            <td className="number">{Number(row.wht_amount).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                            <td className="number">{Number(row.net_total).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        </tr>
                    ))}
                </tbody>
                <tfoot>
                    <tr>
                        <td colSpan={10} className="label">TOTAL ({report.count} EXPENSES)</td>
                        <td className="number">{money(report.gross_total)}</td>
                        <td className="number">-{money(report.wht_total)}</td>
                        <td className="number">{money(report.net_total)}</td>
                    </tr>
                </tfoot>
            </table>
            <p className="footer-note">
                General expense history report. Physical Operations sign-off applies exclusively to Daily Treated History.
            </p>
        </main>
    );
}

async function createHistoryPdf(report, logoData) {
    const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
    const doc = new jsPDF({ format: "a4", orientation: "landscape", unit: "mm" });
    doc.setProperties({
        title: `Expense History (${report.period_label || "All Dates"})`,
        subject: "Homebase Mortgage Bank Expense History",
    });
    const top = 10;
    if (logoData) {
        try {
            doc.saveGraphicsState();
            doc.rect(86, 7.2, 10.2, 10.2, null).clip();
            doc.discardPath();
            doc.addImage(logoData, "PNG", 85.7, 3.8, 32, 16);
            doc.restoreGraphicsState();
        } catch {
            doc.restoreGraphicsState();
        }
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(17, 24, 39);
    doc.text("HOMEBASE MORTGAGE BANK LTD", 148.5, top + 2, { align: "center" });
    doc.setFontSize(9);
    doc.setTextColor(82, 82, 91);
    doc.text(`EXPENSE HISTORY — ${filterSummary(report).toUpperCase()}`, 148.5, top + 6.8, { align: "center" });

    const generatedAt = new Date().toLocaleString("en-NG", {
        timeZone: "Africa/Lagos",
        dateStyle: "medium",
        timeStyle: "short",
    });

    autoTable(doc, {
        startY: top + 11,
        margin: { left: 10, right: 10, top: 10, bottom: 12 },
        theme: "plain",
        body: [[
            { content: "ORGANISATION:", styles: { textColor: [82, 82, 91], font: "helvetica", fontStyle: "bold", fontSize: 7 } },
            { content: report.organization_name, styles: { textColor: [11, 37, 69], font: "times", fontStyle: "bold", fontSize: 8.5 } },
            { content: "FILTER:", styles: { textColor: [82, 82, 91], font: "helvetica", fontStyle: "bold", fontSize: 7 } },
            { content: filterSummary(report), styles: { textColor: [11, 37, 69], font: "times", fontStyle: "bold", fontSize: 8.5 } },
            { content: "COUNT:", styles: { textColor: [82, 82, 91], font: "helvetica", fontStyle: "bold", fontSize: 7 } },
            { content: String(report.count), styles: { textColor: [11, 37, 69], font: "times", fontStyle: "bold", fontSize: 8.5 } },
            { content: "GENERATED:", styles: { textColor: [82, 82, 91], font: "helvetica", fontStyle: "bold", fontSize: 7 } },
            { content: generatedAt, styles: { textColor: [11, 37, 69], font: "times", fontStyle: "bold", fontSize: 8 } },
        ]],
        styles: { cellPadding: 1 },
    });

    const rows = report.expenses.map((row, idx) => [
        String(idx + 1),
        row.date,
        row.expense_number,
        row.status_label || STATUS_LABELS[row.status] || row.status,
        row.department,
        row.branch,
        row.requested_by,
        reviewedByName(row),
        row.approved_by_name || "—",
        row.category_name + (row.particulars && row.particulars !== row.category_name ? ` — ${row.particulars}` : ""),
        Number(row.total).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        Number(row.wht_amount).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        Number(row.net_total).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    ]);

    rows.push([
        { content: `TOTAL (${report.count} EXPENSES)`, colSpan: 10, styles: { halign: "right", font: "helvetica", fontStyle: "bold", textColor: [82, 82, 91], fillColor: [248, 250, 252] } },
        { content: money(report.gross_total), styles: { halign: "right", font: "courier", fontStyle: "bold", textColor: [11, 37, 69], fillColor: [248, 250, 252] } },
        { content: "-" + money(report.wht_total), styles: { halign: "right", font: "courier", fontStyle: "bold", textColor: [185, 28, 28], fillColor: [248, 250, 252] } },
        { content: money(report.net_total), styles: { halign: "right", font: "courier", fontStyle: "bold", textColor: [11, 37, 69], fillColor: [248, 250, 252] } },
    ]);

    autoTable(doc, {
        startY: doc.lastAutoTable.finalY + 2,
        margin: { left: 10, right: 10, top: 10, bottom: 12 },
        head: [["S/N", "DATE", "EXPENSE NO.", "STATUS", "DEPT", "BRANCH", "REQUESTED BY", "REVIEWED BY", "APPROVED BY", "PURPOSE / PARTICULARS", "GROSS (NGN)", "WHT (NGN)", "NET PAYABLE (NGN)"]],
        body: rows,
        theme: "grid",
        rowPageBreak: "avoid",
        styles: {
            font: "times",
            fontStyle: "bold",
            fontSize: 7.2,
            cellPadding: 1.3,
            lineColor: [100, 116, 139],
            lineWidth: 0.15,
            textColor: [11, 37, 69],
            overflow: "linebreak",
        },
        headStyles: {
            font: "helvetica",
            fontStyle: "bold",
            fontSize: 6.5,
            fillColor: [243, 244, 246],
            textColor: [82, 82, 91],
        },
        columnStyles: {
            0: { cellWidth: 7 },
            1: { cellWidth: 17 },
            2: { cellWidth: 22 },
            3: { cellWidth: 21 },
            4: { cellWidth: 19 },
            5: { cellWidth: 14 },
            6: { cellWidth: 23 },
            7: { cellWidth: 22 },
            8: { cellWidth: 22 },
            9: { cellWidth: 44 },
            10: { cellWidth: 22, halign: "right", font: "courier" },
            11: { cellWidth: 21, halign: "right", font: "courier" },
            12: { cellWidth: 23, halign: "right", font: "courier" },
        },
    });

    const pages = doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
        doc.setPage(page);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(82, 82, 91);
        doc.text(`Expense History (${report.period_label || "All Dates"}) | Page ${page} of ${pages}`, 148.5, doc.internal.pageSize.getHeight() - 5, { align: "center" });
    }
    return doc;
}

export function ExpenseHistoryModal({ open, onClose }) {
    const { user } = useAuth();
    const [periodMode, setPeriodMode] = useState("all");
    const [date, setDate] = useState(currentLagosDate);
    const [month, setMonth] = useState(currentLagosMonth);
    const [status, setStatus] = useState("");
    const [department, setDepartment] = useState("");
    const [search, setSearch] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [downloading, setDownloading] = useState(false);

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearch(search.trim()), 250);
        return () => clearTimeout(timer);
    }, [search]);

    const queryParams = {
        date: periodMode === "day" ? date : "",
        month: periodMode === "month" ? month : "",
        status,
        department,
        search: debouncedSearch,
    };

    const historyQuery = useQuery({
        queryKey: ["expense-history-report", queryParams],
        queryFn: () => getExpenseHistoryReport(queryParams),
        enabled: open,
        placeholderData: keepPreviousData,
    });

    const report = historyQuery.data;

    const handlePrint = () => {
        if (!report) return;
        const preview = window.open("", "_blank");
        if (!preview) {
            toast.error("Allow popups to open the expense history.");
            return;
        }
        preview.opener = null;
        const markup = renderToStaticMarkup(
            <PrintableExpenseHistory report={report} logoUrl={new URL("/homebase-logo.png", window.location.origin).href} />
        );
        preview.document.write(
            '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Expense History</title><style>' +
            historyPrintStyles +
            '</style></head><body><nav><button id="print" type="button">Print / Save as PDF</button><button id="close" type="button">Close</button></nav>' +
            markup +
            "</body></html>"
        );
        preview.document.close();
        preview.document.title = `Expense History (${report.period_label})`;
        preview.document.getElementById("print").addEventListener("click", async () => {
            await Promise.all(Array.from(preview.document.images, async (img) => {
                try { await img.decode(); } catch { /* Keep printable without logo. */ }
            }));
            preview.focus();
            preview.print();
        });
        preview.document.getElementById("close").addEventListener("click", () => preview.close());
    };

    const handleDownloadPdf = async () => {
        if (!report) return;
        setDownloading(true);
        try {
            let logo;
            try {
                const res = await fetch("/homebase-logo.png");
                if (res.ok) logo = new Uint8Array(await res.arrayBuffer());
            } catch { /* Proceed without logo if fetch fails. */ }
            const doc = await createHistoryPdf(report, logo);
            const tag = report.date || report.month || "all";
            doc.save(`Homebase-Expense-History-${tag}.pdf`);
            toast.success("Expense history downloaded");
        } catch (err) {
            toast.error(errorMessage(err) || "Unable to generate expense history PDF.");
        } finally {
            setDownloading(false);
        }
    };

    if (!open) return null;

    return (
        <Modal open={open} title="Expense History" maxWidth="max-w-6xl" onClose={onClose}>
            <div className="space-y-4">
                <div className="space-y-3 border-b border-[var(--color-line)] pb-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2.5">
                            <div className="inline-flex rounded-lg border border-[var(--color-line)] bg-[var(--color-linen)] p-0.5">
                                {[["all", "All dates"], ["day", "Daily"], ["month", "Monthly"]].map(([key, label]) => (
                                    <button
                                        key={key}
                                        type="button"
                                        onClick={() => setPeriodMode(key)}
                                        className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors ${periodMode === key ? "bg-white text-[var(--color-ink)] shadow-sm" : "text-black/55 hover:text-[var(--color-ink)]"}`}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                            {periodMode === "day" && (
                                <input
                                    aria-label="Filter day"
                                    type="date"
                                    value={date}
                                    onChange={(e) => setDate(e.target.value || currentLagosDate())}
                                    className="h-9 rounded-lg border border-[var(--color-line)] bg-white px-3 text-xs font-semibold text-[var(--color-ink)]"
                                />
                            )}
                            {periodMode === "month" && (
                                <input
                                    aria-label="Filter month"
                                    type="month"
                                    value={month}
                                    onChange={(e) => setMonth(e.target.value || currentLagosMonth())}
                                    className="h-9 rounded-lg border border-[var(--color-line)] bg-white px-3 text-xs font-semibold text-[var(--color-ink)]"
                                />
                            )}
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2">
                            <button
                                type="button"
                                disabled={!report || report.count === 0}
                                onClick={handlePrint}
                                className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-line)] bg-white px-4 py-2 text-sm font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-linen)] disabled:opacity-40"
                            >
                                <Printer size={16} />Print history
                            </button>
                            <button
                                type="button"
                                disabled={!report || report.count === 0 || downloading}
                                onClick={handleDownloadPdf}
                                className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-ink)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-ink-soft)] disabled:opacity-40"
                            >
                                {downloading ? <LoaderCircle size={16} className="animate-spin" /> : <Download size={16} />}
                                {downloading ? "Generating..." : "Download PDF"}
                            </button>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                        <StyledSelect
                            className="w-48"
                            label="Status filter"
                            value={status}
                            onChange={setStatus}
                            options={[
                                { value: "", label: "All statuses" },
                                ...statusesForRole(user?.role).map((s) => ({ value: s, label: STATUS_LABELS[s] })),
                            ]}
                        />
                        <StyledSelect
                            className="w-48"
                            label="Department filter"
                            value={department}
                            onChange={setDepartment}
                            options={[
                                { value: "", label: "All departments" },
                                ...DEPARTMENTS.map((d) => ({ value: d, label: d })),
                            ]}
                        />
                        <input
                            aria-label="Search history"
                            type="search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search number or name..."
                            className="min-h-11 w-56 rounded-lg border border-[var(--color-line)] bg-white px-3.5 text-xs font-medium text-[var(--color-ink)] placeholder:text-black/40 focus:border-[var(--color-rust)] focus:outline-none focus:ring-2 focus:ring-[var(--color-rust)]/15"
                        />
                    </div>
                </div>

                <div className={`min-h-[260px] transition-opacity ${historyQuery.isPlaceholderData ? "opacity-60" : ""}`}>
                {historyQuery.isLoading ? (
                    <div className="flex justify-center py-12"><Spinner /></div>
                ) : historyQuery.isError ? (
                    <ErrorState message={errorMessage(historyQuery.error)} onRetry={() => historyQuery.refetch()} />
                ) : report && report.count === 0 ? (
                    <p className="rounded-lg border border-dashed border-[var(--color-line)] bg-[var(--color-paper)] px-6 py-10 text-center text-sm text-black/55">
                        No expenses matched the selected filters.
                    </p>
                ) : report && (
                    <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--color-line)] bg-[var(--color-linen)]/70 p-3.5 text-sm sm:grid-cols-4">
                            <div>
                                <p className="text-[11px] font-bold uppercase text-black/50">Expenses</p>
                                <p className="mt-0.5 font-mono text-base font-extrabold text-[var(--color-ink)]">{report.count}</p>
                            </div>
                            <div>
                                <p className="text-[11px] font-bold uppercase text-black/50">Gross Total</p>
                                <p className="mt-0.5 font-mono text-base font-extrabold text-[var(--color-ink)]">{formatMoney(report.currency, report.gross_total)}</p>
                            </div>
                            <div>
                                <p className="text-[11px] font-bold uppercase text-black/50">Total WHT</p>
                                <p className="mt-0.5 font-mono text-base font-extrabold text-[var(--color-wine)]">-{formatMoney(report.currency, report.wht_total)}</p>
                            </div>
                            <div>
                                <p className="text-[11px] font-bold uppercase text-black/50">Net Payable</p>
                                <p className="mt-0.5 font-mono text-base font-extrabold text-[var(--color-moss)]">{formatMoney(report.currency, report.net_total)}</p>
                            </div>
                        </div>

                        <div className="max-h-[45vh] overflow-auto rounded-lg border border-[var(--color-line)]">
                            <table className="min-w-[1060px] w-full divide-y divide-[var(--color-line)] text-xs">
                                <thead className="sticky top-0 bg-[var(--color-linen)]">
                                    <tr className="text-left font-mono text-[10px] font-bold uppercase text-black/55">
                                        <th className="px-3 py-2.5">S/N</th>
                                        <th className="px-3 py-2.5">Date</th>
                                        <th className="px-3 py-2.5">Expense No.</th>
                                        <th className="px-3 py-2.5">Status</th>
                                        <th className="px-3 py-2.5">Dept / Branch</th>
                                        <th className="px-3 py-2.5">Requested By</th>
                                        <th className="px-3 py-2.5">Reviewed By</th>
                                        <th className="px-3 py-2.5">Approved By</th>
                                        <th className="px-3 py-2.5">Purpose / Particulars</th>
                                        <th className="px-3 py-2.5 text-right">Gross</th>
                                        <th className="px-3 py-2.5 text-right">WHT</th>
                                        <th className="px-3 py-2.5 text-right">Net Payable</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--color-line)] bg-white">
                                    {report.expenses.map((row, idx) => (
                                        <tr key={row.id}>
                                            <td className="px-3 py-2 font-mono">{idx + 1}</td>
                                            <td className="px-3 py-2 font-mono whitespace-nowrap">{row.date}</td>
                                            <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">{row.expense_number}</td>
                                            <td className="px-3 py-2 whitespace-nowrap"><StatusBadge status={row.status} /></td>
                                            <td className="px-3 py-2">{row.department} · {row.branch}</td>
                                            <td className="px-3 py-2">{row.requested_by}</td>
                                            <td className="px-3 py-2">{reviewedByName(row)}</td>
                                            <td className="px-3 py-2">{row.approved_by_name || "—"}</td>
                                            <td className="px-3 py-2">
                                                <span className="font-semibold">{row.category_name}</span>
                                                {row.particulars && row.particulars !== row.category_name ? ` — ${row.particulars}` : ""}
                                            </td>
                                            <td className="px-3 py-2 text-right font-mono whitespace-nowrap">{formatMoney(row.currency, row.total)}</td>
                                            <td className="px-3 py-2 text-right font-mono whitespace-nowrap text-[var(--color-wine)]">-{formatMoney(row.currency, row.wht_amount)}</td>
                                            <td className="px-3 py-2 text-right font-mono font-bold whitespace-nowrap">{formatMoney(row.currency, row.net_total)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        <p className="text-xs text-black/55">
                            General filterable expense history. For daily Operations physical sign-off, use Daily treated history.
                        </p>
                    </div>
                )}
                </div>
            </div>
        </Modal>
    );
}
