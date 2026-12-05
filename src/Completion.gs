/**
 * Completion.gs — single-point completion with validation.
 * The ONLY place a cycle becomes COMPLETED is completeCycle_(). It is reached from:
 *   - ticking "mark_complete" on Employee_Dashboard (installable edit trigger -> onSheetEdit)
 *   - menu "Process ticked completions"
 *   - completeCycle(cycleId, {ticket_id, update_ref}) API (used by tests)
 */
function completeCycle(cycleId, input) {
  return withLock(() => { const r = completeCycle_(cycleId, input || {}); refreshManagerDashboard_(); return r; });
}

function fail_(message, extra) { return Object.assign({ ok: false, message: message }, extra || {}); }

function activeUserEmail_() {
  try { return String(Session.getActiveUser().getEmail() || '').toLowerCase(); } catch (e) { return ''; }
}

function completeCycle_(cycleId, input) {
  const cfg = getConfig(), now = getNow();
  cycleId = String(cycleId || '').trim();
  if (!cycleId) return fail_('cycle_id is required');
  const cycle = readTable_(SHEETS.EMP, CYCLE_COLS).find(c => c.cycle_id === cycleId);
  if (!cycle) return fail_('Unknown cycle_id ' + cycleId);

  // Duplicate / idempotency guard (also heals a half-written completion)
  const prior = readTable_(SHEETS.LOG, LOG_COLS).find(l => l.cycle_id === cycleId);
  if (prior) {
    if (cycle.status === STATUS.OPEN) {
      updateRow_(SHEETS.EMP, CYCLE_COLS, cycle._row, { status: STATUS.COMPLETED, sla_status: SLA.COMPLETED,
        mark_complete: true, completion_id: prior.completion_id, completed_at: prior.completed_at, message: 'Repaired from Completion_Log' });
    }
    return fail_('Duplicate: cycle already completed (' + prior.completion_id + ')', { duplicate: true });
  }
  if (cycle.status === STATUS.COMPLETED) return fail_('Duplicate: cycle already completed', { duplicate: true });
  if (cycle.status !== STATUS.OPEN) return fail_('Cycle is ' + cycle.status + ' and cannot be completed');

  const ticket = String(input.ticket_id === undefined ? cycle.ticket_id : input.ticket_id).trim();
  const ref = String(input.update_ref === undefined ? cycle.update_ref : input.update_ref).trim();
  if (cycle.proof_type === PROOF.TICKET) {
    if (!ticket) return fail_('Ticket ID is required for this portal task');
    if (!new RegExp(cfg.TICKET_ID_PATTERN).test(ticket)) return fail_('Ticket ID "' + ticket + '" has an invalid format');
  } else if (cfg.REQUIRE_UPDATE_REF_FOR_DAILY && !ref) {
    return fail_('An update/message reference is required for this daily task');
  }

  const user = activeUserEmail_();
  if (cfg.ENFORCE_OWNER_CHECK && user && user !== String(cycle.employee_email).toLowerCase() &&
      parseEmails_(cfg.MANAGER_EMAILS).map(e => e.toLowerCase()).indexOf(user) < 0) {
    return fail_('Only ' + cycle.employee_email + ' (or a manager) can complete this cycle');
  }
  const by = String(input.completed_by || user || cycle.employee_email);
  const completionId = nextId_(SHEETS.LOG, LOG_COLS, 'completion_id', 'CMP', 6);
  const dueAt = toDate_(cycle.due_at);

  appendRow_(SHEETS.LOG, LOG_COLS, {
    completion_id: completionId, cycle_id: cycle.cycle_id, task_id: cycle.task_id, task_title: cycle.task_title,
    employee_name: cycle.employee_name, employee_email: cycle.employee_email, completed_by: by, completed_at: now,
    due_date: cycle.due_date, on_time: now.getTime() <= dueAt.getTime() ? 'YES' : 'NO',
    proof_type: cycle.proof_type, ticket_id: ticket, update_ref: ref
  });
  updateRow_(SHEETS.EMP, CYCLE_COLS, cycle._row, {
    status: STATUS.COMPLETED, sla_status: SLA.COMPLETED, ticket_id: ticket, update_ref: ref, mark_complete: true,
    message: '✔ Completed by ' + by, completed_at: now, completion_id: completionId
  });
  return { ok: true, completion_id: completionId, cycle_id: cycle.cycle_id, message: 'Completed' };
}

/** Processes one row whose checkbox was ticked. Rejects (and un-ticks) when validation fails. */
function processCompletionRow_(rowNum) {
  const row = readRow_(SHEETS.EMP, CYCLE_COLS, rowNum);
  if (!row.cycle_id || !parseBool_(row.mark_complete, false)) return { ok: false, message: 'nothing to do' };
  if (row.status === STATUS.COMPLETED) return { ok: true, message: 'already completed' };
  const res = completeCycle_(row.cycle_id, { ticket_id: row.ticket_id, update_ref: row.update_ref });
  if (!res.ok) updateRow_(SHEETS.EMP, CYCLE_COLS, rowNum, { mark_complete: false, message: '✖ ' + res.message });
  return res;
}

function processCompletionRow(rowNum) {
  return withLock(() => { const r = processCompletionRow_(rowNum); refreshManagerDashboard_(); return r; });
}

/** Menu / safety net: process every OPEN row whose checkbox is ticked. */
function processTickedCompletions() {
  return withLock(() => {
    const res = readTable_(SHEETS.EMP, CYCLE_COLS)
      .filter(c => c.status === STATUS.OPEN && parseBool_(c.mark_complete, false))
      .map(c => processCompletionRow_(c._row));
    refreshManagerDashboard_();
    return { processed: res.length, completed: res.filter(r => r.ok).length };
  });
}
