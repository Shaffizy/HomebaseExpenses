import { renderToStaticMarkup } from "react-dom/server";
import { Printer } from "lucide-react";
import toast from "../lib/notifications";

const small = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
function words(number) {
    if (number < 20) return small[number];
    if (number < 100) return tens[Math.floor(number / 10)] + (number % 10 ? "-" + small[number % 10] : "");
    if (number < 1000) return small[Math.floor(number / 100)] + " hundred" + (number % 100 ? " and " + words(number % 100) : "");
    for (const [scale, label] of [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1000, "thousand"]]) {
        if (number >= scale) return words(Math.floor(number / scale)) + " " + label + (number % scale ? " " + words(number % scale) : "");
    }
}
export function amountInWords(amount) {
    const text = String(amount);
    if (!/^\d{1,14}(\.\d{1,2})?$/.test(text)) return "Amount unavailable";
    const [whole, fraction = ""] = text.split(".");
    const kobo = Number(fraction.padEnd(2, "0"));
    const result = words(Number(whole)) + " naira" + (kobo ? " and " + words(kobo) + " kobo" : "") + " only";
    return result[0].toUpperCase() + result.slice(1);
}
function money(amount) {
    return "NGN " + Number(amount).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
const printStyles = `
    @page { size: A5 landscape; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #1b1b1b; background: white; font-family: Arial, sans-serif; font-size: 8pt; }
    main { width: 190mm; margin: 20px auto; }
    header { display: flex; align-items: center; justify-content: center; gap: 2mm; margin-bottom: 5mm; }
    .bank-mark { position: relative; flex-shrink: 0; width: 11mm; height: 11mm; overflow: hidden; }
    .bank-mark img { position: absolute; width: 35mm; height: 17.5mm; max-width: none; left: -0.3mm; top: -3.5mm; }
    h1 { font-size: 10pt; margin: 0 0 1mm; color: #111827; }
    h2 { font-size: 8.5pt; margin: 0; color: #52525b; letter-spacing: 0.04em; }
    .fields { display: grid; grid-template-columns: 1.7fr 1fr; gap: 2mm 5mm; margin-bottom: 4mm; }
    .field { display: flex; gap: 8px; align-items: baseline; min-width: 0; }
    .field strong { flex-shrink: 0; font-size: 7pt; font-weight: 700; color: #52525b; letter-spacing: 0.04em; text-transform: uppercase; }
    .field span { flex: 1; border-bottom: 0.75pt solid #64748b; background: #f8fafc; padding: 0.8mm 1.5mm; color: #0b2545; font-family: Georgia, "Times New Roman", serif; font-size: 8.5pt; font-weight: 700; overflow-wrap: anywhere; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 4mm 0; }
    th, td { border: 0.5pt solid #64748b; padding: 1.5mm; height: 6mm; overflow-wrap: anywhere; }
    th { font-size: 7pt; text-align: center; color: #52525b; background: #f3f4f6; font-weight: 700; letter-spacing: 0.03em; }
    td.fill-text { color: #0b2545; font-family: Georgia, "Times New Roman", serif; font-size: 8.5pt; font-weight: 700; }
    .number { text-align: right; color: #0b2545; font-family: Consolas, "Courier New", monospace; font-weight: 700; }
    th.number { font-family: Arial, sans-serif; color: #52525b; }
    tr { break-inside: avoid; }
    thead { display: table-header-group; }
    tfoot { display: table-row-group; font-weight: bold; }
    tfoot td:first-child { color: #52525b; font-size: 7.5pt; background: #f8fafc; }
    .words { margin: 3mm 0; line-height: 1.5; border-bottom: 0.75pt solid #64748b; padding: 1mm 1.5mm 1.5mm; background: #f8fafc; }
    .words strong { color: #52525b; font-size: 7pt; text-transform: uppercase; letter-spacing: 0.04em; margin-right: 4px; }
    .fill-words { color: #0b2545; font-family: Georgia, "Times New Roman", serif; font-size: 8.5pt; font-weight: 700; }
    .approval { margin-top: 3mm; break-inside: avoid; }
    .approval p { margin: 1.2mm 0; color: #334155; }
    .signatures { display: grid; grid-template-columns: repeat(auto-fit, minmax(46mm, 1fr)); gap: 4mm; margin: 2mm 0 3mm; }
    .sig-box { border-top: 0.5pt solid #94a3b8; padding-top: 1.5mm; }
    .sig-box strong { display: block; font-size: 7pt; color: #52525b; letter-spacing: 0.03em; margin-bottom: 1mm; }
    .sig-box .fill-name { color: #0b2545; font-family: Georgia, "Times New Roman", serif; font-weight: 700; }
    .ops-signoff { margin-top: 3mm; border: 0.6pt solid #64748b; padding: 2mm 3mm; break-inside: avoid; background: #ffffff; }
    .ops-signoff strong { display: block; font-size: 7pt; color: #52525b; letter-spacing: 0.04em; text-transform: uppercase; margin-bottom: 2.5mm; }
    .ops-lines { display: grid; grid-template-columns: 1.2fr 1.4fr 0.8fr; gap: 4mm; }
    .ops-line { border-bottom: 0.6pt solid #334155; min-height: 6mm; font-size: 7pt; color: #52525b; display: flex; align-items: flex-end; padding-bottom: 0.6mm; }
    .note { font-size: 7pt; color: #52525b; }
    .signature { display: block; max-width: 46mm; max-height: 11mm; object-fit: contain; object-position: left center; margin: 1mm 0; }
    nav { display: flex; gap: 10px; justify-content: center; padding: 16px; border-bottom: 1px solid #ddd; }
    nav button { padding: 10px 16px; cursor: pointer; background: white; border: 1px solid #888; border-radius: 4px; }
    @media print { nav { display: none; } main { margin: 0; width: 100%; } }
    @media screen and (max-width: 760px) { main { margin: 12px; } }
`;
export function ExpenseTicket({ expense, logoUrl }) {
    const formatLagos = (value) => value ? new Date(value).toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" }) : "Not recorded";
    const approvedDate = formatLagos(expense.approved_at);
    const reviewedDate = formatLagos(expense.reviewed_at);
    const requestedDate = expense.due_date || expense.created_at?.slice(0, 10) || "Not recorded";
    return <main>
        <header><span className="bank-mark"><img src={logoUrl} alt="Homebase Mortgage Bank"/></span><div><h1>HOMEBASE MORTGAGE BANK LTD</h1><h2>EXPENSE TICKET</h2></div></header>
        <section className="fields">
            <div className="field"><strong>REQUESTED BY:</strong><span>{expense.requested_by}</span></div>
            <div className="field"><strong>DATE:</strong><span>{expense.due_date || expense.created_at?.slice(0, 10)}</span></div>
            <div className="field"><strong>PURPOSE:</strong><span>{expense.category_name}</span></div>
            <div className="field"><strong>DEPT:</strong><span>{expense.department}</span></div>
            <div className="field"><strong>BRANCH:</strong><span>{expense.branch}</span></div>
            <div className="field"><strong>EXPENSE NO:</strong><span>{expense.expense_number}</span></div>
        </section>
        <table>
            <colgroup><col style={{ width: "5%" }}/><col style={{ width: "43%" }}/><col style={{ width: "14%" }}/><col style={{ width: "18%" }}/><col style={{ width: "20%" }}/></colgroup>
            <thead><tr><th>S/N</th><th>PARTICULAR</th><th className="number">QUANTITY</th><th className="number">UNIT COST</th><th className="number">TOTAL COST</th></tr></thead>
            <tbody>{expense.items.map((item, index) => <tr key={item.id ?? index}><td className="fill-text">{index + 1}</td><td className="fill-text">{item.description}</td><td className="number">{item.quantity}</td><td className="number">{money(item.unit_price)}</td><td className="number">{money(item.line_total)}</td></tr>)}
                {Array.from({ length: Math.max(0, 5 - expense.items.length) }, (_, index) => <tr key={"blank-" + index}><td>&nbsp;</td><td/><td/><td/><td/></tr>)}
            </tbody>
            <tfoot>
                <tr><td colSpan={4} className="number">GROSS TOTAL (OVERALL COST)</td><td className="number">{money(expense.total)}</td></tr>
                <tr><td colSpan={4} className="number">WITHHOLDING TAX ({expense.wht_rate ?? "0.00"}%{expense.wht_classification_label ? " — " + expense.wht_classification_label : ""})</td><td className="number">-{money(expense.wht_amount ?? "0.00")}</td></tr>
                <tr><td colSpan={4} className="number">NET PAYABLE</td><td className="number">{money(expense.net_total ?? expense.total)}</td></tr>
            </tfoot>
        </table>
        <div className="words"><strong>NET PAYABLE IN WORDS:</strong> <span className="fill-words">{amountInWords(expense.net_total ?? expense.total)}</span></div>
        <section className="approval"><strong>APPROVAL: APPROVED</strong>
            <div className="signatures">
                <div className="sig-box">
                    <strong>REQUESTED BY</strong>
                    {expense.requested_signature_data ? <img className="signature" src={expense.requested_signature_data} alt="Requester signature"/> : <p>Signature: not recorded</p>}
                    <p className="fill-name">{expense.requested_by || "Not recorded"}</p>
                    <p>Date: {requestedDate}</p>
                </div>
                {expense.reviewed_by_name && (
                    <div className="sig-box">
                        <strong>DEPARTMENTAL REVIEW</strong>
                        {expense.reviewed_signature_data ? <img className="signature" src={expense.reviewed_signature_data} alt="Reviewer signature"/> : <p>Signature: not recorded</p>}
                        <p className="fill-name">{expense.reviewed_by_name}</p>
                        <p>Date: {reviewedDate}</p>
                    </div>
                )}
                <div className="sig-box">
                    <strong>APPROVED BY</strong>
                    {expense.approved_signature_data ? <img className="signature" src={expense.approved_signature_data} alt="Approver signature"/> : <p>Signature: not recorded</p>}
                    <p className="fill-name">{expense.approved_by_name || "Not recorded"}</p>
                    <p>Date: {approvedDate} (Lagos time)</p>
                </div>
            </div>
            {expense.fincon_reviewed_by_name && <p>FinCon WHT review by: <span className="fill-name">{expense.fincon_reviewed_by_name}</span></p>}
            <p className="note">{expense.approved_signature_data || expense.requested_signature_data || expense.reviewed_signature_data ? "Electronic approval record with signatures saved at workflow completion." : "Electronic approval record. No signature was saved at approval."}</p>
        </section>
        <section className="ops-signoff">
            <strong>Operations Physical Sign-Off (Wet-Ink Signature)</strong>
            <div className="ops-lines">
                <div className="ops-line">Processed by (Name):</div>
                <div className="ops-line">Physical Signature:</div>
                <div className="ops-line">Date:</div>
            </div>
        </section>
    </main>;
}
export function ExpensePrint({ expense }) {
    if (expense.status !== "APPROVED") return null;
    const print = () => {
        const preview = window.open("", "_blank");
        if (!preview) { toast.error("Allow popups to open the expense ticket."); return; }
        preview.opener = null;
        const markup = renderToStaticMarkup(<ExpenseTicket expense={expense} logoUrl={new URL("/homebase-logo.png", window.location.origin).href}/>);
        preview.document.write('<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Approved Expense Ticket</title><style>' + printStyles + '</style></head><body><nav><button id="print" type="button">Print / Save as PDF</button><button id="close" type="button">Close</button></nav>' + markup + '</body></html>');
        preview.document.close();
        preview.document.title = "Expense " + expense.expense_number;
        preview.document.getElementById("print").addEventListener("click", async () => {
            await Promise.all(Array.from(preview.document.images, async (image) => {
                try { await image.decode(); } catch { /* Keep the record printable if an image is unavailable. */ }
            }));
            preview.focus();
            preview.print();
        });
        preview.document.getElementById("close").addEventListener("click", () => preview.close());
    };
    return <button type="button" onClick={print} className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-line)] bg-white px-4 py-2 text-sm font-semibold hover:bg-gray-50"><Printer size={16}/>Print / Save PDF</button>;
}
