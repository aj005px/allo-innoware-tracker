# Submission checklist & demo/screenshot guide

## Before submitting
- [ ] Files created in Apps Script (or `clasp push`), manifest pasted
- [ ] `setupProject` ran; 6 tabs exist (5 required + Config)
- [ ] Authorization granted; `setupTriggers` ran; `listTriggers()` shows 1 monitor + 1 edit trigger
- [ ] `runAllTests` executed **in Google** on a copy → 8× PASS (screenshot the Execution log)
- [ ] TEST_MODE = TRUE in submitted copy; no real email addresses anywhere in repo/sheet
- [ ] README, docs/ARCHITECTURE.md in the GitHub repo; commits are meaningful
- [ ] Share sheet (view) + repo link with reviewer

## Screenshots to capture
1. Five tabs after `setupProject` (tab bar visible)
2. Task_Master with the 4 sample tasks
3. Employee_Dashboard with 4 OPEN cycles
4. Portal task: empty ticket + tick → rejected message; valid ticket + tick → COMPLETED
5. Daily task: reference + tick → COMPLETED
6. Completion_Log row (completion_id, cycle_id, timestamp, ticket)
7. Alert_Log: OVERDUE_MANAGER row with `TEST_LOGGED`; then `acknowledged` ticked
8. Alert_Log: ESCALATION_LEADERSHIP row; Manager_Dashboard showing ESCALATED
9. Config tab; Triggers page (clock icon) showing exactly two triggers
10. Execution log of `runAllTests`

## Live demo script (≈5 min)
1. Run `resetDemoData`; show Employee_Dashboard.
2. Complete a portal task without a ticket (rejected) then with `INC-1001` (accepted) → show Completion_Log.
3. Complete the daily task with a reference.
4. To show alerts without waiting: in Config set `DEFAULT_DUE_TIME` to a time a few minutes ago → menu *Run SLA monitor now* → manager alert appears (TEST_LOGGED) and dashboard shows OVERDUE; tick acknowledged.
5. Set `ESCALATION_SLA_HOURS` to `0.01`, un-acknowledge (or set ESCALATE_IF_ACKNOWLEDGED TRUE) → run monitor → leadership escalation + ESCALATED.
6. Run `setupTriggers` twice → still 2 triggers. Run `runAllTests`.
