/**
 * Setup.gs — creates/formats the tabs and seeds dummy data.
 *   setupProject()   : safe to re-run; creates missing tabs, seeds ONLY if Task_Master is empty.
 *   resetDemoData()  : wipes the data tabs (keeps Config) and re-seeds the 4 sample tasks.
 */
function setupProject() {
  return withLock(() => { setupProject_(); return 'Setup complete'; });
}

function resetDemoData() {
  return withLock(() => { resetDemoData_(); return 'Demo data reset'; });
}

function setupProject_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const defs = [[SHEETS.TASKS, TASK_COLS], [SHEETS.EMP, CYCLE_COLS], [SHEETS.LOG, LOG_COLS],
    [SHEETS.MGR, null], [SHEETS.ALERTS, ALERT_COLS], [SHEETS.CONFIG, null]];
  defs.forEach((d, i) => {
    let sh = ss.getSheetByName(d[0]);
    if (!sh) sh = ss.insertSheet(d[0]);
    if (sh.getMaxRows() < 1000) sh.insertRowsAfter(sh.getMaxRows(), 1000 - sh.getMaxRows());
    if (d[1]) {
      sh.getRange(1, 1, 1, d[1].length).setValues([d[1]]);
      sh.setFrozenRows(1);
    }
    ss.setActiveSheet(sh);
    ss.moveActiveSheet(i + 1);
  });
  seedConfig_();
  clearConfigCache();
  ss.setSpreadsheetTimeZone(getConfig().TIMEZONE);
  formatSheets_();
  const blank = ss.getSheetByName('Sheet1');
  if (blank && ss.getSheets().length > 1 && blank.getLastRow() === 0) ss.deleteSheet(blank);
  if (readTable_(SHEETS.TASKS, TASK_COLS).length === 0) seedDemoData_();
  generateRecurringCycles_();
  runSlaChecks_();
  refreshManagerDashboard_();
  ss.setActiveSheet(ss.getSheetByName(SHEETS.EMP));
}

function resetDemoData_() {
  [[SHEETS.TASKS, TASK_COLS], [SHEETS.EMP, CYCLE_COLS], [SHEETS.LOG, LOG_COLS], [SHEETS.ALERTS, ALERT_COLS]]
    .forEach(d => {
      const sh = getSheet_(d[0]);
      sh.getRange(2, 1, Math.max(sh.getMaxRows() - 1, 1), d[1].length).clearContent();
    });
  seedDemoData_();
  generateRecurringCycles_();
  runSlaChecks_();
  refreshManagerDashboard_();
}

function seedConfig_() {
  const sh = getSheet_(SHEETS.CONFIG);
  sh.getRange(1, 1, 1, 3).setValues([['key', 'value', 'description']]);
  sh.getRange(2, 2, 200, 1).setNumberFormat('@');                 // keep '18:00' / numbers as typed
  const existing = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(r => { existing[String(r[0])] = true; });
  let row = Math.max(sh.getLastRow(), 1) + 1;
  CONFIG_DEFAULTS.forEach(d => {
    if (existing[d[0]]) return;
    sh.getRange(row, 1, 1, 3).setValues([[d[0], d[1], d[2]]]);
    row++;
  });
  sh.setFrozenRows(1);
}

function formatSheets_() {
  const hdr = '#1f3864';
  [[SHEETS.TASKS, TASK_COLS], [SHEETS.EMP, CYCLE_COLS], [SHEETS.LOG, LOG_COLS], [SHEETS.ALERTS, ALERT_COLS]].forEach(d => {
    const sh = getSheet_(d[0]);
    sh.getRange(1, 1, 1, d[1].length).setFontWeight('bold').setBackground(hdr).setFontColor('#ffffff');
    sh.setColumnWidths(1, d[1].length, 130);
  });
  getSheet_(SHEETS.CONFIG).getRange(1, 1, 1, 3).setFontWeight('bold').setBackground(hdr).setFontColor('#ffffff');
  getSheet_(SHEETS.CONFIG).setColumnWidth(1, 240); getSheet_(SHEETS.CONFIG).setColumnWidth(2, 220); getSheet_(SHEETS.CONFIG).setColumnWidth(3, 700);

  const fmtDT = 'yyyy-mm-dd hh:mm:ss';
  const text = (name, cols, names) => names.forEach(n => getSheet_(name).getRange(2, colIdx_(cols, n), 999, 1).setNumberFormat('@'));
  const dt = (name, cols, names) => names.forEach(n => getSheet_(name).getRange(2, colIdx_(cols, n), 999, 1).setNumberFormat(fmtDT));
  const boxes = (name, cols, n) => getSheet_(name).getRange(2, colIdx_(cols, n), 999, 1).insertCheckboxes();

  text(SHEETS.TASKS, TASK_COLS, ['task_id', 'first_due_date', 'due_time']);
  boxes(SHEETS.TASKS, TASK_COLS, 'active');
  getSheet_(SHEETS.TASKS).getRange(2, colIdx_(TASK_COLS, 'proof_type'), 999, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList([PROOF.TICKET, PROOF.CHECKBOX], true).setAllowInvalid(false).build());

  text(SHEETS.EMP, CYCLE_COLS, ['cycle_id', 'scheduled_due', 'due_date', 'ticket_id', 'update_ref']);
  dt(SHEETS.EMP, CYCLE_COLS, ['due_at', 'completed_at']);
  boxes(SHEETS.EMP, CYCLE_COLS, 'mark_complete');
  text(SHEETS.LOG, LOG_COLS, ['due_date', 'ticket_id', 'update_ref']);
  dt(SHEETS.LOG, LOG_COLS, ['completed_at']);
  dt(SHEETS.ALERTS, ALERT_COLS, ['created_at', 'acknowledged_at']);
  boxes(SHEETS.ALERTS, ALERT_COLS, 'acknowledged');

  // Colour the status columns
  const colourRules = (sh, a1) => {
    const rng = sh.getRange(a1);
    const mk = (txt, bg) => SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(txt).setBackground(bg).setRanges([rng]).build();
    sh.setConditionalFormatRules([mk('OVERDUE', '#f9cb9c'), mk('ESCALATED', '#e06666'), mk('COMPLETED', '#b6d7a8'),
      mk('PENDING', '#fff2cc'), mk('MISSED', '#d9d9d9')]);
  };
  colourRules(getSheet_(SHEETS.EMP), 'J2:K1000');
  colourRules(getSheet_(SHEETS.MGR), 'F10:F1000');

  [SHEETS.EMP, SHEETS.ALERTS, SHEETS.LOG].forEach(n => {
    const sh = getSheet_(n);
    if (!sh.getFilter()) sh.getRange(1, 1, 2, sh.getLastColumn() || 1).createFilter();
  });
}

function seedDemoData_() {
  const today = dateKey_(getNow());
  const d = n => addDaysKey_(today, n);
  const sample = [
    ['Daily Operations Update', 'Employee A', 'employee.a@example.invalid', 1, PROOF.CHECKBOX, d(0), '', 0],
    ['Portal Task A', 'Employee B', 'employee.b@example.invalid', 7, PROOF.TICKET, d(3), '', 3],
    ['Portal Task B', 'Employee C', 'employee.c@example.invalid', 15, PROOF.TICKET, d(5), '', 5],
    ['Portal Task C', 'Employee D', 'employee.d@example.invalid', 30, PROOF.TICKET, d(7), '', 7]
  ];
  sample.forEach((s, i) => appendRow_(SHEETS.TASKS, TASK_COLS, {
    task_id: 'TASK-' + ('000' + (i + 1)).slice(-3), title: s[0], employee_name: s[1], employee_email: s[2],
    frequency_days: s[3], proof_type: s[4], first_due_date: s[5], due_time: s[6], open_lead_days: s[7],
    active: true, last_generated_k: '', system_note: ''
  }));
}
