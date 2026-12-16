# Three-stage expense workflow release

Requester -> Awaiting review -> Awaiting approval -> Approved.
Reviewer-created expenses go straight to Awaiting approval. Reviewers cannot act on their own requests. Review and approval can return (with a comment) or reject (with a comment). Returned requests go back to their creator; requester resubmissions repeat review. Existing requests already awaiting approval remain there. No existing users, expenses or history are deleted.

With multiple reviewers, requester submissions are assigned to the first active reviewer in the requester's department by account ID. Admins assign departments in User management; requesters cannot select another department. Existing accounts remain unassigned until an administrator configures them. Only the assigned reviewer can act. Configure an active reviewer before reopening submissions. Reviewer accounts can create their own expenses and view their assigned reviews. Review completion records the reviewer and date in history.

Admin: User management -> Edit allows changing username and optionally setting a new password. Blank password preserves the current one. Passwords are validated, hashed and never returned by the API. Password changes invalidate previous JWT credentials under the existing password-aware token configuration. Tell the user their new login name privately.

## Server rollout

Back up HomebaseExpenses in SSMS and preserve the server .env and private uploads. Deploy only this application's files. Stop HB-expenses-api for the migration and run the migration as the authorized Administrator identity, not the restricted runtime account:

```powershell
cd C:\Users\Administrator\HomebaseExpenses\backend
.\.venv314_new\Scripts\python.exe manage.py migrate
```

Build the frontend on the development PC with npm run build and copy the complete frontend/dist contents to the matching server folder. The source frontend/public/web.config now preserves the existing IIS -> nginx:8091 proxy during builds. Keep the site's existing binding on port 3005. Ensure the service retains read access to newly deployed backend files and IIS retains read access to dist.

Set these values privately in the server backend/.env:

```ini
EMAIL_TEST_MODE=False
FRONTEND_URL=http://10.10.5.133:3005
```

Use the reachable HTTPS URL instead when TLS is configured. The bank IP link works only inside the bank network/VPN and requires port 3005 connectivity. Links never grant access without sign-in. Loopback, credentials, queries, fragments, unsafe schemes and link-local addresses are rejected. Keep the approved SMTP sender and credentials in the server .env.

Restart only HB-expenses-api. Sign in as admin, configure a reviewer, and test requester -> reviewer -> approver and reviewer -> approver. Verify username changes and password resets on a dedicated authorized account. No real notification emails are sent by the automated tests. The admin's explicitly requested email-delivery test remains labelled as a test; real workflow notifications use production wording when EMAIL_TEST_MODE=False.

## Department routing update (2026-11-02)

Back up the database and stop HB-expenses-api before deploying. Pull the release, run manage.py migrate as the authorized deployment account, rebuild frontend with npm ci then npm run build, and restart HB-expenses-api. This release adds accounts.0013_user_department; it does not guess departments or delete any records. Source changes require the usual service read permissions and IIS dist read permissions.

Before users submit, sign in as admin and assign the correct department to each requester and reviewer under User management -> Edit. The approver remains organization-wide. Department choices match the existing expense departments. If an account has no department or its department has no active reviewer, submission is blocked with a clear message. Reviewer-created expenses still go directly to the approver.

For existing pending reviews, after department assignments are complete, preview routing using the deployment account in backend:

```powershell
.\.venv314_new\Scripts\python.exe manage.py reroute_department_reviews
```

Review the reported missing reviewer IDs, configure their departments/reviewers, then apply:

```powershell
.\.venv314_new\Scripts\python.exe manage.py reroute_department_reviews --apply
```

Preview does not write or send email. Apply changes only pending reviewer assignments, records history, and sends notifications for changed assignments. If any pending expense lacks a valid department reviewer, no assignments are changed. Other statuses and the expense department stay unchanged. Existing drafts from another department must be edited by their owner to adopt the owner's configured department before submission.

## Category selector restoration (2026-11-02)

The expense form again shows a Category dropdown alongside the custom Expense name. Options come from active categories managed in Admin -> Categories, without hardcoded replacement names. Category is separate from department routing. Existing inactive categories are retained when editing an expense without changing its category. No database migration is needed for this release.

On the server: pull the release, run npm ci and npm run build in frontend, retain IIS read access to dist, then restart only HB-expenses-api to load the additional category display field. Refresh the browser with Ctrl+F5. If the dropdown has no options, an administrator must configure active categories in Categories. Cash advance is a future separate change and is not implemented here.

## Category and Particular form simplification

Expense name is no longer shown or required in the form. Category is required in the new frontend and supplies the saved summary automatically. The legacy title field is retained for history and older clients; no migration or data deletion is required. Selecting a category fills the first Particular when blank, or replaces its previous automatic category text. Custom particulars are not overwritten. Clearing Particular does not refill it until another category is selected. Each Particular remains editable and must contain a description before saving. Deploy by pulling the release, rebuilding frontend and restarting only HB-expenses-api.

## Separate browser-tab logins and approval confirmation

Login tokens now use tab-specific sessionStorage, instead of browser-wide localStorage. Each tab can sign into a different account. Opening a new tab may initially inherit the opener's session depending on browser behavior, but subsequent login changes remain isolated. Account changes clear the query cache. Late responses and token refreshes from a previous login are discarded; a failed action is never retried under a newly signed-in account. Approve opens a confirmation showing the expense reference and acting user's name.

Deploy by pulling, rebuilding frontend and restarting HB-expenses-api as usual. No database migration is needed. Close all old Homebase tabs after deployment and open fresh ones, then sign in separately in each. Old browser-wide credentials are not imported. Session credentials last for that tab's session, subject to existing token expiration. This fixes an account-mixing issue; it is not evidence that any reported live expense was automatically approved. Check the affected expense History for the actor and transition before altering records.

## Departmental Reviewer -> FinCon WHT Review -> Approver update (2026-11-24)

Workflow now requires every expense to pass through:
1. **Departmental Reviewer** (`IN_REVIEW` / *Awaiting review*): active `REVIEWER` in the requester's assigned department reviews and forwards to FinCon.
2. **FinCon Reviewer** (`IN_FINCON_REVIEW` / *Awaiting FinCon review*): active `REVIEWER` in the `FinCon` department selects the Nigeria Withholding Tax (WHT) classification tier (`0%` Non-Taxable, `2%`, `5%`, `10%`, `20%`), which server-calculates `wht_rate`, `wht_amount`, and `net_total = total - wht_amount` and forwards to the organization's `APPROVER`.
3. **Approver** (`SUBMITTED` / *Awaiting approval* -> `APPROVED`): approves the expense with Gross Total, Withholding Tax, and Net Payable shown on the detail page, printable ticket, and downloadable PDF slip.

- Expenses created by a non-FinCon Departmental Reviewer go directly to `IN_FINCON_REVIEW` -> `APPROVER`.
- Expenses created by a `FinCon` Requester or `FinCon` Reviewer go to `IN_FINCON_REVIEW` (where the FinCon Reviewer enters WHT and forwards to `APPROVER`).
- Adds migration `expenses.0014_expense_fincon_reviewed_at_and_more`.

On the server:
1. Back up the database in SSMS and stop `HB-expenses-api`.
2. Pull the release and run `.\.venv314_new\Scripts\python.exe manage.py migrate` as Administrator.
3. Build the frontend (`npm ci` and `npm run build`) and deploy `frontend/dist` while preserving IIS read permissions.
4. Restart `HB-expenses-api` and ensure at least one active `REVIEWER` is assigned to the `FinCon` department in User management.

## Super Admin & Stealth Final Approver update (2026-12-14)

Adds two roles:
- **`SUPERADMIN`** (*Super Admin*): Full administrator privileges plus visibility over the complete workflow (including `PENDING_FINAL_APPROVAL` and Final Approver activity) and exclusive permission to create/edit/deactivate `FINAL_APPROVER` and `ADMIN` accounts.
- **`FINAL_APPROVER`** (*Final Approver*, stealth): Optional second approval stage (`PENDING_FINAL_APPROVAL` -> `APPROVED`) after the regular `APPROVER`. If an active `FINAL_APPROVER` exists in the organization, expenses approved by the regular `APPROVER` move privately to `PENDING_FINAL_APPROVAL` until the `FINAL_APPROVER` permanently approves, returns, or rejects them. Non-privileged roles (`REQUESTER`, `REVIEWER`, `APPROVER`, `ADMIN`) and the approved print/PDF slip only see `Awaiting approval` -> `Approved` with the regular `APPROVER`'s signature.

Adds migrations `accounts.0014_remove_user_valid_expense_user_role_alter_user_role_and_more` and `expenses.0015_expense_assigned_final_approver_and_more`.

On the server:
1. Back up the database in SSMS and stop `HB-expenses-api` (`Stop-Service -Name "HB-expenses-api"`).
2. Pull the release (`git pull origin main`) and run `.\.venv314_new\Scripts\python.exe manage.py migrate` as Administrator.
3. Build the frontend (`cd frontend; npm ci; npm run build`) and ensure IIS retains read access to `frontend/dist`.
4. Create your initial Super Admin account via CLI:
   ```powershell
   cd C:\Users\Administrator\HomebaseExpenses\backend
   .\.venv314_new\Scripts\python.exe manage.py create_superadmin --username superadmin --email superadmin@homebasemortgagebank.com
   ```
   (Or pass `--promote --username <existing_username>` to promote an existing account.)
5. Restart `HB-expenses-api` (`Start-Service -Name "HB-expenses-api"`). Sign in as Super Admin to create the stealth `FINAL_APPROVER` user when ready.

## Electronic signatures (draw or upload) & British English copy (2026-12-14)

- Non-FinCon `REQUESTER`, non-FinCon `REVIEWER`, and `APPROVER` accounts can now add an electronic signature under **Settings -> Signature** by either **drawing on a signature pad** or **uploading a PNG/JPEG image**.
- FinCon accounts, `ADMIN`, `SUPERADMIN`, and stealth `FINAL_APPROVER` remain excluded from electronic signatures.
- Signatures are snapshotted at submission, departmental review, and regular approval, and rendered side by side on approved printable and downloadable PDF slips.
- User-facing copy uses British Standard English.
- Adds migration `expenses.0016_expense_requested_signature_data_and_more`.

On the server: stop `HB-expenses-api`, pull `main`, run `manage.py migrate`, rebuild `frontend` (`npm ci; npm run build`), and start `HB-expenses-api`.

## Operations Treatment Workflow, Daily/Monthly Treated History & Clear History (2026-12-16)

- **Final Workflow Step (`APPROVED -> TREATED`)**: Added `POST /api/expenses/<id>/treat/` and `TREATED` status (`Treated`). Once an expense is `APPROVED`, any active user in the `Operation` department sees it in their **Expenses to treat** queue and **To treat** filter and sees the **Mark as Treated ✓** action underneath the expense details.
- **Separate Daily Treated History**: `GET /api/expenses/monthly-schedule/` (`?date=YYYY-MM-DD`, defaulting to today in Lagos time) and the **Daily Treated History** modal list strictly **treated** (`TREATED`) expenses for the selected day, with `Requested By`, `Reviewed By`, and `Approved By` grouped on the left and the two wet-ink Operations physical sign-off blocks (`Operations Review` and `Operations Approve`) rendered only when treated expenses exist.
- **Separate Filterable Expense History**: Added `GET /api/expenses/expense-history/` (and the **Expense history** modal on Dashboard & Expenses) for `SUPERADMIN`, `ADMIN`, and `Operation` users to filter by all dates / daily / monthly, status, department, and search, and print or download PDF without mixing in Operations sign-off lines.
- **Super Admin Clear Expense History**: Added `POST /api/expenses/clear-history/` (and **Clear history** modal on Expenses) restricted to `SUPERADMIN` with password confirmation to delete all expenses/history (and reset sequence) or a selected month.
- **Single Ticket Styling**: Contrasting deep-navy serif/monospace fill-in typography on single-page A5 landscape printed and downloadable PDF tickets (with no Operations sign-off box on individual tickets; printable for both `APPROVED` and `TREATED` expenses).
- Adds migration `expenses.0017_expense_treated_at_expense_treated_by_and_more`.

On the server: stop `HB-expenses-api`, pull `main`, run `manage.py migrate`, rebuild `frontend` (`npm ci; npm run build`), and start `HB-expenses-api`.
