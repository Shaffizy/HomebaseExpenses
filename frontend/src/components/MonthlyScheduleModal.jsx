import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download, LoaderCircle, Printer } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import toast from "../lib/notifications";
import { errorMessage, getMonthlySchedule } from "../lib/api";
import { ErrorState, Modal, Spinner, formatMoney } from "./ui";

function currentLagosDate() {
    return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Lagos",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).format(new Date());
}

const money = (value) =>
    "NGN " + Number(value || 0).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const reviewedByName = (row) => row.reviewed_by_name || row.fincon_reviewed_by_name || "—";

const schedulePrintStyles = `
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
    th, td { border: 0.5pt solid #64748b; padding: 1.4mm 1.5mm; overflow-wrap: anywhere; vertical-align: top; }
    th { background: #f3f4f6; color: #52525b; font-size: 7pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; text-align: left; }
    th.number, td.number { text-align: right; }
    td.fill { color: #0b2545; font-family: Georgia, "Times New Roman", serif; font-weight: 700; font-size: 8pt; }
    td.number { color: #0b2545; font-family: Consolas, "Courier New", monospace; font-weight: 700; font-size: 7.5pt; white-space: nowrap; }
    tfoot td { background: #f8fafc; font-weight: 700; border-top: 1.2pt solid #0b2545; }
    tfoot td.label { color: #52525b; text-transform: uppercase; font-size: 7.5pt; text-align: right; }
    tr { break-inside: avoid; }
    thead { display: table-header-group; }
    tfoot { display: table-row-group; }
    .signoff-section { margin-top: 5mm; border: 0.75pt solid #64748b; padding: 3mm 4mm; break-inside: avoid; }
    .signoff-title { font-size: 7.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #52525b; margin: 0 0 3mm; }
    .signoff-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12mm; }
    .signoff-col strong { display: block; font-size: 7.5pt; color: #111827; margin-bottom: 5mm; text-transform: uppercase; }
    .signoff-line { border-bottom: 0.6pt solid #334155; height: 6mm; margin-bottom: 1.5mm; font-size: 7pt; color: #64748b; display: flex; align-items: flex-end; padding-bottom: 0.5mm; }
    .footer-note { margin-top: 3mm; font-size: 7pt; color: #52525b; text-align: center; }
    nav { display: flex; gap: 10px; justify-content: center; padding: 14px; border-bottom: 1px solid #ddd; }
    nav button { padding: 8px 16px; cursor: pointer; background: white; border: 1px solid #888; border-radius: 6px; font-weight: 600; }
    @media print { nav { display: none; } main { margin: 0; width: 100%; } }
`;

function PrintableSchedule({ schedule, logoUrl }) {
    const generatedAt = new Date().toLocaleString("en-NG", {
        timeZone: "Africa/Lagos",
        dateStyle: "medium",
        timeStyle: "short",
    });
    const periodTag = schedule.period === "day" ? "DAILY" : "MONTHLY";
    const periodLabel = schedule.period_label || schedule.month_label;
    const periodValue = schedule.period === "day" ? schedule.date : schedule.month;
    return (
        <main>
            <header>
                <span className="bank-mark"><img src={logoUrl} alt="Homebase Mortgage Bank" /></span>
                <div>
                    <h1>HOMEBASE MORTGAGE BANK LTD</h1>
                    <h2>{periodTag} TREATED EXPENSE HISTORY &mdash; {periodLabel}</h2>
                </div>
            </header>
            <section className="meta">
                <div><strong>Organisation:</strong> <span>{schedule.organization_name}</span></div>
                <div><strong>Period:</strong> <span>{periodLabel} ({periodValue})</span></div>
                <div><strong>Treated Count:</strong> <span>{schedule.count}</span></div>
                <div><strong>Generated:</strong> <span>{generatedAt} (Lagos time)</span></div>
            </section>
            <table>
                <colgroup>
                    <col style={{ width: "3.5%" }} />
                    <col style={{ width: "7%" }} />
                    <col style={{ width: "9.5%" }} />
                    <col style={{ width: "8%" }} />
                    <col style={{ width: "5.5%" }} />
                    <col style={{ width: "9.5%" }} />
                    <col style={{ width: "8%" }} />
                    <col style={{ width: "8%" }} />
                    <col style={{ width: "16%" }} />
                    <col style={{ width: "8.5%" }} />
                    <col style={{ width: "7.5%" }} />
                    <col style={{ width: "9%" }} />
                </colgroup>
                <thead>
                    <tr>
                        <th>S/N</th>
                        <th>Date</th>
                        <th>Expense No.</th>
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
                    {schedule.expenses.map((row, idx) => (
                        <tr key={row.id}>
                            <td className="fill">{idx + 1}</td>
                            <td className="fill">{row.date}</td>
                            <td className="fill">{row.expense_number}</td>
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
                        <td colSpan={9} className="label">TOTAL ({schedule.count} TREATED EXPENSES)</td>
                        <td className="number">{money(schedule.gross_total)}</td>
                        <td className="number">-{money(schedule.wht_total)}</td>
                        <td className="number">{money(schedule.net_total)}</td>
                    </tr>
                </tfoot>
            </table>
            {schedule.expenses.length > 0 && (
                <section className="signoff-section">
                    <p className="signoff-title">Operations Physical Sign-Off (Treated Expenses Only — Wet-Ink Signatures)</p>
                    <div className="signoff-grid">
                        <div className="signoff-col">
                            <strong>Operations Review</strong>
                            <div className="signoff-line">Name:</div>
                            <div className="signoff-line">Signature:</div>
                            <div className="signoff-line">Date:</div>
                        </div>
                        <div className="signoff-col">
                            <strong>Operations Approve</strong>
                            <div className="signoff-line">Name:</div>
                            <div className="signoff-line">Signature:</div>
                            <div className="signoff-line">Date:</div>
                        </div>
                    </div>
                </section>
            )}
            <p className="footer-note">
                Consolidated {schedule.period === "day" ? "daily" : "monthly"} history of treated expenses for physical Operations sign-off. Individual electronic approval records remain stored in the portal.
            </p>
        </main>
    );
}

async function createSchedulePdf(schedule, logoData) {
    const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
    const doc = new jsPDF({ format: "a4", orientation: "landscape", unit: "mm" });
    const periodTag = schedule.period === "day" ? "Daily" : "Monthly";
    const periodLabel = schedule.period_label || schedule.month_label;
    const periodValue = schedule.period === "day" ? schedule.date : schedule.month;
    doc.setProperties({
        title: `${periodTag} Treated Expense History ${periodValue}`,
        subject: `Homebase Mortgage Bank ${periodTag} Treated Expense History`,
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
    doc.text(`${periodTag.toUpperCase()} TREATED EXPENSE HISTORY — ${periodLabel.toUpperCase()}`, 148.5, top + 6.8, { align: "center" });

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
            { content: schedule.organization_name, styles: { textColor: [11, 37, 69], font: "times", fontStyle: "bold", fontSize: 8.5 } },
            { content: "PERIOD:", styles: { textColor: [82, 82, 91], font: "helvetica", fontStyle: "bold", fontSize: 7 } },
            { content: `${periodLabel} (${periodValue})`, styles: { textColor: [11, 37, 69], font: "times", fontStyle: "bold", fontSize: 8.5 } },
            { content: "TREATED:", styles: { textColor: [82, 82, 91], font: "helvetica", fontStyle: "bold", fontSize: 7 } },
            { content: String(schedule.count), styles: { textColor: [11, 37, 69], font: "times", fontStyle: "bold", fontSize: 8.5 } },
            { content: "GENERATED:", styles: { textColor: [82, 82, 91], font: "helvetica", fontStyle: "bold", fontSize: 7 } },
            { content: generatedAt, styles: { textColor: [11, 37, 69], font: "times", fontStyle: "bold", fontSize: 8 } },
        ]],
        styles: { cellPadding: 1 },
    });

    const rows = schedule.expenses.map((row, idx) => [
        String(idx + 1),
        row.date,
        row.expense_number,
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
        { content: `TOTAL (${schedule.count} TREATED EXPENSES)`, colSpan: 9, styles: { halign: "right", font: "helvetica", fontStyle: "bold", textColor: [82, 82, 91], fillColor: [248, 250, 252] } },
        { content: money(schedule.gross_total), styles: { halign: "right", font: "courier", fontStyle: "bold", textColor: [11, 37, 69], fillColor: [248, 250, 252] } },
        { content: "-" + money(schedule.wht_total), styles: { halign: "right", font: "courier", fontStyle: "bold", textColor: [185, 28, 28], fillColor: [248, 250, 252] } },
        { content: money(schedule.net_total), styles: { halign: "right", font: "courier", fontStyle: "bold", textColor: [11, 37, 69], fillColor: [248, 250, 252] } },
    ]);

    autoTable(doc, {
        startY: doc.lastAutoTable.finalY + 2,
        margin: { left: 10, right: 10, top: 10, bottom: 12 },
        head: [["S/N", "DATE", "EXPENSE NO.", "DEPT", "BRANCH", "REQUESTED BY", "REVIEWED BY", "APPROVED BY", "PURPOSE / PARTICULARS", "GROSS (NGN)", "WHT (NGN)", "NET PAYABLE (NGN)"]],
        body: rows,
        theme: "grid",
        rowPageBreak: "avoid",
        styles: {
            font: "times",
            fontStyle: "bold",
            fontSize: 7.5,
            cellPadding: 1.4,
            lineColor: [100, 116, 139],
            lineWidth: 0.15,
            textColor: [11, 37, 69],
            overflow: "linebreak",
        },
        headStyles: {
            font: "helvetica",
            fontStyle: "bold",
            fontSize: 6.8,
            fillColor: [243, 244, 246],
            textColor: [82, 82, 91],
        },
        columnStyles: {
            0: { cellWidth: 8 },
            1: { cellWidth: 18 },
            2: { cellWidth: 24 },
            3: { cellWidth: 21 },
            4: { cellWidth: 15 },
            5: { cellWidth: 25 },
            6: { cellWidth: 24 },
            7: { cellWidth: 24 },
            8: { cellWidth: 50 },
            9: { cellWidth: 23, halign: "right", font: "courier" },
            10: { cellWidth: 21, halign: "right", font: "courier" },
            11: { cellWidth: 24, halign: "right", font: "courier" },
        },
    });

    if (schedule.expenses.length > 0) {
        autoTable(doc, {
            startY: doc.lastAutoTable.finalY + 6,
            margin: { left: 10, right: 10, top: 10, bottom: 12 },
            head: [[{ content: "OPERATIONS PHYSICAL SIGN-OFF (TREATED EXPENSES ONLY — WET-INK SIGNATURES)", colSpan: 2 }]],
            body: [
                ["OPERATIONS REVIEW", "OPERATIONS APPROVE"],
                ["Name: _____________________________________________", "Name: _____________________________________________"],
                ["Signature: __________________________________________", "Signature: __________________________________________"],
                ["Date: ______________________________________________", "Date: ______________________________________________"],
            ],
            theme: "grid",
            rowPageBreak: "avoid",
            headStyles: {
                font: "helvetica",
                fontStyle: "bold",
                fontSize: 7.5,
                fillColor: [243, 244, 246],
                textColor: [82, 82, 91],
            },
            styles: {
                font: "helvetica",
                fontSize: 7.5,
                cellPadding: { top: 2.2, bottom: 2.2, left: 2.5, right: 2.5 },
                lineColor: [100, 116, 139],
                lineWidth: 0.15,
                textColor: [51, 65, 85],
            },
            didParseCell: (data) => {
                if (data.section === "body" && data.row.index === 0) {
                    data.cell.styles.fontStyle = "bold";
                    data.cell.styles.textColor = [17, 24, 39];
                }
            },
        });
    }

    const pages = doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
        doc.setPage(page);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(82, 82, 91);
        doc.text(`${periodTag} Treated Expense History (${periodValue}) | Page ${page} of ${pages}`, 148.5, doc.internal.pageSize.getHeight() - 5, { align: "center" });
    }
    return doc;
}

export function MonthlyScheduleModal({ open, onClose }) {
    const [date, setDate] = useState(currentLagosDate);
    const [downloading, setDownloading] = useState(false);

    const scheduleQuery = useQuery({
        queryKey: ["monthly-schedule", "day", date],
        queryFn: () => getMonthlySchedule({ date }),
        enabled: open,
        placeholderData: keepPreviousData,
    });

    const schedule = scheduleQuery.data;

    const handlePrint = () => {
        if (!schedule) return;
        const preview = window.open("", "_blank");
        if (!preview) {
            toast.error("Allow popups to open the daily treated history.");
            return;
        }
        preview.opener = null;
        const markup = renderToStaticMarkup(
            <PrintableSchedule schedule={schedule} logoUrl={new URL("/homebase-logo.png", window.location.origin).href} />
        );
        preview.document.write(
            '<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Daily Treated History</title><style>' +
            schedulePrintStyles +
            '</style></head><body><nav><button id="print" type="button">Print / Save as PDF</button><button id="close" type="button">Close</button></nav>' +
            markup +
            "</body></html>"
        );
        preview.document.close();
        preview.document.title = `Daily Treated History ${schedule.date}`;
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
        if (!schedule) return;
        setDownloading(true);
        try {
            let logo;
            try {
                const res = await fetch("/homebase-logo.png");
                if (res.ok) logo = new Uint8Array(await res.arrayBuffer());
            } catch { /* Proceed without logo if fetch fails. */ }
            const doc = await createSchedulePdf(schedule, logo);
            doc.save(`Homebase-Daily-Treated-${schedule.date}.pdf`);
            toast.success("Daily treated history downloaded");
        } catch (err) {
            toast.error(errorMessage(err) || "Unable to generate daily treated history PDF.");
        } finally {
            setDownloading(false);
        }
    };

    if (!open) return null;

    const periodLabel = schedule?.period_label || schedule?.date || date;

    return (
        <Modal open={open} title="Daily Treated History" maxWidth="max-w-5xl" onClose={onClose}>
            <div className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--color-line)] pb-4">
                    <div>
                        <label htmlFor="schedule-date" className="mb-1.5 block text-xs font-bold uppercase tracking-normal text-black/55">
                            Select Day
                        </label>
                        <input
                            id="schedule-date"
                            type="date"
                            value={date}
                            onChange={(e) => setDate(e.target.value || currentLagosDate())}
                            className="rounded-lg border border-[var(--color-line)] bg-white px-3 py-2 text-sm font-semibold text-[var(--color-ink)]"
                        />
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            disabled={!schedule || schedule.count === 0}
                            onClick={handlePrint}
                            className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-line)] bg-white px-4 py-2 text-sm font-semibold text-[var(--color-ink)] hover:bg-[var(--color-linen)] disabled:opacity-40"
                        >
                            <Printer size={16} />Print history
                        </button>
                        <button
                            type="button"
                            disabled={!schedule || schedule.count === 0 || downloading}
                            onClick={handleDownloadPdf}
                            className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-ink)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--color-ink-soft)] disabled:opacity-40"
                        >
                            {downloading ? <LoaderCircle size={16} className="animate-spin" /> : <Download size={16} />}
                            {downloading ? "Generating..." : "Download PDF"}
                        </button>
                    </div>
                </div>

                <div className={`min-h-[240px] transition-opacity ${scheduleQuery.isPlaceholderData ? "opacity-60" : ""}`}>
                {scheduleQuery.isLoading ? (
                    <div className="flex justify-center py-12"><Spinner /></div>
                ) : scheduleQuery.isError ? (
                    <ErrorState message={errorMessage(scheduleQuery.error)} onRetry={() => scheduleQuery.refetch()} />
                ) : schedule && schedule.count === 0 ? (
                    <p className="rounded-lg border border-dashed border-[var(--color-line)] bg-[var(--color-paper)] px-6 py-10 text-center text-sm text-black/55">
                        No treated expenses found for {periodLabel}.
                    </p>
                ) : schedule && (
                    <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-3 rounded-lg border border-[var(--color-line)] bg-[var(--color-linen)]/70 p-3.5 text-sm sm:grid-cols-4">
                            <div>
                                <p className="text-[11px] font-bold uppercase text-black/50">Treated Expenses</p>
                                <p className="mt-0.5 font-mono text-base font-extrabold text-[var(--color-ink)]">{schedule.count}</p>
                            </div>
                            <div>
                                <p className="text-[11px] font-bold uppercase text-black/50">Gross Total</p>
                                <p className="mt-0.5 font-mono text-base font-extrabold text-[var(--color-ink)]">{formatMoney(schedule.currency, schedule.gross_total)}</p>
                            </div>
                            <div>
                                <p className="text-[11px] font-bold uppercase text-black/50">Total WHT</p>
                                <p className="mt-0.5 font-mono text-base font-extrabold text-[var(--color-wine)]">-{formatMoney(schedule.currency, schedule.wht_total)}</p>
                            </div>
                            <div>
                                <p className="text-[11px] font-bold uppercase text-black/50">Net Payable</p>
                                <p className="mt-0.5 font-mono text-base font-extrabold text-[var(--color-moss)]">{formatMoney(schedule.currency, schedule.net_total)}</p>
                            </div>
                        </div>

                        <div className="max-h-[45vh] overflow-auto rounded-lg border border-[var(--color-line)]">
                            <table className="min-w-[980px] w-full divide-y divide-[var(--color-line)] text-xs">
                                <thead className="sticky top-0 bg-[var(--color-linen)]">
                                    <tr className="text-left font-mono text-[10px] font-bold uppercase text-black/55">
                                        <th className="px-3 py-2.5">S/N</th>
                                        <th className="px-3 py-2.5">Date</th>
                                        <th className="px-3 py-2.5">Expense No.</th>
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
                                    {schedule.expenses.map((row, idx) => (
                                        <tr key={row.id}>
                                            <td className="px-3 py-2 font-mono">{idx + 1}</td>
                                            <td className="px-3 py-2 font-mono whitespace-nowrap">{row.date}</td>
                                            <td className="px-3 py-2 font-mono font-bold whitespace-nowrap">{row.expense_number}</td>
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
                            Only expenses marked as Treated by Operations on the selected day appear here. Printing or downloading the PDF includes physical wet-ink sign-off lines (Operations Review and Operations Approve) underneath.
                        </p>
                    </div>
                )}
                </div>
            </div>
        </Modal>
    );
}
