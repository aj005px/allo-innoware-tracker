/**
 * Config.gs — constants, schemas and default settings.
 * Settings are editable at runtime in the "Config" tab (key / value).
 */
const SHEETS = {
  TASKS: 'Task_Master',
  EMP: 'Employee_Dashboard',
  LOG: 'Completion_Log',
  MGR: 'Manager_Dashboard',
  ALERTS: 'Alert_Log',
  CONFIG: 'Config'            // supporting tab (the only addition to the five required tabs)
};

// Task_Master = task DEFINITIONS + recurrence state
const TASK_COLS = ['task_id', 'title', 'employee_name', 'employee_email', 'frequency_days',
  'proof_type', 'first_due_date', 'due_time', 'open_lead_days', 'active',
  'last_generated_k', 'system_note'];

// Employee_Dashboard = one row per task CYCLE (the live work queue)
const CYCLE_COLS = ['cycle_id', 'task_id', 'task_title', 'employee_name', 'employee_email',
  'scheduled_due', 'due_date', 'due_at', 'proof_type', 'status', 'sla_status',
  'ticket_id', 'update_ref', 'mark_complete', 'message', 'completed_at', 'completion_id'];

const LOG_COLS = ['completion_id', 'cycle_id', 'task_id', 'task_title', 'employee_name',
  'employee_email', 'completed_by', 'completed_at', 'due_date', 'on_time',
  'proof_type', 'ticket_id', 'update_ref'];

const ALERT_COLS = ['alert_id', 'created_at', 'alert_type', 'cycle_id', 'task_id', 'recipients',
  'subject', 'delivery', 'acknowledged', 'acknowledged_by', 'acknowledged_at',
  'dedupe_key', 'body'];

const PROOF = { TICKET: 'TICKET_ID', CHECKBOX: 'CHECKBOX_REF' };
const STATUS = { OPEN: 'OPEN', COMPLETED: 'COMPLETED', MISSED: 'MISSED' };
const SLA = { PENDING: 'PENDING', OVERDUE: 'OVERDUE', ESCALATED: 'ESCALATED',
  COMPLETED: 'COMPLETED', MISSED: 'MISSED' };
const ALERT_TYPES = { MANAGER: 'OVERDUE_MANAGER', LEADERSHIP: 'ESCALATION_LEADERSHIP' };
const HANDLERS = { MONITOR: 'runSlaMonitor', EDIT: 'onSheetEdit' };

// [key, default (type drives coercion), description]
const CONFIG_DEFAULTS = [
  ['TEST_MODE', true, 'TRUE = log intended emails in Alert_Log, send NOTHING. Set FALSE only after configuring real recipients.'],
  ['TIMEZONE', 'Asia/Kolkata', 'IANA timezone used for due dates, working days and the spreadsheet itself.'],
  ['WORKING_DAYS', 'Mon,Tue,Wed,Thu,Fri', 'Comma-separated: Mon,Tue,Wed,Thu,Fri,Sat,Sun.'],
  ['DEFAULT_DUE_TIME', '18:00', 'HH:mm local time a cycle becomes overdue on its due date (per-task override: due_time).'],
  ['MANAGER_ALERT_GRACE_MINUTES', 0, 'Minutes after due time before the manager is alerted (0 = immediately => same-day alert).'],
  ['ESCALATION_SLA_HOURS', 24, 'WORKING hours (non-working days excluded) after due time before leadership escalation.'],
  ['ESCALATE_IF_ACKNOWLEDGED', false, 'FALSE = a manager acknowledgement pauses escalation. TRUE = escalate anyway.'],
  ['MANAGER_EMAILS', 'manager@example.invalid', 'Comma-separated manager recipients. Replace with real addresses before TEST_MODE=FALSE.'],
  ['LEADERSHIP_EMAILS', 'leadership@example.invalid', 'Comma-separated leadership recipients.'],
  ['MAX_OPEN_CYCLES_PER_TASK', 2, 'Backlog cap. Older open cycles beyond this are closed as MISSED.'],
  ['REQUIRE_UPDATE_REF_FOR_DAILY', true, 'Daily (checkbox) tasks must carry an update/message reference.'],
  ['TICKET_ID_PATTERN', '^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$', 'Regex a portal-task Ticket ID must match.'],
  ['ENFORCE_OWNER_CHECK', false, 'TRUE = only the assigned employee (or a manager) may complete a cycle (needs Workspace domain identity).'],
  ['MONITOR_INTERVAL_MINUTES', 15, 'SLA monitor frequency used by setupTriggers (1, 5, 10, 15 or 30).'],
  ['EMAIL_SENDER_NAME', 'ALLO INNOWARE Task Tracker', 'Display name on outgoing alerts.'],
  ['ALLOW_DESTRUCTIVE_TESTS', true, 'Tests wipe & reseed the data tabs. Set FALSE on a real deployment.']
];
