/**
 * Tasks.gs — task assignment and recurring-cycle generation.
 *
 * RECURRENCE POLICY (schedule based, never completion based)
 *   scheduled_due(k) = first_due_date + k * frequency_days
 *   - Cycle k opens `open_lead_days` before its scheduled due date.
 *   - Completing late NEVER shifts later cycles.
 *   - Daily (frequency 1) tasks skip non-working days. Longer cycles whose due date lands
 *     on a non-working day are due on the next working day (cycle_id keeps the scheduled date).
 *   - Missed cycles: if the generator was not running, ONLY the latest due cycle is created
 *     (earlier occurrences are skipped, noted in system_note). Open cycles per task are capped
 *     by MAX_OPEN_CYCLES_PER_TASK; the oldest excess are closed as MISSED.
 *   - cycle_id = CYC-<task_id>-<yyyymmdd of scheduled due> => deterministic, so a re-run can never duplicate.
 */

/** Public API / menu: add a task (idempotent for the same title + employee). */
function assignTask(p) {
  return withLock(() => assignTask_(p));
}

function assignTask_(p) {
  p = p || {};
  const t = {
    title: String(p.title || '').trim(),
    employee_name: String(p.employee_name || '').trim(),
    employee_email: String(p.employee_email || '').trim().toLowerCase(),
    frequency_days: Number(p.frequency_days),
    proof_type: String(p.proof_type || (Number(p.frequency_days) === 1 ? PROOF.CHECKBOX : PROOF.TICKET)).trim(),
    first_due_date: p.first_due_date ? normKey_(p.first_due_date) : dateKey_(getNow()),
    due_time: normTime_(p.due_time),
    open_lead_days: p.open_lead_days === undefined ? '' : p.open_lead_days,
    active: true, last_generated_k: '', system_note: ''
  };
  const errs = validateTask_(t);
  if (errs.length) throw new Error('Invalid task: ' + errs.join('; '));
  const dup = readTable_(SHEETS.TASKS, TASK_COLS).find(r => String(r.title).trim() === t.title &&
    String(r.employee_email).trim().toLowerCase() === t.employee_email && parseBool_(r.active, false));
  if (dup) return { task_id: dup.task_id, created: false };
  ensureTaskIds_();
  t.task_id = nextId_(SHEETS.TASKS, TASK_COLS, 'task_id', 'TASK', 3);
  appendRow_(SHEETS.TASKS, TASK_COLS, t);
  return { task_id: t.task_id, created: true };
}

function validateTask_(t) {
  const e = [];
  if (!String(t.title || '').trim()) e.push('title required');
  if (parseEmails_(t.employee_email).length !== 1) e.push('valid employee_email required');
  const f = Number(t.frequency_days);
  if (!isFinite(f) || f < 1 || f > 366 || Math.floor(f) !== f) e.push('frequency_days must be an integer 1..366');
  if ([PROOF.TICKET, PROOF.CHECKBOX].indexOf(String(t.proof_type)) < 0) e.push('proof_type must be TICKET_ID or CHECKBOX_REF');
  try { normKey_(t.first_due_date); } catch (x) { e.push('first_due_date invalid'); }
  try { normTime_(t.due_time); } catch (x) { e.push('due_time invalid'); }
  return e;
}

/** Fill blank task_id cells for manually typed rows. */
function ensureTaskIds_() {
  const rows = readTable_(SHEETS.TASKS, TASK_COLS);
  let max = 0;
  rows.forEach(r => { const m = /^TASK-(\d+)$/.exec(String(r.task_id)); if (m) max = Math.max(max, +m[1]); });
  rows.forEach(r => {
    if (!String(r.task_id).trim() && String(r.title).trim()) {
      max++;
      updateRow_(SHEETS.TASKS, TASK_COLS, r._row, { task_id: 'TASK-' + ('000' + max).slice(-3) });
    }
  });
}

/** Locked entry point (also called by the SLA monitor trigger). */
function generateRecurringCycles() {
  return withLock(() => { const r = generateRecurringCycles_(); refreshManagerDashboard_(); return r; });
}

function generateRecurringCycles_() {
  const cfg = getConfig(), today = dateKey_(getNow());
  ensureTaskIds_();
  const tasks = readTable_(SHEETS.TASKS, TASK_COLS);
  const idCount = {};
  tasks.forEach(t => { idCount[t.task_id] = (idCount[t.task_id] || 0) + 1; });
  const existing = {};
  readTable_(SHEETS.EMP, CYCLE_COLS).forEach(c => { existing[c.cycle_id] = true; });
  const out = { created: [], invalid: [], superseded: [] };

  tasks.forEach(t => {
    if (!parseBool_(t.active, false)) return;
    const errs = validateTask_(t);
    if (idCount[t.task_id] > 1) errs.push('duplicate task_id');
    if (errs.length) {
      updateRow_(SHEETS.TASKS, TASK_COLS, t._row, { system_note: 'INVALID: ' + errs.join('; ') });
      out.invalid.push(t.task_id);
      return;
    }
    try {
      const id = generateCycleForTask_(t, today, existing, cfg);
      if (id) out.created.push(id);
    } catch (err) {
      updateRow_(SHEETS.TASKS, TASK_COLS, t._row, { system_note: 'ERROR: ' + err.message });
      console.error('Cycle generation failed for ' + t.task_id + ': ' + err.message);
    }
  });
  out.superseded = enforceOpenCycleCap_(cfg.MAX_OPEN_CYCLES_PER_TASK);
  return out;
}

/** Creates the latest due cycle for one task if it does not exist yet. Returns cycle_id or ''. */
function generateCycleForTask_(t, today, existing, cfg) {
  const interval = Number(t.frequency_days);
  const first = normKey_(t.first_due_date);
  let lead = t.open_lead_days === '' || t.open_lead_days === null ? (interval === 1 ? 0 : Math.min(3, interval - 1)) : Number(t.open_lead_days);
  if (!isFinite(lead)) lead = 0;
  lead = Math.max(0, Math.min(lead, interval - 1));
  const last = (t.last_generated_k === '' || t.last_generated_k === null) ? -1 : Number(t.last_generated_k);
  const eligible = k => interval > 1 || isWorkingDay_(addDaysKey_(first, k * interval));

  let k = Math.floor((keyToDays_(today) - keyToDays_(first) + lead) / interval);
  while (k > last && k >= 0 && !eligible(k)) k--;
  if (k < 0 || k <= last) return '';

  let skipped = 0;
  for (let j = Math.max(last + 1, 0); j < k; j++) if (eligible(j)) skipped++;

  const sched = addDaysKey_(first, k * interval);
  const dueKey = interval === 1 ? sched : nextWorkingKey_(sched);
  const dueAt = localToInstant_(dueKey, normTime_(t.due_time) || cfg.DEFAULT_DUE_TIME);
  const cycleId = 'CYC-' + t.task_id + '-' + sched.replace(/-/g, '');
  let created = '';
  if (!existing[cycleId]) {
    appendRow_(SHEETS.EMP, CYCLE_COLS, {
      cycle_id: cycleId, task_id: t.task_id, task_title: t.title, employee_name: t.employee_name,
      employee_email: String(t.employee_email).toLowerCase(), scheduled_due: sched, due_date: dueKey, due_at: dueAt,
      proof_type: t.proof_type, status: STATUS.OPEN, sla_status: SLA.PENDING, mark_complete: false
    });
    existing[cycleId] = true;
    created = cycleId;
  }
  updateRow_(SHEETS.TASKS, TASK_COLS, t._row, {
    last_generated_k: k,
    system_note: skipped > 0 ? 'Skipped ' + skipped + ' earlier occurrence(s) before ' + sched + ' (no backlog created)' : ''
  });
  return created;
}

/** Closes the oldest OPEN cycles of a task beyond the cap as MISSED. Returns closed cycle_ids. */
function enforceOpenCycleCap_(max) {
  const byTask = {};
  readTable_(SHEETS.EMP, CYCLE_COLS).filter(c => c.status === STATUS.OPEN).forEach(c => {
    (byTask[c.task_id] = byTask[c.task_id] || []).push(c);
  });
  const closed = [];
  Object.keys(byTask).forEach(id => {
    const list = byTask[id].sort((a, b) => toDate_(a.due_at) - toDate_(b.due_at));
    while (list.length > max) {
      const c = list.shift();
      updateRow_(SHEETS.EMP, CYCLE_COLS, c._row, {
        status: STATUS.MISSED, sla_status: SLA.MISSED, mark_complete: false,
        message: 'Closed as MISSED: more than ' + max + ' open cycles for this task (backlog cap).'
      });
      closed.push(c.cycle_id);
    }
  });
  return closed;
}
