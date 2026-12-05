/**
 * Dashboard.gs — Manager_Dashboard (read-only view, fully rebuilt on each refresh).
 * Status is computed live: PENDING / OVERDUE / ESCALATED / COMPLETED / MISSED.
 */
function refreshAllDashboards() {
  return withLock(() => { refreshManagerDashboard_(); return 'Dashboards refreshed'; });
}

function computeSummary_() {
  const now = getNow(), cfg = getConfig(), today = dateKey_(now);
  const cycles = readTable_(SHEETS.EMP, CYCLE_COLS), alerts = readTable_(SHEETS.ALERTS, ALERT_COLS);
  const escSet = {}, mgrAlert = {};
  alerts.forEach(a => {
    if (a.alert_type === ALERT_TYPES.LEADERSHIP) escSet[a.cycle_id] = a;
    if (a.alert_type === ALERT_TYPES.MANAGER) mgrAlert[a.cycle_id] = a;
  });
  const graceMs = cfg.MANAGER_ALERT_GRACE_MINUTES * 60000;
  const items = cycles.map(c => {
    let st = c.status;
    let hrs = 0;
    if (c.status === STATUS.OPEN) {
      const dueAt = toDate_(c.due_at);
      st = escSet[c.cycle_id] ? SLA.ESCALATED : (now.getTime() >= dueAt.getTime() + graceMs ? SLA.OVERDUE : SLA.PENDING);
      hrs = workingHoursBetween_(dueAt, now);
    }
    return { c: c, status: st, hours: hrs, mgr: mgrAlert[c.cycle_id], esc: escSet[c.cycle_id] };
  });
  const count = s => items.filter(i => i.status === s).length;
  const s = {
    asOf: now, pending: count(SLA.PENDING), overdue: count(SLA.OVERDUE), escalated: count(SLA.ESCALATED),
    completed: count(STATUS.COMPLETED), missed: count(STATUS.MISSED),
    completedToday: cycles.filter(c => c.status === STATUS.COMPLETED && c.completed_at && dateKey_(toDate_(c.completed_at)) === today).length,
    unackedAlerts: alerts.filter(a => !parseBool_(a.acknowledged, false)).length
  };
  return { summary: s, items: items };
}

function refreshManagerDashboard_() {
  const cfg = getConfig(), sh = getSheet_(SHEETS.MGR);
  const data = computeSummary_(), s = data.summary;
  sh.clearContents();
  sh.getRange('A1').setValue('ALLO INNOWARE — Manager Dashboard').setFontWeight('bold').setFontSize(14);
  sh.getRange('A2').setValue('Refreshed ' + Utilities.formatDate(s.asOf, cfg.TIMEZONE, 'yyyy-MM-dd HH:mm:ss') + ' (' + cfg.TIMEZONE + ')  |  TEST_MODE=' +
    (cfg.TEST_MODE ? 'ON (no emails sent)' : 'OFF (emails live)') + '  |  Acknowledge alerts in the Alert_Log tab.');
  const labels = ['Pending', 'Overdue', 'Escalated', 'Completed (all)', 'Completed today', 'Missed', 'Unacknowledged alerts'];
  const values = [s.pending, s.overdue, s.escalated, s.completed, s.completedToday, s.missed, s.unackedAlerts];
  sh.getRange(4, 1, 1, labels.length).setValues([labels]).setFontWeight('bold').setBackground('#d9e2f3');
  sh.getRange(5, 1, 1, values.length).setValues([values]).setFontSize(16).setHorizontalAlignment('center');
  const header = ['cycle_id', 'task', 'employee', 'due_date', 'due_at', 'status', 'working_hrs_overdue',
    'manager_alert', 'manager_ack', 'leadership_escalation', 'completed_at'];
  sh.getRange(9, 1, 1, header.length).setValues([header]).setFontWeight('bold').setBackground('#1f3864').setFontColor('#ffffff');
  const order = { ESCALATED: 0, OVERDUE: 1, PENDING: 2, MISSED: 3, COMPLETED: 4 };
  const rows = data.items
    .sort((a, b) => (order[a.status] - order[b.status]) || (toDate_(a.c.due_at) - toDate_(b.c.due_at)))
    .slice(0, 500)
    .map(i => [i.c.cycle_id, i.c.task_title, i.c.employee_name, i.c.due_date, toDate_(i.c.due_at), i.status,
      Math.round(i.hours * 10) / 10, i.mgr ? i.mgr.delivery : '—', i.mgr ? (parseBool_(i.mgr.acknowledged, false) ? 'YES' : 'NO') : '—',
      i.esc ? i.esc.delivery : '—', i.c.completed_at || '']);
  if (rows.length) {
    sh.getRange(10, 1, rows.length, header.length).setValues(rows);
    sh.getRange(10, 5, rows.length, 1).setNumberFormat('yyyy-mm-dd hh:mm');
    sh.getRange(10, 11, rows.length, 1).setNumberFormat('yyyy-mm-dd hh:mm');
  }
  sh.setColumnWidths(1, header.length, 150);
  return s;
}
