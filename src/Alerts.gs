/**
 * Alerts.gs — notification delivery, alert logging, de-duplication and acknowledgement.
 * One alert per (alert_type, cycle_id) — enforced via dedupe_key, so monitors can re-run safely.
 */
function alertKey_(type, cycleId) { return type + '|' + cycleId; }

function findAlert_(type, cycleId) {
  const key = alertKey_(type, cycleId);
  return readTable_(SHEETS.ALERTS, ALERT_COLS).find(a => a.dedupe_key === key) || null;
}

/**
 * spec = { type, cycle, recipients, subject, body }
 * TEST_MODE=true  -> delivery 'TEST_LOGGED' (no email)
 * TEST_MODE=false -> GmailApp.sendEmail; delivery 'SENT' or 'FAILED' (FAILED rows are retried next run)
 */
function sendAlert_(spec) {
  const cfg = getConfig(), now = getNow();
  const key = alertKey_(spec.type, spec.cycle.cycle_id);
  const ex = readTable_(SHEETS.ALERTS, ALERT_COLS).find(a => a.dedupe_key === key);
  const retry = ex && (ex.delivery === 'FAILED' || (ex.delivery === 'TEST_LOGGED' && !cfg.TEST_MODE));
  if (ex && !retry) return { created: false, alert_id: ex.alert_id, delivery: ex.delivery };

  const recips = parseEmails_(spec.recipients);
  let delivery, error = '';
  if (cfg.TEST_MODE) {
    delivery = 'TEST_LOGGED';
  } else if (!recips.length || recips.some(r => /\.invalid$/i.test(r))) {
    delivery = 'FAILED';
    error = 'Recipients missing or still placeholders (*.invalid). Configure Config tab.';
  } else {
    try {
      GmailApp.sendEmail(recips.join(','), spec.subject, spec.body, { name: cfg.EMAIL_SENDER_NAME });
      delivery = 'SENT';
    } catch (e) { delivery = 'FAILED'; error = String(e && e.message || e); }
  }
  const body = spec.body + (error ? '\n\n[DELIVERY ERROR] ' + error : '');
  if (ex) {
    updateRow_(SHEETS.ALERTS, ALERT_COLS, ex._row, { recipients: recips.join(', '), subject: spec.subject, delivery: delivery, body: body });
    return { created: delivery !== 'FAILED', alert_id: ex.alert_id, delivery: delivery };
  }
  const id = nextId_(SHEETS.ALERTS, ALERT_COLS, 'alert_id', 'ALR', 6);
  appendRow_(SHEETS.ALERTS, ALERT_COLS, {
    alert_id: id, created_at: now, alert_type: spec.type, cycle_id: spec.cycle.cycle_id, task_id: spec.cycle.task_id,
    recipients: recips.join(', '), subject: spec.subject, delivery: delivery, acknowledged: false,
    dedupe_key: key, body: body
  });
  return { created: true, alert_id: id, delivery: delivery };
}

function buildAlertText_(type, cycle, workingHoursOverdue) {
  const cfg = getConfig();
  const esc = type === ALERT_TYPES.LEADERSHIP;
  const subject = (esc ? '[ESCALATION] ' : '[OVERDUE] ') + cycle.task_title + ' — ' + cycle.employee_name + ' (due ' + cycle.due_date + ')';
  const body = [
    esc ? 'LEADERSHIP ESCALATION: this task is still not completed after the SLA of ' + cfg.ESCALATION_SLA_HOURS + ' working hour(s).'
        : 'MANAGER ALERT: this task is overdue.',
    '', 'Task: ' + cycle.task_title + ' (' + cycle.task_id + ')', 'Cycle: ' + cycle.cycle_id,
    'Employee: ' + cycle.employee_name + ' <' + cycle.employee_email + '>',
    'Due: ' + cycle.due_date + ' ' + Utilities.formatDate(toDate_(cycle.due_at), cfg.TIMEZONE, 'HH:mm') + ' (' + cfg.TIMEZONE + ')',
    'Working hours overdue: ' + (Math.round(workingHoursOverdue * 10) / 10),
    '', esc ? '' : 'Please tick "acknowledged" for this alert in the Alert_Log tab.'
  ].join('\n');
  return { subject: subject, body: body };
}

// ---------- acknowledgement ----------
function acknowledgeAlert(alertId, by) {
  return withLock(() => { const r = acknowledgeAlert_(alertId, by); refreshManagerDashboard_(); return r; });
}

function acknowledgeAlert_(alertId, by) {
  const a = readTable_(SHEETS.ALERTS, ALERT_COLS).find(x => x.alert_id === String(alertId).trim());
  if (!a) return fail_('Unknown alert_id ' + alertId);
  if (parseBool_(a.acknowledged, false) && a.acknowledged_by) return fail_('Already acknowledged by ' + a.acknowledged_by, { duplicate: true });
  updateRow_(SHEETS.ALERTS, ALERT_COLS, a._row, {
    acknowledged: true, acknowledged_by: String(by || activeUserEmail_() || 'unknown'), acknowledged_at: getNow()
  });
  return { ok: true, alert_id: a.alert_id, message: 'Acknowledged' };
}

/** Called by the edit trigger when the 'acknowledged' checkbox in Alert_Log changes. */
function acknowledgeAlertRow_(rowNum) {
  const a = readRow_(SHEETS.ALERTS, ALERT_COLS, rowNum);
  if (!a.alert_id) return;
  if (parseBool_(a.acknowledged, false)) {
    if (!a.acknowledged_by) updateRow_(SHEETS.ALERTS, ALERT_COLS, rowNum, { acknowledged_by: activeUserEmail_() || 'unknown', acknowledged_at: getNow() });
  } else {
    updateRow_(SHEETS.ALERTS, ALERT_COLS, rowNum, { acknowledged_by: '', acknowledged_at: '' });
  }
}
