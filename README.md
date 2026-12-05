# ALLO INNOWARE — Recurring Task Tracking, Pending Reports & Escalation Automation

Google Sheets (UI + storage) + Google Apps Script (backend) + GmailApp + time-driven triggers. No external services.

> **Verification status (honest summary):** I could not access a Google account or run real Apps Script. The code was
> syntax-checked in Node and the 8 requirement tests were executed against an **in-memory mock** of Apps Script
> (`harness/mock-run.js`) — all passed. They have **not** yet run inside Google. Run `runAllTests()` yourself (steps below) before submitting.

## Repository layout
```
src/            appsscript.json  Config.gs  Utils.gs  Setup.gs  Tasks.gs  Completion.gs
                Alerts.gs  SLA.gs  Dashboard.gs  Triggers.gs  Menu.gs  Tests.gs
docs/           ARCHITECTURE.md (diagram + design decisions)  CHECKLIST.md
harness/        mock-run.js (local Node mock, optional)
```

## Tabs
| Tab | Role |
|---|---|
| Task_Master | Task definitions (assign tasks here) + recurrence state |
| Employee_Dashboard | Live work queue: one row per cycle. Employee fills `ticket_id` / `update_ref`, ticks `mark_complete` |
| Completion_Log | Immutable history: completion_id, cycle_id, employee, timestamp, proof |
| Manager_Dashboard | Computed KPIs + table: Pending / Overdue / Escalated / Completed / Missed |
| Alert_Log | Every alert (or test-logged alert); managers tick `acknowledged` |
| Config | Settings (only addition to the 5 required tabs) |

## Installation — Option A: manual (no tools)
1. Create a new Google Sheet. **Extensions → Apps Script**.
2. Delete the default `Code.gs`. For each file in `src/` click **+ → Script**, name it exactly (e.g. `Utils`), paste the contents.
3. **Project Settings (gear) → ✔ Show "appsscript.json" manifest file**, open it, paste `src/appsscript.json`. Save.
4. Select `setupProject` in the function dropdown → **Run**. Approve authorization (below).
5. Run `setupTriggers`. Reload the sheet — an **ALLO Tracker** menu appears.

## Installation — Option B: clasp + GitHub
```bash
npm i -g @google/clasp
clasp login                                   # browser sign-in; never share credentials
# enable the Apps Script API: https://script.google.com/home/usersettings
cd allo-innoware-tracker
clasp create --type sheets --title "ALLO INNOWARE Tracker" --rootDir src
clasp push
clasp open                                    # opens the project; run setupProject, setupTriggers
git init && git add . && git commit -m "ALLO INNOWARE tracker prototype"
git remote add origin <your-repo-url> && git push -u origin main
```
`.clasp.json` is git-ignored (see `.clasp.json.example`).

## Authorization
First run shows "Authorization required" → **Review permissions** → choose your account → *Advanced → Go to project (unsafe)*
(normal for your own unverified script) → Allow. Scopes are auto-detected: Sheets, triggers (ScriptApp), Gmail send
(GmailApp), user email (Session). Nothing is sent while `TEST_MODE=TRUE`.

## Trigger setup
Run `setupTriggers()` (or menu **ALLO Tracker → Install triggers**). It is idempotent: exactly one `runSlaMonitor`
(every `MONITOR_INTERVAL_MINUTES`, default 15) and one installable `onSheetEdit`. Check with `listTriggers()`;
remove with `removeAllTriggers()`.

## Configuration (Config tab)
| Key | Default | Meaning |
|---|---|---|
| TEST_MODE | TRUE | Log alerts only. Set FALSE for real mail |
| TIMEZONE | Asia/Kolkata | Due dates, working days |
| WORKING_DAYS | Mon..Fri | SLA clock + daily-task skipping |
| DEFAULT_DUE_TIME | 18:00 | Overdue moment on the due date |
| MANAGER_ALERT_GRACE_MINUTES | 0 | Delay before manager alert (same-day alert) |
| ESCALATION_SLA_HOURS | 24 | **Working** hours after due time → leadership |
| ESCALATE_IF_ACKNOWLEDGED | FALSE | TRUE = acknowledgement doesn't pause escalation |
| MANAGER_EMAILS / LEADERSHIP_EMAILS | `*@example.invalid` | Comma-separated; **replace** before going live |
| MAX_OPEN_CYCLES_PER_TASK | 2 | Backlog cap |
| TICKET_ID_PATTERN | `^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$` | Ticket validation |
| REQUIRE_UPDATE_REF_FOR_DAILY | TRUE | Daily tasks need a message reference |
| ENFORCE_OWNER_CHECK | FALSE | Only the assignee/manager can complete (needs Workspace domain) |
| ALLOW_DESTRUCTIVE_TESTS | TRUE | Set FALSE on a real deployment |

**Going live:** put real addresses in MANAGER_EMAILS / LEADERSHIP_EMAILS, then TEST_MODE=FALSE. Earlier `TEST_LOGGED`
alerts for still-open cycles will be sent once on the next run; `*.invalid` recipients are refused (`FAILED`).

## Usage
* **Assign a task:** add a row in Task_Master (title, employee, email, frequency_days, proof_type, first_due_date, active ✔; leave task_id blank) or call `assignTask({...})`. Cycles appear on the next monitor run or via menu **Run SLA monitor now**.
* **Employee:** filter Employee_Dashboard by your email. Portal tasks: enter `ticket_id`, tick `mark_complete`. Daily task: enter `update_ref` (message reference), tick `mark_complete`. Invalid input un-ticks the box and explains in `message`.
* **Manager:** open Manager_Dashboard (KPIs + table). Acknowledge alerts by ticking `acknowledged` in Alert_Log.
* **Leadership:** receives an escalation once per cycle after the SLA.

## Running the tests (in Google)
> Tests ERASE and reseed the data tabs and use a simulated clock (Mon 2026-12-07). Use a **copy** of the sheet. They never send email.
1. Editor → select `runAllTests` → Run. 2. **Execution log** shows 8 lines `PASS/FAIL`. 3. Single tests: `testRecurrence`, `testSinglePointCompletion`, `testDailyCompletion`, `testSameDayManagerAlert`, `testManagerAcknowledgement`, `testLeadershipEscalation`, `testSlaTiming`, `testDuplicatePrevention`. Demo data is restored afterwards. (`testDuplicatePrevention` calls `setupTriggers` and so installs the triggers.)

Optional local run of the mock: `node harness/mock-run.js`.

## Assumptions
* Cycle rows live in Employee_Dashboard (it is both the employee UI and the cycle store); completed rows stay for audit. Archive manually if it grows large.
* Alerts fire at/after due time on any day; the **SLA escalation clock** excludes non-working days.
* Escalation is once per cycle; completing afterwards stops further processing but does not recall alerts.
* Employee identity is by `employee_email` in the row; hard enforcement needs ENFORCE_OWNER_CHECK on a Workspace domain.
* The mock proves logic, not Google-specific behaviour (checkbox rendering, edit-trigger delivery, quotas).

## Known limits
Gmail quota (~100 recipients/day consumer, ~1500 Workspace); one script lock for everything (fine at this scale); edit trigger runs as the installing user.
