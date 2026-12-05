// In-memory mock of the Apps Script services used by the project. NOT real Apps Script.
// Usage: node harness/mock-run.js
const fs = require('fs'), path = require('path'), vm = require('vm');

const chain = () => { const f = function () { return p; }; const p = new Proxy(f, { get: (t, k) => (k === 'then' ? undefined : p), apply: () => p }); return p; };

function fmt(date, tz, pattern) {
  const parts = {};
  new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(date).forEach(x => { parts[x.type] = x.value; });
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offMin = Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60000);
  const z = (offMin < 0 ? '-' : '+') + ('0' + Math.floor(Math.abs(offMin) / 60)).slice(-2) + ('0' + (Math.abs(offMin) % 60)).slice(-2);
  return pattern.replace('yyyy', parts.year).replace('MM', parts.month).replace('dd', parts.day)
    .replace('HH', parts.hour).replace('mm', parts.minute).replace('ss', parts.second).replace('Z', z);
}

class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() { const o = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) { const v = this.sh.cells[(this.r + i) + ',' + (this.c + j)]; row.push(v === undefined ? '' : v); } o.push(row); } return o; }
  setValues(v) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sh.cells[(this.r + i) + ',' + (this.c + j)] = v[i][j]; return this; }
  getValue() { return this.getValues()[0][0]; }
  setValue(v) { this.sh.cells[this.r + ',' + this.c] = v; return this; }
  clearContent() { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) delete this.sh.cells[(this.r + i) + ',' + (this.c + j)]; return this; }
  getSheet() { return this.sh; } getRow() { return this.r; } getColumn() { return this.c; }
  getNumRows() { return this.nr; } getNumColumns() { return this.nc; }
  insertCheckboxes() { return this; }
  setNumberFormat() { return this; } setFontWeight() { return this; } setBackground() { return this; } setFontColor() { return this; }
  setFontSize() { return this; } setHorizontalAlignment() { return this; } setDataValidation() { return this; } createFilter() { return this; }
}
class Sheet {
  constructor(name) { this.name = name; this.cells = {}; this.maxRows = 1000; }
  getName() { return this.name; }
  getRange(r, c, nr, nc) {
    if (typeof r === 'string') { const m = /^([A-Z])(\d+)(?::([A-Z])(\d+))?$/.exec(r); const c1 = m[1].charCodeAt(0) - 64, r1 = +m[2]; return new Range(this, r1, c1, m[4] ? +m[4] - r1 + 1 : 1, m[3] ? m[3].charCodeAt(0) - 64 - c1 + 1 : 1); }
    return new Range(this, r, c, nr || 1, nc || 1);
  }
  getLastRow() { let m = 0; for (const k in this.cells) { const v = this.cells[k]; if (v !== '' && v !== false) m = Math.max(m, +k.split(',')[0]); } return m; }
  getLastColumn() { let m = 0; for (const k in this.cells) m = Math.max(m, +k.split(',')[1]); return m; }
  getMaxRows() { return this.maxRows; } insertRowsAfter(_, n) { this.maxRows += n; }
  getFilter() { return {}; } setFrozenRows() {} setColumnWidth() {} setColumnWidths() {} setConditionalFormatRules() {} clearContents() { this.cells = {}; }
}
const sheets = [new Sheet('Sheet1')];
const ss = {
  getSheetByName: n => sheets.find(s => s.name === n) || null, insertSheet: n => { const s = new Sheet(n); sheets.push(s); return s; },
  getSheets: () => sheets, deleteSheet: s => sheets.splice(sheets.indexOf(s), 1), setActiveSheet() {}, moveActiveSheet() {}, setSpreadsheetTimeZone() {}
};
const triggers = [];
const mkTrigger = h => { const t = { h, getHandlerFunction: () => h, getEventType: () => 'X' }; const b = { timeBased: () => b, everyMinutes: () => b, forSpreadsheet: () => b, onEdit: () => b, create: () => { triggers.push(t); return t; } }; return b; };
const sent = [];
const ctx = {
  console, Set, Date, Math, JSON, Object, Error, RegExp, Number, String, Array, isFinite, parseInt,
  SpreadsheetApp: { getActiveSpreadsheet: () => ss, newDataValidation: chain, newConditionalFormatRule: chain, getUi: chain },
  Utilities: { formatDate: fmt },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  ScriptApp: { getProjectTriggers: () => triggers.slice(), deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1), newTrigger: mkTrigger },
  GmailApp: { sendEmail: (...a) => sent.push(a) },
  Session: { getActiveUser: () => ({ getEmail: () => 'tester@example.invalid' }) }
};
vm.createContext(ctx);
const dir = path.join(__dirname, '..', 'src');
const code = fs.readdirSync(dir).filter(f => f.endsWith('.gs')).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
vm.runInContext(code, ctx, { filename: 'allo-project.gs' });
vm.runInContext('setupProject();', ctx);
console.log('setupProject OK. Tabs:', sheets.map(s => s.name).join(', '));
console.log('Cycles after setup:', vm.runInContext('readTable_(SHEETS.EMP, CYCLE_COLS).length', ctx));
const out = vm.runInContext('runAllTests()', ctx);
console.log('\n' + out);
console.log('\nEmails actually sent via GmailApp mock:', sent.length);
process.exit(/FAIL|WARN/.test(out) ? 1 : 0);
