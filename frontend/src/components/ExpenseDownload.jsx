import { useState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import toast from "../lib/notifications";
import { getExpense, errorMessage } from "../lib/api";
import { amountInWords } from "./ExpensePrint";

const money = (value) => "NGN " + Number(value).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const TICKET_PRESETS = [
    { name: "normal", marginX: 8, top: 5.5, bottomMargin: 7, headerGap: 9.5, sectionGap: 2, minBlankRows: 3, fieldPad: 0.9, fieldFont: 8, labelFont: 6.8, tableFont: 7.5, tableHeadFont: 6.8, tablePad: 1.0, minRowH: 4.8, headRowH: 4.4, sigRowH: 9.5, sigMaxH: 9, sigMaxW: 42, footerFont: 6.8 },
    { name: "compact", marginX: 7, top: 4.5, bottomMargin: 6, headerGap: 8.5, sectionGap: 1.3, minBlankRows: 0, fieldPad: 0.65, fieldFont: 7.5, labelFont: 6.5, tableFont: 7.0, tableHeadFont: 6.4, tablePad: 0.75, minRowH: 3.9, headRowH: 3.8, sigRowH: 7.5, sigMaxH: 7, sigMaxW: 36, footerFont: 6.4 },
    { name: "ultra", marginX: 6, top: 4.0, bottomMargin: 5, headerGap: 8.0, sectionGap: 0.8, minBlankRows: 0, fieldPad: 0.5, fieldFont: 7.0, labelFont: 6.0, tableFont: 6.3, tableHeadFont: 6.0, tablePad: 0.55, minRowH: 3.2, headRowH: 3.4, sigRowH: 6.2, sigMaxH: 5.8, sigMaxW: 32, footerFont: 6.0 },
];

function buildExpensePdf(jsPDF, autoTable, expense, logoData, preset) {
    const doc = new jsPDF({ format: "a5", orientation: "landscape", unit: "mm" });
    doc.setProperties({ title: "Approved Expense " + expense.expense_number, subject: "Homebase expense approval ticket" });
    const { top, marginX, bottomMargin } = preset;
    const usableWidth = 210 - marginX * 2;
    const pageMargin = { left: marginX, right: marginX, top: 6, bottom: bottomMargin };

    if (logoData) {
        try {
            doc.saveGraphicsState();
            doc.rect(52.8, top - 1.5, 9, 9, null).clip();
            doc.discardPath();
            doc.addImage(logoData, "PNG", 52.5, top - 4.4, 28.2, 14.1);
            doc.restoreGraphicsState();
        } catch { doc.restoreGraphicsState(); /* Keep text branding if the logo is unavailable. */ }
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(17, 24, 39);
    doc.text("HOMEBASE MORTGAGE BANK LTD", 118, top + 1.8, { align: "center" });
    doc.setFontSize(8);
    doc.setTextColor(82, 82, 91);
    doc.text("EXPENSE TICKET", 118, top + 5.8, { align: "center" });
    doc.setFont("helvetica", "normal");

    const labelCell = (text) => ({ content: text, styles: { font: "helvetica", fontStyle: "bold", fontSize: preset.labelFont, textColor: [82, 82, 91], fillColor: [255, 255, 255] } });
    const fillCell = (text) => ({ content: text || "—", styles: { font: "times", fontStyle: "bold", fontSize: preset.fieldFont, textColor: [11, 37, 69], fillColor: [248, 250, 252] } });

    autoTable(doc, {
        startY: top + preset.headerGap,
        margin: pageMargin,
        theme: "plain",
        styles: { cellPadding: { top: preset.fieldPad, bottom: preset.fieldPad, left: 1.3, right: 1.5 }, lineColor: [100, 116, 139], lineWidth: { bottom: 0.2 }, overflow: "linebreak" },
        body: [
            [labelCell("REQUESTED BY:"), fillCell(expense.requested_by), labelCell("DATE:"), fillCell(expense.due_date || expense.created_at?.slice(0, 10) || "")],
            [labelCell("PURPOSE:"), fillCell(expense.category_name), labelCell("DEPT:"), fillCell(expense.department)],
            [labelCell("BRANCH:"), fillCell(expense.branch), labelCell("EXPENSE NO:"), fillCell(expense.expense_number)],
        ],
        columnStyles: {
            0: { cellWidth: 26 },
            1: { cellWidth: usableWidth - 96 },
            2: { cellWidth: 22 },
            3: { cellWidth: 48 },
        },
    });
    const rows = expense.items.map((item, index) => [
        { content: String(index + 1), styles: { font: "times", fontStyle: "bold", textColor: [11, 37, 69] } },
        { content: item.description, styles: { font: "times", fontStyle: "bold", textColor: [11, 37, 69] } },
        { content: String(item.quantity), styles: { font: "courier", fontStyle: "bold", textColor: [11, 37, 69] } },
        { content: money(item.unit_price), styles: { font: "courier", fontStyle: "bold", textColor: [11, 37, 69] } },
        { content: money(item.line_total), styles: { font: "courier", fontStyle: "bold", textColor: [11, 37, 69] } },
    ]);
    while (rows.length < preset.minBlankRows) rows.push(["", "", "", "", ""]);
    const whtLabel = "WITHHOLDING TAX (" + (expense.wht_rate ?? "0.00") + "%" + (expense.wht_classification_label ? " - " + expense.wht_classification_label : "") + ")";
    rows.push([{ content: "GROSS TOTAL (OVERALL COST)", colSpan: 4, styles: { halign: "right", font: "helvetica", fontStyle: "bold", fontSize: preset.labelFont, textColor: [82, 82, 91], fillColor: [248, 250, 252] } }, { content: money(expense.total), styles: { font: "courier", fontStyle: "bold", textColor: [11, 37, 69], fillColor: [248, 250, 252] } }]);
    rows.push([{ content: whtLabel, colSpan: 4, styles: { halign: "right", font: "helvetica", fontStyle: "bold", fontSize: preset.labelFont, textColor: [82, 82, 91], fillColor: [248, 250, 252] } }, { content: "-" + money(expense.wht_amount ?? "0.00"), styles: { font: "courier", fontStyle: "bold", textColor: [185, 28, 28], fillColor: [248, 250, 252] } }]);
    rows.push([{ content: "NET PAYABLE", colSpan: 4, styles: { halign: "right", font: "helvetica", fontStyle: "bold", fontSize: preset.labelFont, textColor: [82, 82, 91], fillColor: [248, 250, 252] } }, { content: money(expense.net_total ?? expense.total), styles: { font: "courier", fontStyle: "bold", textColor: [11, 37, 69], fillColor: [248, 250, 252] } }]);
    autoTable(doc, {
        startY: doc.lastAutoTable.finalY + preset.sectionGap,
        margin: pageMargin,
        head: [["S/N", "PARTICULAR", "QUANTITY", "UNIT COST", "TOTAL COST"]],
        body: rows, theme: "grid", rowPageBreak: "avoid",
        styles: { fontSize: preset.tableFont, cellPadding: preset.tablePad, minCellHeight: preset.minRowH, lineColor: [100, 116, 139], lineWidth: 0.15, textColor: [11, 37, 69], overflow: "linebreak" },
        headStyles: { fillColor: [243, 244, 246], textColor: [82, 82, 91], font: "helvetica", fontStyle: "bold", fontSize: preset.tableHeadFont, halign: "center", minCellHeight: preset.headRowH },
        columnStyles: { 0: { cellWidth: 9 }, 1: { cellWidth: usableWidth - 103 }, 2: { cellWidth: 22, halign: "right" }, 3: { cellWidth: 36, halign: "right" }, 4: { cellWidth: 36, halign: "right" } },
    });
    const formatLagos = (value) => value ? new Date(value).toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" }) : "Not recorded";
    const approvalTime = formatLagos(expense.approved_at);
    const reviewTime = formatLagos(expense.reviewed_at);
    const requestedTime = expense.due_date || expense.created_at?.slice(0, 10) || "Not recorded";
    const netAmount = expense.net_total ?? expense.total;

    autoTable(doc, {
        startY: doc.lastAutoTable.finalY + preset.sectionGap,
        margin: pageMargin,
        body: [
            [
                { content: "NET PAYABLE IN WORDS:", styles: { font: "helvetica", fontStyle: "bold", fontSize: preset.labelFont, textColor: [82, 82, 91], cellWidth: 34, lineColor: [100, 116, 139], lineWidth: { bottom: 0.2 } } },
                { content: amountInWords(netAmount), styles: { font: "times", fontStyle: "bold", fontSize: preset.fieldFont, textColor: [11, 37, 69], fillColor: [248, 250, 252], cellWidth: usableWidth - 34, lineColor: [100, 116, 139], lineWidth: { bottom: 0.2 } } },
            ],
            [{ content: "APPROVAL: APPROVED", colSpan: 2, styles: { font: "helvetica", fontStyle: "bold", fontSize: preset.fieldFont, textColor: [17, 24, 39] } }],
        ],
        theme: "plain",
        styles: { cellPadding: { top: preset.fieldPad, bottom: preset.fieldPad, left: 0.8, right: 0.8 } },
        rowPageBreak: "avoid",
    });

    const signers = [
        {
            heading: "REQUESTED BY",
            name: expense.requested_by || "Not recorded",
            date: requestedTime,
            sig: expense.requested_signature_data,
        },
        ...(expense.reviewed_by_name
            ? [{
                heading: "DEPARTMENTAL REVIEW",
                name: expense.reviewed_by_name,
                date: reviewTime,
                sig: expense.reviewed_signature_data,
            }]
            : []),
        {
            heading: "APPROVED BY",
            name: expense.approved_by_name || "Not recorded",
            date: approvalTime + " (Lagos time)",
            sig: expense.approved_signature_data,
        },
    ];

    autoTable(doc, {
        startY: doc.lastAutoTable.finalY + Math.max(0.8, preset.sectionGap - 0.5),
        margin: pageMargin,
        body: [
            signers.map((s) => ({ content: s.heading, styles: { font: "helvetica", fontStyle: "bold", fontSize: preset.labelFont, textColor: [82, 82, 91] } })),
            signers.map((s) => (s.sig ? { content: "", styles: { minCellHeight: preset.sigRowH } } : { content: "Signature: not recorded", styles: { font: "helvetica", fontSize: preset.footerFont, textColor: [100, 116, 139] } })),
            signers.map((s) => ({ content: s.name, styles: { font: "times", fontStyle: "bold", fontSize: preset.fieldFont, textColor: [11, 37, 69] } })),
            signers.map((s) => ({ content: "Date: " + s.date, styles: { font: "helvetica", fontSize: preset.footerFont, textColor: [82, 82, 91] } })),
        ],
        theme: "plain",
        styles: { cellPadding: { top: 0.4, bottom: 0.4, left: 0, right: 2.5 }, overflow: "linebreak" },
        rowPageBreak: "avoid",
        didDrawCell: (data) => {
            if (data.section !== "body" || data.row.index !== 1) return;
            const sig = signers[data.column.index]?.sig;
            if (!sig) return;
            try {
                const properties = doc.getImageProperties(sig);
                const scale = Math.min(preset.sigMaxW / properties.width, preset.sigMaxH / properties.height);
                doc.addImage(sig, "PNG", data.cell.x, data.cell.y + 0.5, properties.width * scale, properties.height * scale);
            } catch { /* Keep ticket downloadable if a signature image cannot be decoded. */ }
        },
    });

    const footerNotes = [
        ...(expense.fincon_reviewed_by_name ? [["FinCon WHT review by: " + expense.fincon_reviewed_by_name]] : []),
        [expense.approved_signature_data || expense.requested_signature_data || expense.reviewed_signature_data
            ? "Electronic approval record with signatures saved at workflow completion."
            : "Electronic approval record. No signature was saved at approval."],
    ];
    autoTable(doc, {
        startY: doc.lastAutoTable.finalY + Math.max(0.5, preset.sectionGap - 0.7),
        margin: pageMargin,
        body: footerNotes,
        theme: "plain",
        styles: { fontSize: preset.footerFont, cellPadding: { top: 0.35, bottom: 0.35, left: 0, right: 0 }, textColor: [82, 82, 91] },
        rowPageBreak: "avoid",
    });

    const pages = doc.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
        doc.setPage(page);
        doc.setFontSize(6.5);
        doc.text(expense.expense_number + " | Page " + page + " of " + pages, 105, doc.internal.pageSize.getHeight() - 3.5, { align: "center" });
    }
    return doc;
}

export async function createExpensePdf(expense, logoData) {
    if (expense.status !== "APPROVED") throw new Error("Only approved expenses can be downloaded.");
    const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
    let doc;
    for (const preset of TICKET_PRESETS) {
        doc = buildExpensePdf(jsPDF, autoTable, expense, logoData, preset);
        if (doc.getNumberOfPages() === 1) return doc;
    }
    return doc;
}

export function ExpenseDownload({ expense }) {
    const [downloading, setDownloading] = useState(false);
    if (expense.status !== "APPROVED") return null;
    const download = async () => {
        setDownloading(true);
        try {
            // Fetch the current, organization-scoped record rather than trusting a stale list row.
            const current = await getExpense(expense.id);
            let logo;
            try {
                const response = await fetch("/homebase-logo.png");
                if (response.ok) logo = new Uint8Array(await response.arrayBuffer());
            } catch { /* The ticket remains usable without a logo. */ }
            const doc = await createExpensePdf(current, logo);
            const name = String(current.expense_number).replace(/[^a-zA-Z0-9_-]/g, "_");
            doc.save(name + "-approved.pdf");
            toast.success("Approved expense downloaded");
        } catch (err) {
            toast.error(errorMessage(err) || "Unable to download the expense.");
        } finally {
            setDownloading(false);
        }
    };
    return <button type="button" onClick={download} disabled={downloading} aria-label={"Download approved expense " + expense.expense_number} title="Download approved ticket as PDF" className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-line)] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-gray-50 disabled:opacity-50">
        {downloading ? <LoaderCircle size={15} className="animate-spin"/> : <Download size={15}/>}
        {downloading ? "Downloading..." : "Download"}
    </button>;
}
