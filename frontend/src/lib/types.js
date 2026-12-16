export const STATUS_LABELS = {
    DRAFT: "Draft",
    IN_REVIEW: "Awaiting review",
    IN_FINCON_REVIEW: "Awaiting FinCon review",
    SUBMITTED: "Awaiting approval",
    PENDING_FINAL_APPROVAL: "Awaiting final approval",
    APPROVED: "Approved",
    TREATED: "Treated",
    RETURNED: "Returned",
    REJECTED: "Rejected",
    CLOSED: "Closed",
};
export const ALL_STATUSES = [
    "DRAFT",
    "IN_REVIEW",
    "IN_FINCON_REVIEW",
    "SUBMITTED",
    "APPROVED",
    "TREATED",
    "RETURNED",
    "REJECTED",
    "CLOSED",
];
export const ALL_STATUSES_WITH_FINAL = [
    "DRAFT",
    "IN_REVIEW",
    "IN_FINCON_REVIEW",
    "SUBMITTED",
    "PENDING_FINAL_APPROVAL",
    "APPROVED",
    "TREATED",
    "RETURNED",
    "REJECTED",
    "CLOSED",
];
export const EDITABLE_STATUSES = ["DRAFT", "RETURNED"];
export const ROLE_LABELS = {
    REQUESTER: "Requester",
    REVIEWER: "Reviewer",
    APPROVER: "Approver",
    FINAL_APPROVER: "Final Approver",
    ADMIN: "Admin",
    SUPERADMIN: "Super Admin",
};
export function isAdminRole(role) {
    return role === "ADMIN" || role === "SUPERADMIN";
}
export function canSeeFinalApprover(role) {
    return role === "SUPERADMIN" || role === "FINAL_APPROVER";
}
export function statusesForRole(role) {
    return canSeeFinalApprover(role) ? ALL_STATUSES_WITH_FINAL : ALL_STATUSES;
}
export function canManageSignature(user) {
    if (!user) return false;
    if (user.role === "APPROVER") return true;
    return ["REQUESTER", "REVIEWER"].includes(user.role) && user.department !== "FinCon";
}
export function canPrintExpenseSchedule(user) {
    if (!user) return false;
    return isAdminRole(user.role) || user.department === "Operation";
}
export function isOperationsUser(user) {
    return Boolean(user && user.department === "Operation" && ["REQUESTER", "REVIEWER"].includes(user.role));
}
export function isTicketPrintable(status) {
    return status === "APPROVED" || status === "TREATED";
}
export const DEPARTMENTS = [
    "IT",
    "Internal Control",
    "FinCon",
    "Marketing",
    "Human Resources",
    "Risk Control",
    "Legal",
    "Operation",
];
