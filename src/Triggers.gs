/**
 * Triggers.gs — safe, idempotent trigger installation.
 * Running setupTriggers() any number of times leaves exactly ONE trigger per handler.
 */
function setupTriggers() {
  const cfg = getConfig();
  const allowed = [1, 5, 10, 15, 30];
  const minutes = allowed.indexOf(cfg.MONITOR_INTERVAL_MINUTES) >= 0 ? cfg.MONITOR_INTERVAL_MINUTES : 15;
  const log = [];
  log.push(ensureTrigger_(HANDLERS.MONITOR, () => ScriptApp.newTrigger(HANDLERS.MONITOR).timeBased().everyMinutes(minutes).create()));
  log.push(ensureTrigger_(HANDLERS.EDIT, () => ScriptApp.newTrigger(HANDLERS.EDIT).forSpreadsheet(SpreadsheetApp.getActiveSpreadsheet()).onEdit().create()));
  return log.join(' | ');
}

/** Keeps exactly one trigger for `handler`: creates it if missing, deletes extras. */
function ensureTrigger_(handler, createFn) {
  const mine = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === handler);
  mine.slice(1).forEach(t => ScriptApp.deleteTrigger(t));
  if (mine.length) return handler + ': already installed' + (mine.length > 1 ? ' (removed ' + (mine.length - 1) + ' duplicate)' : '');
  createFn();
  return handler + ': created';
}

function countTriggers_(handler) {
  return ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === handler).length;
}

function removeAllTriggers() {
  let n = 0;
  ScriptApp.getProjectTriggers().forEach(t => {
    if ([HANDLERS.MONITOR, HANDLERS.EDIT].indexOf(t.getHandlerFunction()) >= 0) { ScriptApp.deleteTrigger(t); n++; }
  });
  return 'Removed ' + n + ' trigger(s)';
}

function listTriggers() {
  return ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction() + ' [' + t.getEventType() + ']').join(', ') || 'none';
}

/** Installable on-edit handler (checkbox in Employee_Dashboard / Alert_Log). Not named onEdit on purpose. */
function onSheetEdit(e) {
  try {
    if (!e || !e.range) return;
    const sh = e.range.getSheet(), name = sh.getName();
    const r0 = e.range.getRow(), r1 = r0 + e.range.getNumRows() - 1, c0 = e.range.getColumn(), c1 = c0 + e.range.getNumColumns() - 1;
    if (name === SHEETS.EMP) {
      const c = colIdx_(CYCLE_COLS, 'mark_complete');
      if (c < c0 || c > c1) return;
      withLock(() => {
        for (let r = Math.max(r0, 2); r <= r1; r++) processCompletionRow_(r);
        refreshManagerDashboard_();
      });
    } else if (name === SHEETS.ALERTS) {
      const c = colIdx_(ALERT_COLS, 'acknowledged');
      if (c < c0 || c > c1) return;
      withLock(() => {
        for (let r = Math.max(r0, 2); r <= r1; r++) acknowledgeAlertRow_(r);
        refreshManagerDashboard_();
      });
    }
  } catch (err) {
    console.error('onSheetEdit failed: ' + err.message);
  }
}
