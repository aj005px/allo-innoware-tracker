/**
 * Tests.gs — end-to-end tests for the 8 assignment requirements.
 *
 * !! DESTRUCTIVE: each test wipes Task_Master / Employee_Dashboard / Completion_Log / Alert_Log and reseeds
 * !! demo data. Run on a COPY of the sheet. Blocked when Config ALLOW_DESTRUCTIVE_TESTS = FALSE.
 *
 * Tests run on a SIMULATED clock (TEST_CLOCK) starting Monday 2026-12-07 and always force TEST_MODE=true,
 * so no email is ever sent. Run runAllTests() from the editor, then read View > Logs / Executions.
 */
const T_BASE = '2026-12-07';   // a Monday
const T_DAILY = 'CYC-TASK-001-20261207';

function T_clock_(key, hhmm) { TEST_CLOCK = localToInstant_(key, hhmm); }
function T_begin_(key, hhmm) {
  TEST_OVERRIDES = { TEST_MODE: true }; clearConfigCache();
  if (!getConfig().ALLOW_DESTRUCTIVE_TESTS) throw new Error('Tests disabled: ALLOW_DESTRUCTIVE_TESTS=FALSE');
  T_clock_(key || T_BASE, hhmm || '09:00');
  resetDemoData();
}
function T_end_() { TEST_CLOCK = null; TEST_OVERRIDES = {}; clearConfigCache(); }
function T_assert_(cond, msg) { if (!cond) throw new Error('ASSERT FAILED: ' + msg); }
function T_eq_(a, b, msg) { T_assert_(a === b, msg + ' (expected ' + b + ', got ' + a + ')'); }
function T_cycles_() { return readTable_(SHEETS.EMP, CYCLE_COLS); }
function T_cycle_(id) { return T_cycles_().find(c => c.cycle_id === id); }
function T_alerts_(type, cid) { return readTable_(SHEETS.ALERTS, ALERT_COLS).filter(a => (!type || a.alert_type === type) && (!cid || a.cycle_id === cid)); }
function T_log_() { return readTable_(SHEETS.LOG, LOG_COLS); }
function T_unique_(list, msg) { T_eq_(new Set(list).size, list.length, msg + ' unique'); }

// ---- 1. Recurrence ----
function test1_Recurrence_() {
  T_begin_();
  T_eq_(T_cycles_().length, 4, 'four cycles seeded');
  ['CYC-TASK-001-20261207', 'CYC-TASK-002-20261210', 'CYC-TASK-003-20261212', 'CYC-TASK-004-20261214']
    .forEach(id => T_assert_(T_cycle_(id), 'exists ' + id));
  T_eq_(T_cycle_('CYC-TASK-003-20261212').due_date, '2026-12-14', 'Sat due date rolls to Monday');
  T_eq_(T_cycle_('CYC-TASK-003-20261212').scheduled_due, '2026-12-12', 'scheduled date kept');

  T_clock_('2026-12-08', '09:00'); generateRecurringCycles();
  T_assert_(T_cycle_('CYC-TASK-001-20261208'), 'daily cycle for Tue created');
  T_clock_('2026-12-08', '10:00');
  T_assert_(completeCycle(T_DAILY, { update_ref: 'MSG-1' }).ok, 'late completion of Mon cycle');
  T_clock_('2026-12-09', '09:00'); generateRecurringCycles();
  const wed = T_cycle_('CYC-TASK-001-20261209');
  T_assert_(wed && wed.due_date === '2026-12-09', 'late completion did not shift schedule (Wed cycle due Wed)');

  T_clock_('2026-12-14', '09:00'); generateRecurringCycles();   // generator "was off" Thu..Sun
  const daily = T_cycles_().filter(c => c.task_id === 'TASK-001').map(c => c.cycle_id);
  T_eq_(daily.length, 4, 'no backlog: only Mon-7, Tue-8, Wed-9, Mon-14 exist');
  ['20261210', '20261211', '20261212', '20261213'].forEach(d => T_assert_(daily.indexOf('CYC-TASK-001-' + d) < 0, 'skipped ' + d));
  T_assert_(T_cycle_('CYC-TASK-002-20261217'), '7-day task next cycle opened on schedule (due 12-17)');
  T_eq_(T_cycle_('CYC-TASK-001-20261208').status, STATUS.MISSED, 'oldest excess open cycle closed as MISSED (cap=2)');
  T_eq_(T_cycles_().filter(c => c.task_id === 'TASK-001' && c.status === STATUS.OPEN).length, 2, 'open daily cycles capped at 2');
  return 'schedule-based recurrence, weekend roll, no backlog, cap OK';
}

// ---- 2. Single-point completion ----
function test2_SinglePointCompletion_() {
  T_begin_(T_BASE, '10:00');
  const id = 'CYC-TASK-002-20261210';
  T_assert_(!completeCycle(id, {}).ok, 'rejected without ticket');
  T_assert_(!completeCycle(id, { ticket_id: '??' }).ok, 'rejected with bad ticket format');
  T_eq_(T_log_().length, 0, 'nothing logged on rejection');
  const r = completeCycle(id, { ticket_id: 'INC-1001' });
  T_assert_(r.ok, 'accepted with valid ticket: ' + r.message);
  const log = T_log_();
  T_eq_(log.length, 1, 'one log row');
  T_eq_(log[0].cycle_id, id, 'log cycle_id'); T_eq_(log[0].ticket_id, 'INC-1001', 'log ticket');
  T_eq_(log[0].employee_email, 'employee.b@example.invalid', 'log employee'); T_assert_(log[0].completed_at, 'log timestamp');
  T_assert_(/^CMP-\d{6}$/.test(log[0].completion_id), 'completion_id format');
  T_eq_(T_cycle_(id).status, STATUS.COMPLETED, 'cycle completed');
  T_assert_(!completeCycle(id, { ticket_id: 'INC-1001' }).ok, 'second completion rejected');
  T_eq_(T_log_().length, 1, 'still one log row');
  return 'ticket validated, logged once, duplicate rejected';
}

// ---- 3. Daily task completion (checkbox + update reference via the real sheet path) ----
function test3_DailyCompletion_() {
  T_begin_(T_BASE, '10:00');
  const row = T_cycle_(T_DAILY)._row;
  const sh = getSheet_(SHEETS.EMP);
  sh.getRange(row, colIdx_(CYCLE_COLS, 'mark_complete')).setValue(true);
  processCompletionRow(row);                                         // what the edit trigger does
  let c = T_cycle_(T_DAILY);
  T_eq_(c.status, STATUS.OPEN, 'checkbox without update ref is rejected');
  T_assert_(c.mark_complete === false, 'checkbox reset');
  sh.getRange(row, colIdx_(CYCLE_COLS, 'update_ref')).setValue('MSG-2026-12-07-A');
  sh.getRange(row, colIdx_(CYCLE_COLS, 'mark_complete')).setValue(true);
  processCompletionRow(row);
  c = T_cycle_(T_DAILY);
  T_eq_(c.status, STATUS.COMPLETED, 'daily task completed with checkbox + reference');
  T_eq_(T_log_()[0].update_ref, 'MSG-2026-12-07-A', 'reference stored in log');
  return 'checkbox + update reference enforced';
}

// ---- 4. Same-day manager alert ----
function test4_SameDayManagerAlert_() {
  T_begin_();
  T_clock_(T_BASE, '17:59'); runSlaMonitor();
  T_eq_(T_alerts_().length, 0, 'no alert before due time');
  T_clock_(T_BASE, '18:01'); runSlaMonitor();
  const a = T_alerts_(ALERT_TYPES.MANAGER, T_DAILY);
  T_eq_(a.length, 1, 'manager alert raised');
  T_eq_(dateKey_(toDate_(a[0].created_at)), T_BASE, 'alert raised on the SAME day as the due date');
  T_eq_(a[0].delivery, 'TEST_LOGGED', 'logged, not sent (TEST_MODE)');
  T_eq_(T_alerts_().length, 1, 'only the overdue cycle alerted');
  runSlaMonitor(); runSlaMonitor();
  T_eq_(T_alerts_(ALERT_TYPES.MANAGER, T_DAILY).length, 1, 're-running the monitor does not re-alert');
  T_eq_(T_cycle_(T_DAILY).sla_status, SLA.OVERDUE, 'sla_status OVERDUE');
  return 'alert at due+0 min, same day, once';
}

// ---- 5. Manager acknowledgement ----
function test5_ManagerAcknowledgement_() {
  T_begin_(); T_clock_(T_BASE, '18:01'); runSlaMonitor();
  const a = T_alerts_(ALERT_TYPES.MANAGER, T_DAILY)[0];
  T_assert_(!parseBool_(a.acknowledged, false), 'initially unacknowledged');
  T_eq_(computeSummary_().summary.unackedAlerts, 1, 'dashboard counts 1 unacknowledged');
  const r = acknowledgeAlert(a.alert_id, 'manager.test@example.invalid');
  T_assert_(r.ok, 'ack ok');
  const b = T_alerts_(ALERT_TYPES.MANAGER, T_DAILY)[0];
  T_assert_(parseBool_(b.acknowledged, false), 'acknowledged flag'); T_eq_(b.acknowledged_by, 'manager.test@example.invalid', 'who');
  T_assert_(b.acknowledged_at, 'when');
  T_assert_(!acknowledgeAlert(a.alert_id, 'someone.else@example.invalid').ok, 'second ack is a no-op');
  T_eq_(T_alerts_(ALERT_TYPES.MANAGER, T_DAILY)[0].acknowledged_by, 'manager.test@example.invalid', 'original ack preserved');
  T_eq_(computeSummary_().summary.unackedAlerts, 0, 'dashboard counts 0 unacknowledged');
  return 'ack recorded once with user + time';
}

// ---- 6. Leadership escalation ----
function test6_LeadershipEscalation_() {
  T_begin_(); T_clock_(T_BASE, '18:01'); runSlaMonitor();
  T_clock_('2026-12-08', '17:00'); runSlaMonitor();
  T_eq_(T_alerts_(ALERT_TYPES.LEADERSHIP).length, 0, 'no escalation at 23 working hours');
  T_clock_('2026-12-08', '18:05'); runSlaMonitor();
  const esc = T_alerts_(ALERT_TYPES.LEADERSHIP);
  T_eq_(esc.length, 1, 'one escalation'); T_eq_(esc[0].cycle_id, T_DAILY, 'for the Monday cycle');
  T_assert_(String(esc[0].recipients).indexOf('leadership@example.invalid') >= 0, 'to leadership recipients');
  T_eq_(T_cycle_(T_DAILY).sla_status, SLA.ESCALATED, 'sla_status ESCALATED');
  runSlaMonitor(); T_eq_(T_alerts_(ALERT_TYPES.LEADERSHIP).length, 1, 'escalated only once');

  // acknowledgement pauses escalation (default) unless ESCALATE_IF_ACKNOWLEDGED
  T_begin_(); T_clock_(T_BASE, '18:01'); runSlaMonitor();
  acknowledgeAlert(T_alerts_(ALERT_TYPES.MANAGER, T_DAILY)[0].alert_id, 'manager.test@example.invalid');
  T_clock_('2026-12-08', '18:05'); runSlaMonitor();
  T_eq_(T_alerts_(ALERT_TYPES.LEADERSHIP, T_DAILY).length, 0, 'acknowledged alert pauses escalation');
  setTestOverride_('ESCALATE_IF_ACKNOWLEDGED', true); runSlaMonitor();
  T_eq_(T_alerts_(ALERT_TYPES.LEADERSHIP, T_DAILY).length, 1, 'escalates when ESCALATE_IF_ACKNOWLEDGED=TRUE');
  return 'escalates after 24 working hours, once, ack pauses it';
}

// ---- 7. SLA timing (working-day aware, configurable) ----
function test7_SlaTiming_() {
  T_begin_(T_BASE, '09:00');
  const h = (a, ah, b, bh) => workingHoursBetween_(localToInstant_(a, ah), localToInstant_(b, bh));
  T_eq_(h('2026-12-07', '09:00', '2026-12-07', '17:00'), 8, 'same-day hours');
  T_eq_(h('2026-12-07', '18:00', '2026-12-08', '18:00'), 24, 'Mon->Tue 24h');
  T_eq_(h('2026-12-11', '18:00', '2026-12-14', '18:00'), 24, 'Fri 18:00 -> Mon 18:00 = 24 working hours (weekend excluded)');
  T_eq_(h('2026-12-12', '10:00', '2026-12-13', '10:00'), 0, 'weekend counts 0');

  T_begin_('2026-12-11', '09:00');                                   // Friday
  const fri = 'CYC-TASK-001-20261211';
  T_clock_('2026-12-11', '18:05'); runSlaMonitor();
  T_eq_(T_alerts_(ALERT_TYPES.MANAGER, fri).length, 1, 'Friday overdue alerted same day');
  T_clock_('2026-12-13', '12:00'); runSlaMonitor();
  T_eq_(T_alerts_(ALERT_TYPES.LEADERSHIP, fri).length, 0, 'no escalation over the weekend');
  T_clock_('2026-12-14', '17:59'); runSlaMonitor();
  T_eq_(T_alerts_(ALERT_TYPES.LEADERSHIP, fri).length, 0, 'not yet at 23.98 working hours');
  T_clock_('2026-12-14', '18:01'); runSlaMonitor();
  T_eq_(T_alerts_(ALERT_TYPES.LEADERSHIP, fri).length, 1, 'escalated Monday 18:01');

  T_begin_(); setTestOverride_('ESCALATION_SLA_HOURS', 2); setTestOverride_('MANAGER_ALERT_GRACE_MINUTES', 30);
  T_clock_(T_BASE, '18:20'); runSlaMonitor(); T_eq_(T_alerts_().length, 0, 'grace period respected');
  T_clock_(T_BASE, '18:31'); runSlaMonitor(); T_eq_(T_alerts_(ALERT_TYPES.MANAGER, T_DAILY).length, 1, 'alert after grace');
  T_clock_(T_BASE, '20:01'); runSlaMonitor(); T_eq_(T_alerts_(ALERT_TYPES.LEADERSHIP, T_DAILY).length, 1, 'configurable 2h SLA escalates');
  return 'working-hour maths, weekend skip, configurable SLA/grace OK';
}

// ---- 8. Duplicate prevention / idempotency ----
function test8_DuplicatePrevention_() {
  T_begin_();
  for (let i = 0; i < 3; i++) generateRecurringCycles();
  T_eq_(T_cycles_().length, 4, 'regeneration creates nothing new');
  T_clock_(T_BASE, '18:30'); for (let i = 0; i < 3; i++) runSlaMonitor();
  T_eq_(T_alerts_().length, 1, 'repeated monitor runs create one alert');
  completeCycle('CYC-TASK-003-20261212', { ticket_id: 'REQ-77' });
  T_assert_(!completeCycle('CYC-TASK-003-20261212', { ticket_id: 'REQ-77' }).ok, 'double completion blocked');
  T_eq_(T_log_().length, 1, 'single completion row');
  const t1 = assignTask({ title: 'Extra Task', employee_name: 'Employee E', employee_email: 'employee.e@example.invalid', frequency_days: 7 });
  const t2 = assignTask({ title: 'Extra Task', employee_name: 'Employee E', employee_email: 'employee.e@example.invalid', frequency_days: 7 });
  T_assert_(t1.created && !t2.created && t1.task_id === t2.task_id, 'assigning the same task twice is idempotent');
  T_unique_(readTable_(SHEETS.TASKS, TASK_COLS).map(r => r.task_id), 'task_id');
  T_unique_(T_cycles_().map(c => c.cycle_id), 'cycle_id');
  T_unique_(T_log_().map(c => c.completion_id), 'completion_id');
  T_unique_(T_alerts_().map(c => c.alert_id), 'alert_id');
  setupTriggers(); setupTriggers();
  T_eq_(countTriggers_(HANDLERS.MONITOR), 1, 'exactly one monitor trigger');
  T_eq_(countTriggers_(HANDLERS.EDIT), 1, 'exactly one edit trigger');
  return 'cycles, alerts, completions, tasks, triggers all de-duplicated';
}

// ---- runner ----
function runAllTests() {
  const tests = [['1 Recurrence', test1_Recurrence_], ['2 Single-point completion', test2_SinglePointCompletion_],
    ['3 Daily task completion', test3_DailyCompletion_], ['4 Same-day manager alert', test4_SameDayManagerAlert_],
    ['5 Manager acknowledgement', test5_ManagerAcknowledgement_], ['6 Leadership escalation', test6_LeadershipEscalation_],
    ['7 SLA timing', test7_SlaTiming_], ['8 Duplicate prevention', test8_DuplicatePrevention_]];
  const results = [];
  try {
    tests.forEach(t => {
      try { results.push('PASS  ' + t[0] + ' — ' + t[1]()); }
      catch (e) { results.push('FAIL  ' + t[0] + ' — ' + (e && e.message || e)); }
    });
  } finally {
    T_end_();
    try { resetDemoData(); } catch (e) { results.push('WARN  could not restore demo data: ' + e.message); }
  }
  const text = results.join('\n');
  console.log(text);
  return text;
}
function testRecurrence() { return T_single_(test1_Recurrence_); }
function testSinglePointCompletion() { return T_single_(test2_SinglePointCompletion_); }
function testDailyCompletion() { return T_single_(test3_DailyCompletion_); }
function testSameDayManagerAlert() { return T_single_(test4_SameDayManagerAlert_); }
function testManagerAcknowledgement() { return T_single_(test5_ManagerAcknowledgement_); }
function testLeadershipEscalation() { return T_single_(test6_LeadershipEscalation_); }
function testSlaTiming() { return T_single_(test7_SlaTiming_); }
function testDuplicatePrevention() { return T_single_(test8_DuplicatePrevention_); }
function T_single_(fn) {
  try { const r = 'PASS ' + fn(); console.log(r); return r; }
  catch (e) { console.error('FAIL ' + e.message); throw e; }
  finally { T_end_(); try { resetDemoData(); } catch (e) { /* ignore */ } }
}
