/**
 * Utils.gs — config access, clock, calendar maths, sheet I/O helpers, locking.
 * Dates are handled as 'yyyy-MM-dd' keys (pure calendar maths, timezone independent).
 * Instants (due_at, completed_at...) are real Date objects.
 */
let _cfgCache = null;
let TEST_CLOCK = null;       // Date | null — simulated "now" (tests only)
let TEST_OVERRIDES = {};     // config overrides (tests only)

function clearConfigCache() { _cfgCache = null; }
function setTestOverride_(key, value) { TEST_OVERRIDES[key] = value; clearConfigCache(); }

function getConfig() {
  if (_cfgCache) return _cfgCache;
  const cfg = {};
  CONFIG_DEFAULTS.forEach(d => { cfg[d[0]] = d[1]; });
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.CONFIG);
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(r => {
      const k = String(r[0]).trim();
      if (k && Object.prototype.hasOwnProperty.call(cfg, k) && r[1] !== '' && r[1] !== null) cfg[k] = r[1];
    });
  }
  Object.keys(TEST_OVERRIDES).forEach(k => { cfg[k] = TEST_OVERRIDES[k]; });
  CONFIG_DEFAULTS.forEach(d => {
    const k = d[0], def = d[1];
    if (typeof def === 'boolean') cfg[k] = parseBool_(cfg[k], def);
    else if (typeof def === 'number') { const n = Number(cfg[k]); cfg[k] = isFinite(n) ? n : def; }
    else if (cfg[k] instanceof Date) cfg[k] = Utilities.formatDate(cfg[k], 'UTC', 'HH:mm');
    else cfg[k] = String(cfg[k]).trim();
  });
  _cfgCache = cfg;
  return cfg;
}

function getNow() { return TEST_CLOCK ? new Date(TEST_CLOCK.getTime()) : new Date(); }
function tz_() { return getConfig().TIMEZONE; }
function pad2_(n) { return (n < 10 ? '0' : '') + n; }
function parseBool_(v, dflt) {
  if (typeof v === 'boolean') return v;
  if (v === '' || v === null || v === undefined) return !!dflt;
  return /^(true|yes|y|1)$/i.test(String(v).trim());
}
function parseEmails_(s) {
  return String(s || '').split(/[,;\s]+/).map(x => x.trim()).filter(x => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
}
function toDate_(v) { return v instanceof Date ? v : new Date(v); }

// ---------- calendar maths ----------
const DOW_ = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function dateKey_(d) { return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd'); }
function normKey_(v) {
  if (v instanceof Date) return dateKey_(v);
  const s = String(v === null || v === undefined ? '' : v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  throw new Error('Invalid date (expected yyyy-MM-dd): "' + s + '"');
}
function normTime_(v) {
  if (v === '' || v === null || v === undefined) return '';
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'HH:mm');
  const m = String(v).trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error('Invalid time (expected HH:mm): "' + v + '"');
  return pad2_(+m[1]) + ':' + m[2];
}
function keyToDays_(key) { const p = key.split('-').map(Number); return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000); }
function daysToKey_(n) { const d = new Date(n * 86400000); return d.getUTCFullYear() + '-' + pad2_(d.getUTCMonth() + 1) + '-' + pad2_(d.getUTCDate()); }
function addDaysKey_(key, n) { return daysToKey_(keyToDays_(key) + n); }
function weekdayOfKey_(key) { return new Date(keyToDays_(key) * 86400000).getUTCDay(); }
function workingDays_() {
  const list = getConfig().WORKING_DAYS.split(',').map(s => s.trim().slice(0, 3)).filter(s => DOW_.indexOf(s) >= 0);
  return list.length ? list : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
}
function isWorkingDay_(key) { return workingDays_().indexOf(DOW_[weekdayOfKey_(key)]) >= 0; }
function nextWorkingKey_(key) { let k = key, i = 0; while (!isWorkingDay_(k) && i < 14) { k = addDaysKey_(k, 1); i++; } return k; }

function tzOffsetMs_(ms) {
  const z = Utilities.formatDate(new Date(ms), tz_(), 'Z');       // e.g. +0530
  const sign = z.charAt(0) === '-' ? -1 : 1;
  return sign * (parseInt(z.substr(1, 2), 10) * 60 + parseInt(z.substr(3, 2), 10)) * 60000;
}
/** Local wall-clock (date key + 'HH:mm') -> absolute instant. */
function localToInstant_(key, hhmm) {
  const p = key.split('-').map(Number), t = (hhmm || '00:00').split(':').map(Number);
  const guess = Date.UTC(p[0], p[1] - 1, p[2], t[0], t[1] || 0);
  let off = tzOffsetMs_(guess - tzOffsetMs_(guess));
  return new Date(guess - off);
}

/** Hours between two instants that fall on WORKING days (local calendar days). */
function workingHoursBetween_(from, to) {
  if (to.getTime() <= from.getTime()) return 0;
  let total = 0, k = dateKey_(from);
  const endKey = dateKey_(to);
  for (let guard = 0; guard < 4000 && keyToDays_(k) <= keyToDays_(endKey); guard++) {
    if (isWorkingDay_(k)) {
      const s = Math.max(from.getTime(), localToInstant_(k, '00:00').getTime());
      const e = Math.min(to.getTime(), localToInstant_(addDaysKey_(k, 1), '00:00').getTime());
      if (e > s) total += (e - s) / 3600000;
    }
    k = addDaysKey_(k, 1);
  }
  return Math.round(total * 10000) / 10000;
}

// ---------- locking ----------
function withLock(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Another operation is running (could not get lock in 30s). Try again.');
  try { return fn(); } finally { lock.releaseLock(); }
}

// ---------- sheet I/O ----------
function getSheet_(name) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw new Error('Missing sheet "' + name + '". Run setupProject() first.');
  return sh;
}
function isBlankRow_(vals) { return !vals.some(v => v !== '' && v !== false && v !== null); }

function readTable_(name, cols) {
  const sh = getSheet_(name), last = sh.getLastRow();
  if (last < 2) return [];
  const out = [];
  sh.getRange(2, 1, last - 1, cols.length).getValues().forEach((vals, i) => {
    if (isBlankRow_(vals)) return;
    const o = { _row: i + 2 };
    cols.forEach((c, j) => { o[c] = vals[j]; });
    out.push(o);
  });
  return out;
}
function readRow_(name, cols, rowNum) {
  const vals = getSheet_(name).getRange(rowNum, 1, 1, cols.length).getValues()[0];
  const o = { _row: rowNum };
  cols.forEach((c, j) => { o[c] = vals[j]; });
  return o;
}
function updateRow_(name, cols, rowNum, patch) {
  const range = getSheet_(name).getRange(rowNum, 1, 1, cols.length);
  const vals = range.getValues()[0];
  Object.keys(patch).forEach(k => {
    const i = cols.indexOf(k);
    if (i < 0) throw new Error('Unknown column ' + k);
    vals[i] = patch[k];
  });
  range.setValues([vals]);
}
function appendRow_(name, cols, obj) {
  const sh = getSheet_(name);
  const row = Math.max(sh.getLastRow(), 1) + 1;
  if (row > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 200);
  sh.getRange(row, 1, 1, cols.length).setValues([cols.map(c => (obj[c] === undefined || obj[c] === null ? '' : obj[c]))]);
  return row;
}
/** Next sequential id such as CMP-000007, derived from existing ids (no counters to drift). Call under lock. */
function nextId_(name, cols, idCol, prefix, width) {
  let max = 0;
  const re = new RegExp('^' + prefix + '-(\\d+)$');
  readTable_(name, cols).forEach(r => { const m = re.exec(String(r[idCol])); if (m) max = Math.max(max, parseInt(m[1], 10)); });
  return prefix + '-' + ('000000000' + (max + 1)).slice(-width);
}
function colIdx_(cols, name) { return cols.indexOf(name) + 1; }
