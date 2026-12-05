# Architecture

```mermaid
flowchart TB
  subgraph Sheet["Google Sheet (UI + storage)"]
    TM[Task_Master<br/>task definitions + recurrence state]
    ED[Employee_Dashboard<br/>one row per cycle = work queue]
    CL[Completion_Log<br/>immutable history]
    MD[Manager_Dashboard<br/>computed view]
    AL[Alert_Log<br/>alerts + acknowledgement]
    CF[Config<br/>settings]
  end
  subgraph Script["Apps Script (bound project)"]
    TR1(["Time trigger every 15 min<br/>runSlaMonitor"])
    TR2(["Installable onEdit<br/>onSheetEdit"])
    GEN[Tasks.gs<br/>generateRecurringCycles_]
    SLA[SLA.gs<br/>runSlaChecks_]
    CMP[Completion.gs<br/>completeCycle_]
    ALR[Alerts.gs<br/>sendAlert_ / acknowledge]
    DSH[Dashboard.gs<br/>refreshManagerDashboard_]
    LOCK{{LockService<br/>script lock}}
  end
  MAIL[(GmailApp<br/>only if TEST_MODE=FALSE)]
  TR1 --> LOCK --> GEN --> SLA --> DSH
  TR2 --> LOCK --> CMP
  TR2 --> ALR
  TM --> GEN --> ED
  ED --> SLA --> ALR --> AL
  ED -- "tick mark_complete" --> CMP --> CL
  CMP --> ED
  AL -- "tick acknowledged" --> ALR
  ALR -.-> MAIL
  CF --> GEN & SLA & CMP & ALR
  ED & AL --> DSH --> MD
```

## Lifecycle of a cycle
`OPEN` → `COMPLETED` (via Completion.gs only) or `MISSED` (backlog cap).
Live `sla_status` for open cycles: `PENDING` → `OVERDUE` (manager alert) → `ESCALATED` (leadership alert).

## Key design decisions
| Topic | Decision |
|---|---|
| Recurrence | `scheduled_due(k) = first_due_date + k × frequency`. Completion time never moves the schedule. |
| Cycle opening | `open_lead_days` before the due date (daily = 0). |
| Non-working days | Daily tasks skip them; longer cycles roll the due date to the next working day (cycle_id keeps the scheduled date). |
| Missed cycles | Only the **latest** due cycle is created; skipped occurrences are noted in `system_note`; max `MAX_OPEN_CYCLES_PER_TASK` open per task, oldest excess → `MISSED`. |
| IDs | `TASK-001`, `CYC-<task>-<yyyymmdd>` (deterministic ⇒ cannot duplicate), `CMP-000001`, `ALR-000001` (max+1 under lock). |
| Idempotency | Alerts keyed by `alert_type|cycle_id`; completions unique per cycle; triggers ensured per handler. |
| SLA clock | Starts at due time; only working days count (`WORKING_DAYS`, `TIMEZONE`). |
| Escalation | `hours ≥ ESCALATION_SLA_HOURS` and not paused by acknowledgement (`ESCALATE_IF_ACKNOWLEDGED=FALSE`). |
| Concurrency | Every public entry point takes the script lock; internal `_` functions never lock (no nesting). |
| Email safety | `TEST_MODE=TRUE` default; placeholder `*.invalid` recipients are refused when live. |
