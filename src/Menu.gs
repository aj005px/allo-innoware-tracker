/** Menu.gs — "ALLO Tracker" custom menu (simple onOpen trigger, no authorization needed to show). */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('ALLO Tracker')
    .addItem('1. Setup / initialize tabs', 'menuSetup')
    .addItem('2. Install triggers (safe to repeat)', 'menuTriggers')
    .addSeparator()
    .addItem('Process ticked completions', 'menuProcess')
    .addItem('Run SLA monitor now', 'menuMonitor')
    .addItem('Refresh dashboards', 'menuRefresh')
    .addSeparator()
    .addItem('Reset demo data (destructive)', 'menuReset')
    .addItem('Run all tests (destructive)', 'menuTests')
    .addToUi();
}

function menuRun_(title, fn) {
  const ui = SpreadsheetApp.getUi();
  try { const r = fn(); ui.alert(title, typeof r === 'string' ? r : JSON.stringify(r, null, 2), ui.ButtonSet.OK); }
  catch (e) { ui.alert(title + ' — ERROR', String(e && e.message || e), ui.ButtonSet.OK); }
}
function menuSetup() { menuRun_('Setup', setupProject); }
function menuTriggers() { menuRun_('Triggers', setupTriggers); }
function menuProcess() { menuRun_('Process completions', processTickedCompletions); }
function menuMonitor() { menuRun_('SLA monitor', runSlaMonitor); }
function menuRefresh() { menuRun_('Dashboards', refreshAllDashboards); }
function menuReset() {
  const ui = SpreadsheetApp.getUi();
  if (ui.alert('Reset demo data', 'This ERASES all tasks, cycles, completions and alerts. Continue?', ui.ButtonSet.YES_NO) === ui.Button.YES) menuRun_('Reset', resetDemoData);
}
function menuTests() {
  const ui = SpreadsheetApp.getUi();
  if (ui.alert('Run tests', 'Tests ERASE and re-seed all data tabs. Continue?', ui.ButtonSet.YES_NO) === ui.Button.YES) menuRun_('Test results', runAllTests);
}
