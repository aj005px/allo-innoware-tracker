/**
 * SLA.gs — the monitor (time-driven trigger entry point).
 *   1. generate recurring cycles (idempotent)
 *   2. overdue cycle  -> manager alert (once per cycle)
 *   3. working-hours SLA breached (and not paused by acknowledgement) -> leadership escalation (once per cycle)
 *   4. refresh Manager_Dashboard
 * SLA clock: starts at due_at; counts only WORKING days (Config WORKING_DAYS, TIMEZONE).
 */
function runSlaMonitor() {
  return withLock(() => {
    const gen = generateRecurringCycles_();
    const sla = runSlaChecks_();
    refreshManagerDashboard_();
    const summary = { created: gen.created.length, invalid: gen.invalid.length, missedClosed: gen.superseded.length,
      overdue: sla.overdue, managerAlerts: sla.managerAlerts, escalations: sla.escalations };
    console.log('SLA monitor: ' + JSON.stringify(summary));
    return summary;
  });
}

function runSlaChecks_() {
  const cfg = getConfig(), now = getNow(), graceMs = cfg.MANAGER_ALERT_GRACE_MINUTES * 60000;
  const out = { overdue: 0, managerAlerts: 0, escalations: 0 };
  readTable_(SHEETS.EMP, CYCLE_COLS).filter(c => c.status === STATUS.OPEN).forEach(c => {
    let sla = SLA.PENDING;
    try {
      const dueAt = toDate_(c.due_at);
      if (now.getTime() >= dueAt.getTime() + graceMs) {
        sla = SLA.OVERDUE; out.overdue++;
        const hrs = workingHoursBetween_(dueAt, now);
        const m = buildAlertText_(ALERT_TYPES.MANAGER, c, hrs);
        if (sendAlert_({ type: ALERT_TYPES.MANAGER, cycle: c, recipients: cfg.MANAGER_EMAILS, subject: m.subject, body: m.body }).created) out.managerAlerts++;

        const escExists = !!findAlert_(ALERT_TYPES.LEADERSHIP, c.cycle_id);
        const mgrAlert = findAlert_(ALERT_TYPES.MANAGER, c.cycle_id);
        const acked = !!mgrAlert && parseBool_(mgrAlert.acknowledged, false);
        if (escExists || (hrs >= cfg.ESCALATION_SLA_HOURS && (!acked || cfg.ESCALATE_IF_ACKNOWLEDGED))) {
          const e = buildAlertText_(ALERT_TYPES.LEADERSHIP, c, hrs);
          if (sendAlert_({ type: ALERT_TYPES.LEADERSHIP, cycle: c, recipients: cfg.LEADERSHIP_EMAILS, subject: e.subject, body: e.body }).created && !escExists) out.escalations++;
          sla = SLA.ESCALATED;
        }
      }
    } catch (err) {
      console.error('SLA check failed for ' + c.cycle_id + ': ' + err.message);
    }
    if (c.sla_status !== sla) updateRow_(SHEETS.EMP, CYCLE_COLS, c._row, { sla_status: sla });
  });
  return out;
}
