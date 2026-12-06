import { categories, transactionSources, currencies, monthPattern, defaultPriorities, decimalPlaces, minorUnits, validateMonth, summarize, recommend } from '/budget.js';
import * as googleConfig from '/config.js';
import { authorizeGoogle, createGoogleDrive, loadGoogleProvider, rememberGoogle, restoreGoogle, signOutGoogle } from '/google.js';
import { loadReport, monthlyRevision, saveReport } from '/ledger.js';
import { clearMonthDraft, readMonthDrafts, writeMonthDraft } from '/month-drafts.js';
import { billCalendar, billEntryId, billsForMonth, changeBill, loadBills, nextBillMonth, saveBills } from '/bills.js';
import { setupBalanceView } from '/balances-view.js';
import { findSavedReports, readSavedReports } from '/history.js';
import { bangladeshIncomeYear, defaultTaxProfile, estimateBangladeshTax, summarizeBankIncome, taxpayerCategories } from '/tax.js';

const { googleClientId, persistentGoogle = false } = googleConfig;
const $ = id => document.getElementById(id);
const icons = {
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 6-2 6-2 8h16c0-2-2-2-2-8m-8 11a2 2 0 0 0 4 0"/>',
  bill: '<path d="M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21V3Zm3 5h8m-8 4h8m-8 4h5"/>',
  calculator: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8m-8 4h2m4 0h2m-8 4h2m4 0h2m-8 3h2m4 0h2"/>',
  brand: '<path d="M3.5 16.5v-5l4.2-4.2 4.3 4.2 4.3-4.2 4.2 4.2v5M7.7 7.3v9.2m8.6-9.2v9.2"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1"/><rect x="13.5" y="13.5" width="7" height="7" rx="1"/>',
  activity: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  pie: '<path d="M11 3a9 9 0 1 0 10 10H11V3Z"/><path d="M14 3.5v6.5h6.5a9 9 0 0 0-6.5-6.5Z"/>',
  drive: '<path d="M9.5 3.5h5l7 12.5H15L9.5 3.5Zm0 0L2.5 16l2.5 4.5L12 8m-7 12.5h14L21.5 16"/>',
  cloud: '<path d="M7 18a4 4 0 1 1 .5-8A5.5 5.5 0 0 1 18 9a4.5 4.5 0 0 1-.5 9H7Z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  scan: '<path d="M8 3H4a1 1 0 0 0-1 1v4m13-5h4a1 1 0 0 1 1 1v4m0 8v4a1 1 0 0 1-1 1h-4M8 21H4a1 1 0 0 1-1-1v-4M7 12h10"/>',
  entryMenu: '<path d="M12 5h.01M12 12h.01M12 19h.01" stroke-width="3"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 0 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1.1 1.5v.2a2 2 0 0 1-4 0v-.2a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 0 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1.1H3a2 2 0 0 1 0-4h.2A1.7 1.7 0 0 0 4.7 9a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 0 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3A1.7 1.7 0 0 0 10 3.2V3a2 2 0 0 1 4 0v.2A1.7 1.7 0 0 0 15.1 4.7a1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 0 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8A1.7 1.7 0 0 0 21 10h.2a2 2 0 0 1 0 4H21a1.7 1.7 0 0 0-1.6 1Z"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  chevronLeft: '<path d="m15 6-6 6 6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M7.5 3v4M16.5 3v4m-13 3h17"/>',
  downLeft: '<path d="M18 6 6 18M6 9v9h9"/>',
  upRight: '<path d="M6 18 18 6m-9 0h9v9"/>',
  trending: '<path d="m3 17 5-5 4 4 7-8m-5 0h5v5"/>',
  wallet: '<path d="M20 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/><path d="M21 9h-6a3.5 3.5 0 0 0 0 7h6V9Z"/><path d="M15.5 12.5h.1"/>',
  sliders: '<path d="M4 6h5m4 0h7M4 12h10m4 0h2M4 18h3m4 0h9"/><circle cx="11" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="9" cy="18" r="2"/>',
  download: '<path d="M12 3v11m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  x: '<path d="m6 6 12 12M6 18 18 6"/>',
  edit: '<path d="m14.5 5.5 4 4M5 19l1-4 10-10a2.8 2.8 0 0 1 4 4L10 19l-5 1Z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v7m4-7v7"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
};

function icon(parent, name) {
  parent.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + icons[name] + '</svg>';
  return parent;
}

for (const item of document.querySelectorAll('[data-icon]')) icon(item, item.dataset.icon);

function node(tag, label, className) {
  const element = document.createElement(tag);
  if (label != null) element.textContent = label;
  if (className) element.className = className;
  return element;
}

const freshState = () => ({
  started: false, currency: 'BDT', folder: null, months: {}, taxProfiles: {}, history: null, readingMonths: new Set(),
  bills: { schedule: [], revision: null, loaded: false, loading: false, saving: false, error: '' },
});
let state = freshState();
let driveClient = null;
let googleProvider = null;
let providerPromise = null;
let providerError = '';
let accountBusy = false;
let reconnect = false;
function localDate(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}
const today = localDate();
let month = today.slice(0, 7);
let view = 'overview';
let editing = null;
let billPaymentId = null;
let pendingDelete = false;
let driveBusy = false;
let savingMonth = null;
let historyController;
let statusTimer;
let monthSyncTimer;
const failedDrafts = new Map();

function announce(message, clear = true, tone = 'info') {
  const status = $('mainStatus');
  clearTimeout(statusTimer);
  status.hidden = !message;
  status.dataset.tone = tone;
  icon($('mainStatusIcon'), tone === 'success' ? 'check' : 'info');
  $('mainStatusText').textContent = message;
  if (clear && message) statusTimer = setTimeout(() => { status.hidden = true; }, 5500);
}

$('dismissStatus').addEventListener('click', () => {
  announce('');
  $('pageTitle').focus({ preventScroll: true });
});

function hasUnbackedDrafts() {
  return Object.values(state.months).some(item => item.dirty && !item.backedUp);
}

window.addEventListener('beforeunload', event => {
  if (hasUnbackedDrafts() || state.bills.saving || balances.saving) {
    event.preventDefault();
    event.returnValue = '';
  }
});

function blank(key = month) {
  return { month: key, currency: state.currency, priorities: { ...defaultPriorities }, entries: [] };
}

function demoRecord() {
  const sample = [
    [25, 'Monthly salary', 'Income', 'Salary', 85000, 'bank'],
    [22, 'Investment contribution', 'Savings', 'Investment', 10000, 'bank'],
    [19, 'Weekend dining', 'Wants', 'Dining out', 6500, 'cash'],
    [17, 'Grocery run', 'Needs', 'Groceries', 8500, 'cash'],
    [14, 'Emergency savings', 'Savings', 'Emergency fund', 5000, 'bank'],
    [11, 'Shopping and subscriptions', 'Wants', 'Shopping', 10000, 'bank'],
    [9, 'Bills and commute', 'Needs', 'Utilities', 9000, 'bank'],
    [3, 'Rent', 'Needs', 'Housing', 24000, 'cash'],
  ];
  return {
    month, currency: 'BDT', priorities: { essentials: 4150000, emergency: 'ready', debt: 'no' },
    entries: sample.map(([day, name, type, category, value, receivedAs]) => ({
      id: 'sample-' + day, date: month + '-' + String(day).padStart(2, '0'), name, type, category, amount: value * 100, receivedAs,
    })),
  };
}

const current = () => state.started ? state.months[month]?.record ?? blank() : demoRecord();
const monthLabel = key => new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(key + '-01T00:00:00Z'));
const dateLabel = value => new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00Z'));
function money(amount, currency) {
  const precision = decimalPlaces(currency);
  return new Intl.NumberFormat(currency === 'BDT' ? 'en-BD' : 'en', {
    style: 'currency', currency, currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: amount % 10 ** precision ? precision : 0, maximumFractionDigits: precision,
  }).format(amount / 10 ** precision);
}
const share = (value, total) => total ? Math.round(value * 100 / total) : null;
const displayMonthName = () => $('monthName').textContent = monthLabel(month);

function startTracking() {
  if (!driveClient) {
    openDrive();
    return false;
  }
  return !accountBusy && !monthIsLoading(month) && !monthIsUnavailable(month);
}

function saveLocal(record) {
  const previous = state.months[record.month];
  const draft = { ...previous, record, dirty: true, draftId: crypto.randomUUID() };
  draft.backedUp = writeMonthDraft(driveClient.profile.id, draft, previous?.backedUp ? previous.draftId : null);
  state.months[record.month] = draft;
  failedDrafts.delete(record.month);
  if (draft.backedUp) {
    const message = reconnect ? 'Reconnect Google to sync.' : navigator.onLine === false
      ? 'Sync will resume when you are online.' : 'Syncing to Google Drive.';
    announce('Saved on this device. ' + message);
  }
  else announce('Device backup is unavailable. Keep Monthwell open until Google Drive confirms the save.', false, 'error');
  render();
  queueMonthSync();
}

function nextSyncTime(key, item) {
  const failure = failedDrafts.get(key);
  return failure?.draftId === item.draftId ? failure.retryAt : 0;
}

function queueMonthSync() {
  clearTimeout(monthSyncTimer);
  if (!driveClient || reconnect || accountBusy || driveBusy || state.history?.loading || navigator.onLine === false) return;
  let pending;
  let earliest = Infinity;
  for (const [key, item] of Object.entries(state.months)) {
    if (!item.dirty || monthIsLoading(key)) continue;
    const retryAt = nextSyncTime(key, item);
    if (retryAt >= earliest) continue;
    pending = key;
    earliest = retryAt;
  }
  if (pending) monthSyncTimer = setTimeout(() => { void saveMonth(pending, true); }, Math.max(450, earliest - Date.now()));
}

window.addEventListener('online', () => {
  for (const [key, failure] of failedDrafts) {
    if (Number.isFinite(failure.retryAt)) failedDrafts.delete(key);
  }
  queueMonthSync();
});
window.addEventListener('focus', queueMonthSync);

function legendItem(label, value, color) {
  const row = node('div', null, 'legend-row');
  const dot = node('span', null, 'swatch');
  dot.style.setProperty('--swatch', color);
  row.append(dot, node('span', label), node('strong', value));
  return row;
}

function renderTotals(record, totals) {
  const { income, expenses, savings, invested, balance, needs, wants } = totals;
  const fmt = value => money(value, record.currency);
  for (const [id, value] of Object.entries({ totalIncome: income, totalExpenses: expenses, totalSaved: savings, totalBalance: balance })) $(id).textContent = fmt(value);
  $('totalBalance').classList.toggle('negative', balance < 0);
  $('balanceLabel').textContent = balance < 0 ? 'Over monthly income' : 'Left to allocate';
  const incomes = record.entries.filter(e => e.type === 'Income').length;
  $('incomeFoot').textContent = incomes ? incomes + (incomes === 1 ? ' income entry' : ' income entries') : 'Add your after-tax income';
  $('expenseFoot').textContent = income ? share(expenses, income) + '% of take-home income' : 'Essentials and wants';
  $('savedFoot').textContent = invested ? fmt(invested) + ' invested' : 'Savings and extra debt payments';
  $('balanceFoot').textContent = 'After spending and saving';

  const chartItems = [
    ['Needs', needs, 'var(--needs)'], ['Wants', wants, 'var(--wants)'],
    ['Saved & invested', savings, 'var(--goals)'],
    [balance < 0 ? 'Over income' : 'Unallocated', Math.abs(balance), 'var(--rest)'],
  ];
  const segments = [needs, wants, savings, Math.max(balance, 0)];
  const chartTotal = Math.max(income, needs + wants + savings);
  let offset = 0;
  const gradient = segments.flatMap((value, index) => {
    if (!value || !chartTotal) return [];
    const start = offset;
    offset += value * 100 / chartTotal;
    return chartItems[index][2] + ' ' + start + '% ' + Math.min(100, offset) + '%';
  });
  $('chart').style.background = gradient.length ? 'conic-gradient(' + gradient.join(',') + ')' : 'var(--rest)';
  $('chartPercent').textContent = income ? share(needs + wants + savings, income) + '%' : '—';
  $('chartLegend').replaceChildren(...chartItems.map(([name, value, color]) => legendItem(name, fmt(value), color)));
}

const planColors = ['var(--needs)', 'var(--wants)', 'var(--goals)'];
const planLabels = ['Needs', 'Wants', 'Future goals'];

function renderPlan(record, totals) {
  const fmt = value => money(value, record.currency);
  const plan = recommend(totals, record.priorities);
  $('ruleName').textContent = plan.title;
  $('ruleReason').textContent = totals.income ? plan.reason : 'Add take-home income to see this month’s targets.';
  $('ruleBar').replaceChildren(...plan.percentages.flatMap((pct, index) => {
    if (!pct) return [];
    const bar = node('span');
    bar.style.flex = String(pct);
    bar.style.background = planColors[index];
    return bar;
  }));
  const actuals = [totals.needs, totals.wants, totals.savings];
  $('ruleLabels').replaceChildren(...planLabels.map((label, index) => {
    const delta = plan.amounts[index] - actuals[index];
    const item = node('li', null, 'rule-target');
    const dot = node('span', null, 'swatch');
    dot.style.setProperty('--swatch', planColors[index]);
    const heading = node('span', null, 'rule-target-label');
    heading.append(dot, node('span', label));
    item.append(heading, node('strong', plan.percentages[index] + '%', 'rule-share'));
    if (totals.income) {
      const progress = index === 2
        ? delta > 0 ? fmt(delta) + ' to goal' : plan.amounts[index] ? 'Goal met' : 'No allocation'
        : fmt(Math.abs(delta)) + (delta < 0 ? ' over' : ' left');
      const amounts = node('div', null, 'rule-target-amounts');
      amounts.append(node('span', fmt(plan.amounts[index]) + ' target'),
        node('small', progress, 'variance' + (delta < 0 && index < 2 ? ' over' : '')));
      item.append(amounts);
    }
    return item;
  }));
  $('investmentValue').textContent = totals.income ? fmt(plan.investment) : '—';
  $('investmentPriority').textContent = totals.income ? plan.priority : '';
  $('investmentPriority').hidden = !totals.income;
}

const transactionMenu = $('transactionMenu');
const transactionActions = [$('transactionMenuEdit'), $('transactionMenuDelete')];
let transactionMenuSelection = null;

function closeTransactionMenu({ focus = false } = {}) {
  if (!transactionMenuSelection) return;
  const { trigger } = transactionMenuSelection;
  transactionMenuSelection = null;
  trigger.setAttribute('aria-expanded', 'false');
  transactionMenu.hidden = true;
  if (focus && trigger.isConnected) trigger.focus({ preventScroll: true });
}

function openTransactionMenu(trigger, entry, index = 0) {
  if (transactionMenuSelection?.trigger === trigger) {
    closeTransactionMenu({ focus: true });
    return;
  }
  closeTransactionMenu();
  transactionMenuSelection = { trigger, entry };
  trigger.setAttribute('aria-expanded', 'true');
  transactionMenu.setAttribute('aria-label', 'Actions for ' + entry.name);
  transactionMenu.hidden = false;
  const anchor = trigger.getBoundingClientRect();
  const gap = 8;
  const left = Math.max(gap, Math.min(anchor.right - transactionMenu.offsetWidth,
    document.documentElement.clientWidth - transactionMenu.offsetWidth - gap));
  const below = anchor.bottom + gap;
  const above = anchor.top - transactionMenu.offsetHeight - gap;
  const top = below + transactionMenu.offsetHeight <= window.innerHeight - gap || above < gap ? below : above;
  transactionMenu.style.left = left + 'px';
  transactionMenu.style.top = Math.max(gap, Math.min(top, window.innerHeight - transactionMenu.offsetHeight - gap)) + 'px';
  transactionActions[index].focus({ preventScroll: true });
}

transactionMenu.addEventListener('keydown', event => {
  const index = transactionActions.indexOf(document.activeElement);
  const last = transactionActions.length - 1;
  if (event.key === 'Tab') {
    closeTransactionMenu({ focus: true });
  } else if (event.key === 'Escape') {
    event.preventDefault();
    closeTransactionMenu({ focus: true });
  } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? last :
      (index + (event.key === 'ArrowDown' ? 1 : last)) % transactionActions.length;
    transactionActions[next].focus({ preventScroll: true });
  }
});

document.addEventListener('pointerdown', event => {
  if (!transactionMenu.contains(event.target) && !transactionMenuSelection?.trigger.contains(event.target)) closeTransactionMenu();
});
document.addEventListener('focusin', event => {
  if (!transactionMenu.contains(event.target) && !transactionMenuSelection?.trigger.contains(event.target)) closeTransactionMenu();
});
window.addEventListener('resize', () => closeTransactionMenu({ focus: transactionMenu.contains(document.activeElement) }));
window.addEventListener('scroll', () => closeTransactionMenu({ focus: transactionMenu.contains(document.activeElement) }), true);

transactionActions[0].addEventListener('click', () => {
  const entry = transactionMenuSelection?.entry;
  closeTransactionMenu({ focus: true });
  if (entry) openEntry(entry);
});
transactionActions[1].addEventListener('click', () => {
  const entry = transactionMenuSelection?.entry;
  closeTransactionMenu({ focus: true });
  if (entry && startTracking() && window.confirm('Delete “' + entry.name + '” from this month?')) deleteTransaction(entry.id);
});

function renderEntries(record) {
  closeTransactionMenu({ focus: transactionMenu.contains(document.activeElement) });
  const filter = $('filter').value;
  const entries = [...record.entries].reverse().sort((a, b) => b.date.localeCompare(a.date));
  const filtered = entries.filter(entry => filter === 'all' || filter === entry.type);
  const visible = view === 'overview' ? filtered.slice(0, 5) : filtered;
  $('entryCount').textContent = filter === 'all'
    ? entries.length + (entries.length === 1 ? ' entry this month' : ' entries this month')
    : filtered.length + ' of ' + entries.length + ' entries';
  $('emptyActivity').hidden = visible.length > 0;
  $('transactionTable').hidden = visible.length === 0;
  $('emptyTitle').textContent = entries.length ? 'No matching transactions' : 'No transactions yet';
  $('emptyMessage').textContent = entries.length ? 'Choose another transaction type to see more.' : 'Add income or an expense to get started.';
  $('emptyAdd').hidden = entries.length > 0;
  $('tableFooter').hidden = filtered.length <= 5 || view !== 'overview';
  $('export').disabled = !state.started || !record.entries.length;
  $('tableBody').replaceChildren(...visible.map(entry => {
    const tr = node('tr');
    tr.setAttribute('role', 'row');
    const tint = 'tint-' + entry.type.toLowerCase();
    const detail = node('td', null, 'entry-detail');
    const title = node('div', null, 'entry-name');
    const glyph = { Income: 'downLeft', Needs: 'wallet', Wants: 'upRight', Savings: 'trending' }[entry.type];
    title.append(icon(node('span', null, 'entry-icon ' + tint), glyph), node('span', entry.name));
    detail.append(title);
    const tag = node('td', null, 'entry-category');
    tag.append(node('span', entry.category, 'chip ' + tint));
    const source = node('td', null, 'entry-source');
    const sourceLabel = node('span', 'Source', 'mobile-cell-label');
    sourceLabel.setAttribute('aria-hidden', 'true');
    source.append(sourceLabel, node('span', transactionSources[entry.receivedAs] ?? 'Not recorded'));
    const amount = node('td', (entry.type === 'Income' ? '+' : '−') + money(entry.amount, record.currency), 'entry-amount right' + (entry.type === 'Income' ? ' inflow' : ''));
    const action = node('td', null, 'entry-action');
    const trigger = icon(node('button', null, 'icon-button transaction-menu-trigger'), 'entryMenu');
    trigger.type = 'button';
    trigger.title = 'Transaction actions';
    trigger.setAttribute('aria-label', 'Actions for ' + entry.name);
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', transactionMenu.id);
    trigger.addEventListener('click', () => openTransactionMenu(trigger, entry));
    trigger.addEventListener('keydown', event => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      openTransactionMenu(trigger, entry, event.key === 'ArrowDown' ? 0 : 1);
    });
    action.append(trigger);
    tr.append(detail, node('td', dateLabel(entry.date), 'date'), tag, source, amount, action);
    for (const cell of tr.children) cell.setAttribute('role', 'cell');
    return tr;
  }));
}

function isMonthlyWorkspace() {
  return ['overview', 'activity', 'plan', 'bills'].includes(view);
}

function renderDriveLabel() {
  const local = state.months[month];
  const monthly = isMonthlyWorkspace();
  const dirty = monthly && Boolean(local?.dirty);
  const saved = monthly && Boolean(local?.revision) && !dirty;
  const writing = savingMonth === month;
  const quickSave = Boolean(driveClient && !reconnect && (dirty || writing));
  const header = $('headerDrive');
  const label = driveClient?.profile.email ?? 'Connect account';
  $('railDriveState').textContent = label;
  $('railDriveState').title = label;
  $('driveLabel').textContent = !driveClient ? 'Connect Google' : reconnect ? 'Reconnect' : writing ? 'Saving…' : quickSave ? 'Save month' : 'Drive storage';
  $('driveCompactLabel').textContent = !driveClient ? 'Connect' : quickSave || reconnect ? $('driveLabel').textContent : 'Drive';
  header.dataset.kind = quickSave ? 'save' : 'account';
  header.setAttribute('aria-label', !driveClient ? 'Connect Google' : reconnect ? 'Reconnect Google Drive' : $('driveLabel').textContent);
  header.disabled = accountBusy || (quickSave && driveBusy);
  $('monthState').hidden = !dirty && !saved;
  $('monthState').dataset.state = dirty ? 'draft' : 'saved';
  $('monthState').textContent = dirty ? (local.backedUp ? 'Pending sync' : 'Unsaved changes') : 'Saved to Drive';
  $('topAdd').disabled = accountBusy || monthIsLoading(month) || Boolean(monthIsUnavailable(month));
}

function monthIsLoading(key) {
  return state.readingMonths.has(key) || Boolean(state.history?.loading && !state.months[key] &&
    (!state.history.pendingMonths || state.history.pendingMonths.has(key)));
}

function monthIsUnavailable(key) {
  return state.history?.failedMonths.has(key) && !state.months[key];
}

function render() {
  const record = current();
  const pending = monthIsLoading(month);
  const unavailable = monthIsUnavailable(month);
  const monthlyView = view === 'overview' || view === 'activity' || view === 'plan';
  const notice = $('monthSyncNotice');
  notice.hidden = !monthlyView || (!pending && !unavailable);
  notice.textContent = pending ? 'Loading ' + monthLabel(month) + ' from Drive…' : 'This report could not be loaded. Try refreshing in All months.';
  displayMonthName();
  $('periodTools').hidden = ['history', 'balances', 'more'].includes(view);
  $('demoBanner').hidden = state.started || ['balances', 'bills', 'history', 'more'].includes(view);
  $('demoTitle').textContent = view === 'tax' ? 'Sample tax estimate' : 'Sample month';
  $('overview').hidden = view !== 'overview' || pending || unavailable;
  $('analysis').hidden = !['overview', 'plan'].includes(view) || pending || unavailable;
  $('distribution').hidden = view === 'plan';
  $('analysis').classList.toggle('only-plan', view === 'plan');
  $('activity').hidden = !['overview', 'activity'].includes(view) || pending || unavailable;
  $('taxView').hidden = view !== 'tax';
  $('allMonths').hidden = view !== 'history';
  $('billsView').hidden = view !== 'bills';
  $('balancesView').hidden = view !== 'balances';
  $('moreView').hidden = view !== 'more';
  if (view === 'overview' || view === 'plan') {
    const totals = summarize(record.entries);
    if (view === 'overview') renderTotals(record, totals);
    renderPlan(record, totals);
  }
  if (view === 'overview' || view === 'activity') renderEntries(record);
  if (view === 'tax') renderTax();
  if (view === 'history') renderAllMonths();
  renderBills();
  balances.render();
  if ($('monthDialog').open) renderMonthPicker();
  renderDriveLabel();
}

const views = {
  overview: ['Overview', 'Monthly overview', 'See what came in, where it went, and what’s left.', ''],
  activity: ['Transactions', 'Transactions', 'Review and edit income, expenses, savings, and investments.', '#transactions'],
  bills: ['Bills', 'Recurring bills', 'Set up fixed expenses once and track each month’s payments.', '#bills'],
  balances: ['Debt & savings', 'Debt & savings', 'See what you owe, what you pay each month, and how much you’ve saved.', '#balances'],
  history: ['All months', 'All months', 'Review your monthly records from Google Drive.', '#all-months'],
  plan: ['Budget plan', 'Budget plan', 'See what your income can cover and how much you can set aside.', '#budget-plan'],
  tax: ['Bangladesh tax', 'Bangladesh tax', 'Estimate annual income tax from recorded bank deposits.', '#tax'],
  more: ['More', 'More', '', '#more'],
};

function viewFromLocation() {
  return Object.keys(views).find(key => views[key][3] === window.location.hash) ?? 'overview';
}

function setView(next, { push = true, focus = true } = {}) {
  closeTransactionMenu();
  view = next;
  const [crumb, title, description, hash] = views[view];
  if (push && window.location.hash !== hash) window.history.pushState(null, '', window.location.pathname + window.location.search + hash);
  document.title = crumb + ' · Monthwell';
  $('breadcrumb').textContent = crumb;
  $('pageTitle').textContent = title;
  $('pageDescription').textContent = description;
  $('pageDescription').hidden = !description;
  $('activityTitle').textContent = view === 'overview' ? 'Recent transactions' : 'All transactions';
  for (const button of document.querySelectorAll('.nav-item[data-view], .dock-item[data-view]')) {
    const active = button.dataset.view === view;
    button.classList.toggle('selected', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  const more = !['overview', 'activity', 'bills'].includes(view);
  $('openMore').classList.toggle('selected', more);
  $('openMore').setAttribute('aria-label', more && view !== 'more' ? 'More, current page ' + crumb : 'More');
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (focus) $('pageTitle').focus({ preventScroll: true });
}

for (const button of document.querySelectorAll('button[data-view]')) button.addEventListener('click', () => {
  setView(button.dataset.view);
});
window.addEventListener('hashchange', () => {
  const next = viewFromLocation();
  if (next !== view) setView(next, { push: false });
});
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  $('main').focus();
});
$('moreDrive').addEventListener('click', openDrive);
$('viewTransactions').addEventListener('click', () => setView('activity'));
$('filter').addEventListener('change', () => renderEntries(current()));
for (const button of document.querySelectorAll('.close-dialog')) button.addEventListener('click', () => button.closest('dialog').close());

async function selectMonth(value) {
  if (!monthPattern.test(value) || value === month) return;
  month = value;
  $('filter').value = 'all';
  announce('');
  render();
  if (view !== 'tax' && driveClient && !state.months[value] && !state.history?.loading) await restoreMonth(value);
}

function stepMonth(offset) {
  let [year, value] = month.split('-').map(Number);
  value += offset;
  if (value === 0) { year -= 1; value = 12; }
  if (value === 13) { year += 1; value = 1; }
  void selectMonth(year + '-' + String(value).padStart(2, '0'));
}

$('previousMonth').addEventListener('click', () => stepMonth(-1));
$('nextMonth').addEventListener('click', () => stepMonth(1));
$('monthForm').addEventListener('submit', event => {
  event.preventDefault();
  const value = event.currentTarget.elements.month.value;
  $('monthDialog').close();
  void selectMonth(value);
});

function renderMonthPicker() {
  const months = [...new Set([...Object.keys(state.months), ...(state.history?.pendingMonths ?? [])])].sort().reverse();
  $('monthHistory').replaceChildren(...months.map(key => {
    const item = state.months[key];
    const button = node('button');
    button.type = 'button';
    button.append(icon(node('span'), 'calendar'), node('span', monthLabel(key)),
      node('small', item?.dirty ? 'Draft' : item ? 'Drive' : 'Loading…'));
    button.addEventListener('click', () => {
      $('monthDialog').close();
      void selectMonth(key);
    });
    return button;
  }));
}

$('chooseMonth').addEventListener('click', () => {
  $('monthForm').elements.month.value = month;
  renderMonthPicker();
  $('monthDialog').showModal();
});

function renderAllMonths() {
  const history = state.history;
  const entries = state.started
    ? Object.entries(state.months).sort(([a], [b]) => b.localeCompare(a))
    : [[month, { record: demoRecord() }]];
  const hasReports = entries.length > 0;
  $('reportsTable').hidden = !hasReports;
  $('reportsEmpty').hidden = hasReports || Boolean(history?.loading || history?.message);
  $('refreshReports').hidden = !driveClient;
  $('refreshReports').disabled = Boolean(history?.loading || reconnect);
  $('reportsStatus').textContent = history?.loading
    ? history.pendingMonths ? 'Checking ' + (history.total - history.pendingMonths.size) + ' of ' + history.total + ' reports…' : 'Finding your saved reports…'
    : !state.started ? 'Sample report. Connect Google to see your saved months.' : entries.length + (entries.length === 1 ? ' month in this view' : ' months in this view');
  $('reportsNotice').textContent = history?.message ?? '';
  $('reportsNotice').hidden = !history?.message;
  $('reportsBody').replaceChildren(...entries.map(([key, item]) => {
    const { record, dirty, backedUp } = item;
    const totals = summarize(record.entries);
    const row = node('tr');
    row.setAttribute('role', 'row');
    const period = node('td', null, 'report-period');
    period.setAttribute('role', 'cell');
    const review = node('button', monthLabel(key), 'text-button');
    review.type = 'button';
    review.setAttribute('aria-label', 'View transactions for ' + monthLabel(key));
    review.addEventListener('click', () => {
      $('filter').value = 'all';
      void selectMonth(key);
      setView('activity');
    });
    period.append(review);
    if (dirty) period.append(node('small', backedUp ? 'Pending sync' : 'Unsaved changes'));
    else if (history?.failedMonths.has(key)) period.append(node('small', 'Last loaded version'));
    const figures = [['Income', totals.income], ['Expenses', totals.expenses], ['Saved & invested', totals.savings]];
    row.append(period, ...figures.map(([label, amount]) => {
      const cell = node('td', null, 'right report-value');
      cell.setAttribute('role', 'cell');
      const caption = node('span', label, 'mobile-cell-label');
      caption.setAttribute('aria-hidden', 'true');
      cell.append(caption, node('span', money(amount, record.currency)));
      return cell;
    }));
    return row;
  }));
}

function scheduledBills(key, date) {
  if (monthIsLoading(key) || monthIsUnavailable(key)) return [];
  const schedule = state.started ? state.bills.schedule : [
    { id: 'sample-internet', name: 'Home internet', amount: 140000, day: 5, remindDays: 3 },
    { id: 'sample-electricity', name: 'Electricity', amount: 230000, day: 16, remindDays: 7 },
    { id: 'sample-phone', name: 'Phone plan', amount: 65000, day: 24, remindDays: null },
  ].map(bill => ({ ...bill, from: key, until: '', currency: 'BDT', source: 'bank', type: 'Needs', category: 'Utilities' }));
  return billsForMonth(schedule, key, state.months[key]?.record.entries ?? [], date);
}

function billStatus({ payment, daysLeft }) {
  if (payment) return 'Paid';
  if (daysLeft < 0) return 'Overdue';
  if (daysLeft === 0) return 'Due today';
  return 'Upcoming';
}

function renderBills() {
  $('billReminders').hidden = true;
  if (view !== 'overview' && view !== 'bills') return;
  const date = localDate();
  const thisMonth = date.slice(0, 7);
  const occurrences = scheduledBills(month, date);
  if (view === 'overview') {
    const upcoming = month === thisMonth ? scheduledBills(nextBillMonth(month), date) : [];
    const reminders = [...occurrences, ...upcoming].filter(item => item.reminds);
    $('billReminders').hidden = !reminders.length || Boolean(state.bills.error);
    const labels = reminders.slice(0, 3).map(item =>
      node('li', item.bill.name + ' · ' + billStatus(item) + ' · ' + dateLabel(item.date)));
    if (reminders.length > 3) labels.push(node('li', '+' + (reminders.length - 3) + ' more'));
    $('billReminderItems').replaceChildren(...labels);
    $('viewBills').onclick = () => {
      setView('bills');
      if (reminders[0]) void selectMonth(reminders[0].month);
    };
    return;
  }
  const { loaded, loading, saving, error } = state.bills;
  const reportPending = monthIsLoading(month);
  const reportFailed = monthIsUnavailable(month);
  $('refreshBills').hidden = !driveClient;
  $('refreshBills').disabled = loading || saving || accountBusy || reconnect;
  $('addBill').disabled = Boolean(driveClient && (!loaded || error || saving || accountBusy || reconnect));
  $('billsSummary').textContent = state.started
    ? loading ? 'Loading recurring bills from Drive…' : 'Saved in your Monthwell folder.'
    : 'Sample bills. Connect Google Drive to use your own list.';
  const notice = error || (reportPending ? 'Checking this month’s saved payments…' :
    reportFailed ? 'This month’s report could not be read. Refresh in All months to check its payments.' : '');
  $('billsNotice').textContent = notice;
  $('billsNotice').hidden = !notice;
  $('billsEmpty').hidden = Boolean(occurrences.length || notice);
  $('billListNote').hidden = !occurrences.length;
  $('billListNote').textContent = month > thisMonth ? 'Payments can be recorded when this month begins.' :
    month < thisMonth ? 'Open the current month to edit recurring bills.' :
      'Use Record payment to add a bill to your transactions. Edit a bill to download its calendar reminder.';
  $('billRows').replaceChildren(...occurrences.map(item => {
    const { bill, date, payment, daysLeft } = item;
    const row = node('li', null, 'bill-row');
    const detail = node('div', null, 'bill-detail');
    const subtitle = 'Due ' + dateLabel(date) + ' · ' + transactionSources[bill.source];
    detail.append(node('strong', bill.name), node('span', subtitle));
    const amount = node('div', null, 'bill-amount');
    const paymentCurrency = payment ? state.months[month].record.currency : bill.currency;
    amount.append(node('strong', money(payment?.amount ?? bill.amount, paymentCurrency)));
    if (payment && (payment.amount !== bill.amount || paymentCurrency !== bill.currency)) {
      amount.append(node('small', money(bill.amount, bill.currency) + ' planned'));
    }
    const status = node('span', billStatus(item), 'bill-status');
    status.dataset.kind = payment ? 'paid' : daysLeft < 0 ? 'late' : item.reminds ? 'soon' : 'scheduled';
    const actions = node('div', null, 'bill-actions');
    if (month <= thisMonth) {
      const recordPayment = node('button', payment ? 'Edit transaction' : 'Record payment', 'button light');
      recordPayment.type = 'button';
      recordPayment.setAttribute('aria-label', (payment ? 'Edit transaction for ' : 'Record payment for ') + bill.name);
      recordPayment.addEventListener('click', () => openEntry(payment, item));
      actions.append(recordPayment);
    }
    if (month === thisMonth) {
      const edit = icon(node('button', null, 'icon-button'), 'edit');
      edit.type = 'button';
      edit.title = 'Edit recurring bill';
      edit.setAttribute('aria-label', 'Edit recurring bill ' + bill.name);
      edit.disabled = saving || Boolean(error);
      edit.addEventListener('click', () => openBill(bill));
      const remove = icon(node('button', null, 'icon-button'), 'trash');
      remove.type = 'button';
      remove.title = 'Delete recurring bill';
      remove.setAttribute('aria-label', 'Delete recurring bill ' + bill.name);
      remove.disabled = edit.disabled;
      remove.addEventListener('click', () => {
        openBill(bill);
        if (!$('billDialog').open) return;
        $('deleteBill').click();
        $('deleteBill').focus();
      });
      actions.append(edit, remove);
    }
    row.append(detail, amount, status, actions);
    return row;
  }));
}

async function syncBills() {
  const client = driveClient;
  const bills = state.bills;
  if (!client || bills.loading || bills.saving || reconnect) return;
  bills.loading = true;
  bills.error = '';
  renderBills();
  try {
    const folder = await client.getFolder();
    const saved = await loadBills(client, folder);
    if (client !== driveClient) return;
    Object.assign(bills, saved, { loaded: true });
  } catch (error) {
    if (client !== driveClient) return;
    reconnect ||= error.status === 'reauthentication_required';
    bills.error = error.message || 'Recurring bills could not be loaded. Try refreshing.';
  } finally {
    bills.loading = false;
    if (client === driveClient) render();
  }
}

const billForm = $('billForm');
let editingBill = null;
let editingBillId;
let confirmBillDeletion = false;
$('billCurrency').replaceChildren(...currencies.map(currency => new Option(currency, currency)));
$('billDay').replaceChildren(...Array.from({ length: 31 }, (_, i) => new Option(String(i + 1), String(i + 1))));

function billCategories(selected) {
  const { category, type } = billForm.elements;
  category.replaceChildren(...categories[type.value].map(value => new Option(value, value)));
  if (selected) category.value = selected;
}

function openBill(bill) {
  if (!driveClient || reconnect) return openDrive();
  if (accountBusy || driveBusy || state.bills.saving || !state.bills.loaded || state.bills.error) return;
  editingBill = bill ?? null;
  editingBillId = bill?.id ?? crypto.randomUUID();
  confirmBillDeletion = false;
  billForm.reset();
  const { name, amount, currency, type, source, day, remindDays } = billForm.elements;
  const activeMonth = localDate().slice(0, 7);
  name.value = bill?.name ?? '';
  currency.value = bill?.currency ?? current().currency;
  const precision = decimalPlaces(currency.value);
  amount.value = bill ? (bill.amount / 10 ** precision).toFixed(precision) : '';
  type.value = bill?.type ?? 'Needs';
  billCategories(bill?.category);
  source.value = bill?.source ?? '';
  day.value = String(bill?.day ?? 1);
  remindDays.value = bill ? String(bill.remindDays ?? '') : '3';
  $('billTitle').textContent = bill ? 'Edit recurring bill' : 'Add bill';
  $('billStart').textContent = (bill ? 'Changes apply from ' : 'Repeats monthly from ') + monthLabel(activeMonth) + '.';
  $('billCalendarHelp').hidden = !bill || bill.remindDays === null;
  $('deleteBill').hidden = !bill;
  $('deleteBill').textContent = 'Delete bill';
  $('billDeleteNote').hidden = true;
  $('billError').hidden = true;
  $('billDialog').showModal();
  name.focus();
}

async function storeBill(updated) {
  const client = driveClient;
  const bills = state.bills;
  if (!client || reconnect || bills.saving || accountBusy || driveBusy) return;
  const activeMonth = localDate().slice(0, 7);
  const schedule = changeBill(bills.schedule, editingBillId, activeMonth, updated);
  bills.saving = true;
  $('billError').hidden = true;
  $('billSaving').hidden = false;
  for (const control of billForm.elements) control.disabled = true;
  try {
    const result = await saveBills(client, schedule, bills.revision);
    state.folder = result.folder;
    Object.assign(bills, result);
    $('billDialog').close();
    if (!editingBill && month < activeMonth) await selectMonth(activeMonth);
    announce(updated ? 'Recurring bill saved to Google Drive.' : 'Recurring bill removed from this month and future months.');
  } catch (error) {
    if (error.status === 'reauthentication_required' || error.status === 'bill_conflict') {
      reconnect ||= error.status === 'reauthentication_required';
      bills.error = error.message;
    }
    $('billError').textContent = error.message || 'The bill could not be saved. Try again.';
    $('billError').hidden = false;
  } finally {
    bills.saving = false;
    $('billSaving').hidden = true;
    for (const control of billForm.elements) control.disabled = false;
    render();
  }
}

$('billDialog').addEventListener('cancel', event => { if (state.bills.saving) event.preventDefault(); });
$('addBill').addEventListener('click', () => openBill());
$('refreshBills').addEventListener('click', () => { void syncBills(); });
billForm.elements.type.addEventListener('change', () => billCategories());
billForm.addEventListener('submit', event => {
  event.preventDefault();
  const fields = new FormData(billForm);
  const currency = fields.get('currency');
  const amount = minorUnits(fields.get('amount'), currency);
  const name = fields.get('name').trim();
  if (!name || !(amount > 0)) {
    $('billError').textContent = 'Enter a bill name and a positive monthly amount.';
    $('billError').hidden = false;
    return;
  }
  void storeBill({ name, amount, currency, type: fields.get('type'), category: fields.get('category'),
    source: fields.get('source'), day: Number(fields.get('day')),
    remindDays: fields.get('remindDays') === '' ? null : Number(fields.get('remindDays')),
  });
});
$('deleteBill').addEventListener('click', () => {
  if (!confirmBillDeletion) {
    confirmBillDeletion = true;
    $('deleteBill').textContent = 'Confirm delete';
    $('billDeleteNote').hidden = false;
    return;
  }
  void storeBill(null);
});
$('downloadBillReminder').addEventListener('click', () => {
  if (!editingBill || editingBill.remindDays === null) return;
  downloadFile('Monthwell-bill-reminder.ics', billCalendar(editingBill, localDate()), 'text/calendar;charset=utf-8');
});
window.addEventListener('focus', renderBills);

async function syncDriveHistory() {
  const client = driveClient;
  if (!client || reconnect || driveBusy || state.history?.loading) return;
  const controller = new AbortController();
  const { signal } = controller;
  historyController = controller;
  const history = { loading: true, pendingMonths: null, failedMonths: new Set(), total: 0, message: '' };
  state.history = history;
  const localBefore = { ...state.months };
  render();
  try {
    const folder = await client.getFolder();
    signal.throwIfAborted();
    state.folder = folder;
    const inventory = folder
      ? await findSavedReports(client, folder.id, signal)
      : { reports: [], duplicates: new Set(), unavailable: 0 };
    signal.throwIfAborted();
    const listed = new Set(inventory.reports.map(report => report.month));
    const toRead = inventory.reports.filter(report => {
      const item = state.months[report.month];
      return !item?.dirty && !(report.version && item?.reportId === report.id && item?.reportVersion === report.version);
    });
    history.failedMonths = inventory.duplicates;
    history.total = inventory.reports.length;
    history.pendingMonths = new Set(toRead.map(report => report.month));
    for (const [key, item] of Object.entries(localBefore)) {
      if (!listed.has(key) && !item.dirty && state.months[key] === item) delete state.months[key];
    }
    render();
    await readSavedReports(client, toRead, {
      signal,
      onBatch: batch => {
        for (const { report, saved } of batch) {
          const key = report.month;
          history.pendingMonths.delete(key);
          if (!saved?.record) {
            history.failedMonths.add(key);
            continue;
          }
          if (state.months[key] !== localBefore[key] || state.months[key]?.dirty) continue;
          if (Object.keys(state.months).length === 0) state.currency = saved.record.currency;
          state.months[key] = {
            ...saved, dirty: false, reportId: report.id, reportVersion: report.version,
          };
        }
        if (batch.length) render();
      },
    });
    const problems = history.failedMonths.size + inventory.unavailable;
    if (problems) history.message = problems + (problems === 1
      ? ' report could not be opened. Check for duplicate, shared, or unreadable files in your Monthwell folder.'
      : ' reports could not be opened. Check for duplicate, shared, or unreadable files in your Monthwell folder.');
  } catch (error) {
    if (signal.aborted) return;
    reconnect = error.status === 'reauthentication_required';
    history.message = error.message || 'Google Drive reports could not be loaded. Try refreshing.';
  } finally {
    if (!signal.aborted) {
      history.loading = false;
      render();
      if ($('driveDialog').open) updateDriveDialog();
      queueMonthSync();
    }
  }
}

$('refreshReports').addEventListener('click', () => { void syncDriveHistory(); });
$('reportsAdd').addEventListener('click', () => openEntry());

const taxForm = $('taxForm');
$('taxCategory').replaceChildren(...Object.entries(taxpayerCategories).map(([key, label]) => new Option(label, key)));
taxForm.addEventListener('submit', event => event.preventDefault());
taxForm.addEventListener('change', () => {
  const period = bangladeshIncomeYear(month);
  const { category, dependents, newTaxpayer } = taxForm.elements;
  if (!taxForm.checkValidity()) {
    taxForm.reportValidity();
    return;
  }
  state.taxProfiles[period.start] = { category: category.value, dependents: Number(dependents.value), newTaxpayer: newTaxpayer.checked };
  renderTax();
});

function taxDetail(label, value) {
  const row = node('div');
  row.append(node('dt', label), node('dd', value));
  return row;
}

function renderTax() {
  const period = bangladeshIncomeYear(month);
  const history = state.history;
  const profile = state.taxProfiles[period.start] ?? defaultTaxProfile;
  if (taxForm.dataset.incomeYear !== String(period.start)) {
    taxForm.dataset.incomeYear = String(period.start);
    taxForm.elements.category.value = profile.category;
    taxForm.elements.dependents.value = profile.dependents;
    taxForm.elements.newTaxpayer.checked = profile.newTaxpayer;
  }
  $('taxPeriod').textContent = 'July ' + period.start + ' – June ' + (period.start + 1) + ' · Assessment ' + period.assessment + '–' + String(period.assessment + 1).slice(-2);
  const records = state.started ? {} : { [month]: demoRecord() };
  for (const [key, item] of Object.entries(state.months)) records[key] = item.record;
  const months = period.months.filter(key => records[key]);
  const summaries = months.map(key => [key, summarizeBankIncome(records[key], state.started ? today : null)]);
  const sum = field => summaries.reduce((total, [, row]) => total + row[field], 0);
  const basis = { salary: sum('salary'), ordinary: sum('ordinary') };
  const estimate = estimateBangladeshTax(basis, period.assessment, profile);
  const bdt = value => money(value, 'BDT');
  const bankIncome = basis.salary + basis.ordinary;
  $('taxTotal').textContent = bankIncome && estimate ? bdt(estimate.tax) : '—';
  $('taxBasisTotal').textContent = bdt(bankIncome);
  $('taxSalaryExemption').textContent = estimate ? bdt(estimate.salaryExemption) : '—';
  $('taxTaxable').textContent = estimate ? bdt(estimate.taxable) : '—';
  $('taxThreshold').textContent = estimate ? bdt(estimate.threshold) : '—';
  const coverage = [
    !period.supported ? 'Rates are available for assessment years 2026–27 through 2030–31.' : '',
    !state.started ? 'Sample data.' : '',
    history?.loading ? 'Loading saved reports from Drive…' : history?.message ?? '',
    bankIncome ? months.length + ' of 12 months have records.' : 'Add or classify bank income to calculate an estimate.',
  ];
  $('taxCoverage').textContent = coverage.filter(Boolean).join(' ');
  const excluded = [
    sum('cash') ? sum('cash') + ' cash ' + (sum('cash') === 1 ? 'entry excluded' : 'entries excluded') : '',
    sum('unclassified') ? sum('unclassified') + ' unclassified ' + (sum('unclassified') === 1 ? 'income entry' : 'income entries') : '',
    sum('noBdt') ? sum('noBdt') + ' bank ' + (sum('noBdt') === 1 ? 'entry needs' : 'entries need') + ' a BDT amount' : '',
  ].filter(Boolean);
  $('taxExcluded').textContent = excluded.join(' · ');
  $('taxExcluded').hidden = !excluded.length;
  $('taxInputNote').textContent = 'Deposited amounts are used where a tax amount is blank. Add gross eligible pay from your payslip when tax or deductions were taken out.';
  $('taxInputNote').hidden = !sum('usedDeposit');
  $('refreshTax').hidden = !driveClient || !period.supported;
  $('refreshTax').disabled = Boolean(history?.loading || reconnect);
  $('taxMonths').replaceChildren(...summaries.map(([key, data]) => {
    const row = node('div', null, 'tax-month');
    const detail = node('div', bdt(data.salary + data.ordinary) + ' in bank income used');
    if (data.unclassified || data.noBdt) detail.append(node('small', 'Some income needs review', 'tax-month-incomplete'));
    const review = node('button', 'Review income', 'text-button');
    review.type = 'button';
    review.setAttribute('aria-label', 'Review income for ' + monthLabel(key));
    review.addEventListener('click', () => {
      setView('activity');
      void selectMonth(key);
      $('filter').value = 'Income';
      renderEntries(current());
    });
    row.append(node('strong', monthLabel(key)), detail, review);
    return row;
  }));
  if (!summaries.length) $('taxMonths').append(node('p', 'No monthly records in this income year yet.', 'field-note'));
  $('taxBandDetails').hidden = !bankIncome || !estimate;
  if (estimate) {
    const lines = estimate.bands.map(band => taxDetail(bdt(band.amount) + ' at ' + band.rate + '%', bdt(band.tax)));
    if (estimate.minimum > estimate.slabTax) lines.push(taxDetail('Minimum tax applied', bdt(estimate.minimum)));
    else if (!lines.length) lines.push(taxDetail('Income within tax-free threshold', bdt(0)));
    $('taxBands').replaceChildren(...lines);
  }
}

$('refreshTax').addEventListener('click', () => { void syncDriveHistory(); });

const entryForm = $('entryForm');
function updateSourceFields() {
  const { type, category, receivedAs, taxBasisBdt } = entryForm.elements;
  const income = type.value === 'Income';
  const other = receivedAs.querySelector('[value="other"]');
  other.hidden = other.disabled = !income;
  if (!income && receivedAs.value === 'other') receivedAs.value = '';
  const bank = income && receivedAs.value === 'bank';
  $('bankTaxFields').hidden = !bank;
  taxBasisBdt.disabled = !bank;
  const needsConversion = current().currency !== 'BDT';
  const basis = category.value === 'Salary'
    ? 'Use gross eligible pay from your payslip, before the employment exemption and withholding.'
    : 'Use income taxable at ordinary rates after allowable expenses. Enter 0 for unrelated deposits or income outside this estimate.';
  $('bankTaxHelp').textContent = 'Use the date it reached your bank. ' + basis + (needsConversion
    ? ' Enter the BDT amount to include a foreign-currency deposit.'
    : ' Leave blank to estimate from the deposited amount.');
}

function fillCategories(type, selected) {
  entryForm.elements.category.replaceChildren(...categories[type].map(category => new Option(category, category)));
  if (selected) entryForm.elements.category.value = selected;
  $('entryHelp').textContent = {
    Income: 'Enter income after taxes and paycheck deductions.',
    Needs: 'Include essentials and minimum debt payments.',
    Wants: 'Use this for flexible, nonessential spending.',
    Savings: 'Log savings, extra debt payments, or investing contributions.',
  }[type];
  updateSourceFields();
}

function openEntry(entry, occurrence) {
  if (!startTracking()) return;
  if (occurrence && monthIsUnavailable(month)) return;
  const record = current();
  if (!entry && record.entries.length >= 500) {
    announce('This month has reached 500 entries.', false);
    return;
  }
  editing = entry?.id ?? null;
  billPaymentId = occurrence ? billEntryId(occurrence.bill.id) : null;
  pendingDelete = false;
  entryForm.reset();
  $('entryTitle').textContent = entry ? 'Edit transaction' : occurrence ? 'Record bill payment' : 'Add transaction';
  $('entryMonth').textContent = monthLabel(month) + ' · ' + record.currency;
  $('deleteEntry').hidden = !entry;
  $('deleteEntry').textContent = 'Delete';
  $('entryError').hidden = true;
  const { name, type, receivedAs, taxBasisBdt, date, amount } = entryForm.elements;
  const bill = occurrence?.bill;
  const linked = billPaymentId || entry?.id.startsWith('bill-');
  for (const option of type.options) {
    option.hidden = option.disabled = Boolean(linked && (option.value === 'Income' || option.value === 'Savings'));
  }
  name.value = entry?.name ?? bill?.name ?? '';
  type.value = entry?.type ?? bill?.type ?? 'Income';
  receivedAs.value = entry?.receivedAs ?? bill?.source ?? '';
  taxBasisBdt.value = entry?.taxBasisBdt === undefined ? '' : (entry.taxBasisBdt / 100).toFixed(2);
  fillCategories(type.value, entry?.category ?? bill?.category);
  date.min = month + '-01';
  const [year, number] = month.split('-').map(Number);
  const enteredToday = localDate();
  date.max = linked && enteredToday.startsWith(month) ? enteredToday : month + '-' + new Date(Date.UTC(year, number, 0)).getUTCDate();
  date.value = entry?.date ?? (enteredToday.startsWith(month) ? enteredToday : occurrence?.date ?? date.min);
  const precision = decimalPlaces(record.currency);
  amount.placeholder = precision ? '0.00' : '0';
  const estimate = entry?.amount ?? (bill?.currency === record.currency ? bill.amount : null);
  amount.value = estimate == null ? '' : (estimate / 10 ** precision).toFixed(precision);
  $('billPaymentNote').hidden = !bill || Boolean(entry) || bill.currency === record.currency;
  $('billPaymentNote').textContent = bill ? 'This bill is in ' + bill.currency + '. Enter the payment amount in ' + record.currency + '.' : '';
  $('entryDialog').showModal();
  name.focus();
}

entryForm.elements.type.addEventListener('change', event => fillCategories(event.target.value));
entryForm.elements.category.addEventListener('change', updateSourceFields);
entryForm.elements.receivedAs.addEventListener('change', updateSourceFields);
$('topAdd').addEventListener('click', () => openEntry());
$('emptyAdd').addEventListener('click', () => openEntry());
entryForm.addEventListener('submit', event => {
  event.preventDefault();
  const fields = new FormData(entryForm);
  const record = current();
  const receivedAs = fields.get('receivedAs');
  if (!Object.hasOwn(transactionSources, receivedAs)) {
    $('entryError').textContent = 'Choose a transaction source.';
    $('entryError').hidden = false;
    return;
  }
  const id = editing ?? billPaymentId ?? crypto.randomUUID();
  if (id.startsWith('bill-') && !['Needs', 'Wants'].includes(fields.get('type'))) {
    $('entryError').textContent = 'Choose an expense type for this bill payment.';
    $('entryError').hidden = false;
    return;
  }
  const entry = { id, date: fields.get('date'), name: fields.get('name').trim(),
    type: fields.get('type'), category: fields.get('category'), amount: minorUnits(fields.get('amount'), record.currency), receivedAs };
  const taxInput = fields.get('taxBasisBdt')?.trim();
  if (entry.type === 'Income' && receivedAs === 'bank' && taxInput) {
    entry.taxBasisBdt = minorUnits(taxInput, 'BDT');
    if (Number.isNaN(entry.taxBasisBdt)) {
      $('entryError').textContent = 'Enter a valid tax amount in BDT, or leave it blank.';
      $('entryError').hidden = false;
      return;
    }
  }
  const entries = editing ? record.entries.map(item => item.id === editing ? entry : item) : [...record.entries, entry];
  const updated = { ...record, entries };
  if (!validateMonth(updated, month)) {
    $('entryError').textContent = 'Enter a description, a positive amount, and a date in this month.';
    $('entryError').hidden = false;
    return;
  }
  $('entryDialog').close();
  if (!isMonthlyWorkspace()) setView('activity', { focus: false });
  if ($('filter').value !== 'all' && $('filter').value !== entry.type) $('filter').value = 'all';
  saveLocal(updated);
  if (view === 'activity' || view === 'overview') {
    ($('edit-transaction-' + id) ?? $('topAdd')).focus({ preventScroll: true });
  }
});

$('deleteEntry').addEventListener('click', () => {
  if (!pendingDelete) {
    pendingDelete = true;
    $('deleteEntry').textContent = 'Confirm delete';
    return;
  }
  $('entryDialog').close();
  deleteTransaction(editing);
});

function deleteTransaction(id) {
  const record = current();
  saveLocal({ ...record, entries: record.entries.filter(entry => entry.id !== id) });
  $('topAdd').focus({ preventScroll: true });
}

const planForm = $('planForm');
$('deleteBudget').addEventListener('click', () => {
  if ($('deleteBudgetNote').hidden) {
    $('deleteBudgetNote').hidden = false;
    $('deleteBudget').textContent = 'Confirm delete';
    return;
  }
  $('planDialog').close();
  saveLocal({ ...current(), priorities: { ...defaultPriorities } });
  $('planSettings').focus({ preventScroll: true });
});
$('currencySelect').replaceChildren(...currencies.map(currency => new Option(currency, currency)));
$('planSettings').addEventListener('click', () => {
  if (!startTracking()) return;
  const record = current();
  const { essentials, emergency, debt, currency } = planForm.elements;
  essentials.value = record.priorities.essentials ? (record.priorities.essentials / 10 ** decimalPlaces(record.currency)).toFixed(decimalPlaces(record.currency)) : '';
  emergency.value = record.priorities.emergency;
  debt.value = record.priorities.debt;
  currency.value = record.currency;
  currency.disabled = record.entries.length > 0;
  $('currencyNote').textContent = currency.disabled ? 'This month’s currency is fixed once transactions are entered.' : 'This becomes the default for new months.';
  $('planError').hidden = true;
  $('deleteBudget').hidden = Object.keys(defaultPriorities).every(key => record.priorities[key] === defaultPriorities[key]);
  $('deleteBudget').textContent = 'Delete inputs';
  $('deleteBudgetNote').hidden = true;
  $('planDialog').showModal();
});
planForm.addEventListener('submit', event => {
  event.preventDefault();
  const record = current();
  const { essentials, emergency, debt, currency } = planForm.elements;
  const selected = currency.disabled ? record.currency : currency.value;
  const value = essentials.value.trim() === '' ? 0 : minorUnits(essentials.value, selected);
  const updated = { ...record, currency: selected, priorities: { essentials: value, emergency: emergency.value, debt: debt.value } };
  if (!validateMonth(updated, month)) {
    $('planError').textContent = 'Enter a valid amount for expected essentials.';
    $('planError').hidden = false;
    return;
  }
  state.currency = selected;
  $('planDialog').close();
  saveLocal(updated);
});

$('planDetails').addEventListener('click', () => {
  const record = current();
  const totals = summarize(record.entries);
  const suggestions = ['auto', 'balanced', 'growth', 'flex'].map(preset => recommend(totals, record.priorities, preset));
  const ruleRows = [];
  const signatures = new Set();
  for (const [index, plan] of suggestions.entries()) {
    const split = plan.percentages.join(' / ');
    if (signatures.has(split)) continue;
    signatures.add(split);
    const row = node('div', null, 'comparison' + (index === 0 ? ' featured' : ''));
    const heading = node('div', null, 'comparison-heading');
    heading.append(node('strong', plan.title));
    if (index === 0) heading.append(node('span', 'Suggested'));
    const targets = node('ul', null, 'comparison-targets');
    targets.replaceChildren(...planLabels.map((label, i) => {
      const item = node('li');
      item.append(node('span', label), node('strong', plan.percentages[i] + '%'));
      if (totals.income) item.append(node('small', money(plan.amounts[i], record.currency)));
      return item;
    }));
    row.append(heading, targets);
    ruleRows.push(row);
  }
  $('compareRows').replaceChildren(...ruleRows);
  $('compareDialog').showModal();
});

$('export').addEventListener('click', () => {
  const record = current();
  const quote = value => '"' + String(value).replaceAll('"', '""') + '"';
  const safeText = text => /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
  const precision = decimalPlaces(record.currency);
  const rows = [
    ['Date', 'Description', 'Type', 'Category', 'Amount', 'Currency', 'Source', 'Tax basis (BDT)'],
    ...record.entries.map(e => [e.date, safeText(e.name), e.type, e.category, (e.amount / 10 ** precision).toFixed(precision), record.currency, transactionSources[e.receivedAs] ?? '',
      e.taxBasisBdt === undefined ? '' : (e.taxBasisBdt / 100).toFixed(2)]),
  ].map(row => row.map(quote).join(','));
  downloadFile('Monthwell-' + month + '.csv', '\uFEFF' + rows.join('\r\n'), 'text/csv;charset=utf-8');
});

function downloadFile(filename, contents, type) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const download = node('a');
  download.href = url;
  download.download = filename;
  document.body.append(download);
  download.click();
  download.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function updateDriveDialog() {
  const folder = state.folder;
  const display = $('selectedFolder');
  const connected = Boolean(driveClient);
  const busy = driveBusy || accountBusy || state.bills.saving || balances.saving;
  display.hidden = !connected;
  if (connected) {
    display.replaceChildren(node('div', 'Google account'), node('strong', driveClient.profile.email));
    if (folder) {
      const folderLink = node('a', 'Open Monthwell folder');
      folderLink.href = folder.url;
      folderLink.target = '_blank';
      folderLink.rel = 'noopener';
      display.append(node('br'), folderLink);
    }
    const monthState = state.months[month];
    if (monthState?.url) {
      const link = node('a', 'Open ' + monthLabel(month) + ' report');
      link.href = monthState.url;
      link.target = '_blank';
      link.rel = 'noopener';
      display.append(node('br'), link);
    }
  } else {
    display.replaceChildren();
  }
  $('driveConnect').hidden = !googleClientId;
  $('driveConnect').disabled = !googleProvider || busy;
  $('driveConnect').textContent = !connected ? 'Connect Google Drive' : reconnect ? 'Reconnect Google' : 'Switch Google account';
  $('signOut').hidden = !connected;
  $('signOut').disabled = busy;
  $('loadDrive').disabled = !folder || busy || reconnect || state.history?.loading === true;
  $('saveDrive').disabled = !connected || busy || reconnect || !state.months[month]?.record;
}

function showDriveStatus(label, tone = 'info') {
  const status = $('driveStatus');
  status.textContent = label;
  status.dataset.tone = tone;
}

function showDriveError(error) {
  if (error.status === 'reauthentication_required') reconnect = true;
  showDriveStatus(error.message, 'error');
  renderDriveLabel();
}

function prepareGoogleProvider() {
  if (googleProvider || providerPromise || !googleClientId) return;
  providerError = '';
  if (persistentGoogle) {
    googleProvider = true;
    return;
  }
  providerPromise = loadGoogleProvider(googleClientId).then(provider => {
    googleProvider = provider;
    if (!driveClient) showDriveStatus('Use your own Google account to save monthly reports.');
  }).catch(error => {
    providerError = error.message;
    showDriveStatus(providerError);
  }).finally(() => {
    providerPromise = null;
    updateDriveDialog();
  });
}

function openDrive() {
  if ($('driveDialog').open) return;
  const folder = state.folder;
  const note = driveClient
    ? reconnect ? 'Your Google session expired. Reconnect to save or load a report.'
      : folder ? 'Save or load the report for ' + monthLabel(month) + '.'
        : 'Your first save creates a Monthwell folder in your Google Drive.'
    : !googleClientId ? 'Google account setup is pending.'
      : googleProvider ? 'Use your own Google account to save monthly reports.'
        : providerError || 'Loading Google sign-in…';
  showDriveStatus(note);
  $('driveDialog').showModal();
  prepareGoogleProvider();
  updateDriveDialog();
}
for (const id of ['openDrive', 'footerDrive']) $(id).addEventListener('click', openDrive);
$('headerDrive').addEventListener('click', () => {
  if ($('headerDrive').dataset.kind === 'save') void saveCurrentMonth();
  else openDrive();
});

function connectDrive(next, openReports) {
  const changed = Boolean(driveClient && driveClient.profile.id !== next.profile.id);
  const newAccount = changed || !driveClient;
  historyController?.abort();
  if (newAccount) {
    state = freshState();
    state.months = readMonthDrafts(next.profile.id);
    const restored = state.months[month] ?? Object.values(state.months)[0];
    if (restored) state.currency = restored.record.currency;
    taxForm.removeAttribute('data-income-year');
    taxForm.reset();
  } else {
    state.history = null;
  }
  driveClient = next;
  failedDrafts.clear();
  balances.connect(next);
  reconnect = false;
  state.started = true;
  announce('');
  if ($('driveDialog').open) $('driveDialog').close();
  if (openReports && newAccount && view === 'overview') setView('history');
  void syncDriveHistory();
  void syncBills();
}

async function restoreDriveConnection() {
  if (!googleClientId || accountBusy || driveClient) return;
  const url = new URL(window.location.href);
  const outcome = url.searchParams.get('google');
  if (outcome) {
    url.searchParams.delete('google');
    window.history.replaceState(window.history.state, '', url);
  }
  accountBusy = true;
  renderDriveLabel();
  try {
    const credentials = await restoreGoogle({ persistent: persistentGoogle, connected: outcome === 'connected' });
    if (credentials) {
      const next = await createGoogleDrive(credentials);
      rememberGoogle(credentials, next.profile.id);
      connectDrive(next, outcome === 'connected');
    }
    if (outcome === 'failed') announce('Google could not finish connecting Drive. Try connecting again.', false, 'error');
    if (outcome === 'cancelled') announce('Google sign-in was cancelled.');
  } catch (error) {
    if (error.status !== 'reauthentication_required') announce(error.message, false, 'error');
  } finally {
    accountBusy = false;
    render();
    updateDriveDialog();
    queueMonthSync();
  }
}

$('driveConnect').addEventListener('click', async () => {
  if (accountBusy || driveBusy || state.bills.saving || balances.saving || !googleProvider) return;
  if (persistentGoogle) {
    if (hasUnbackedDrafts() && !window.confirm('Some changes could not be backed up on this device. Continue to Google sign-in and discard those changes?')) return;
    window.location.assign('/auth/google/start');
    return;
  }
  accountBusy = true;
  showDriveStatus('Choose your Google account…');
  updateDriveDialog();
  renderDriveLabel();
  try {
    const credentials = await authorizeGoogle(googleProvider, googleClientId);
    const next = await createGoogleDrive(credentials);
    if (driveClient && driveClient.profile.id !== next.profile.id && hasUnbackedDrafts() &&
        !window.confirm('Some changes could not be backed up on this device. Switch accounts and discard those changes?')) {
      showDriveStatus('Account switch cancelled. Save your drafts before switching.');
      return;
    }
    rememberGoogle(credentials, next.profile.id);
    connectDrive(next, true);
  } catch (error) {
    showDriveError(error);
  } finally {
    accountBusy = false;
    render();
    updateDriveDialog();
    queueMonthSync();
  }
});

$('signOut').addEventListener('click', async () => {
  if (!driveClient || driveBusy || accountBusy || state.bills.saving || balances.saving) return;
  if (hasUnbackedDrafts() && !window.confirm('Some changes could not be backed up on this device. Sign out and discard those changes?')) return;
  historyController?.abort();
  clearTimeout(monthSyncTimer);
  failedDrafts.clear();
  driveClient = null;
  balances.connect(null);
  reconnect = false;
  state = freshState();
  taxForm.removeAttribute('data-income-year');
  taxForm.reset();
  $('filter').value = 'all';
  $('driveDialog').close();
  accountBusy = true;
  render();
  try {
    await signOutGoogle(persistentGoogle);
    announce('Signed out of Monthwell.');
  } catch {
    announce('Signed out in this browser. Monthwell could not confirm Google sign-out.', false, 'error');
  } finally {
    accountBusy = false;
    render();
  }
});

async function restoreMonth(key, explicit = false) {
  const client = driveClient;
  if (!client || reconnect || (explicit && (driveBusy || accountBusy))) return;
  if (state.readingMonths.has(key)) return;
  const prior = state.months[key];
  if (prior?.dirty && !explicit) return;
  if (explicit && prior?.dirty && !window.confirm('Load the Drive copy and replace the unsaved changes for ' + monthLabel(key) + '?')) return;
  const readingMonths = state.readingMonths;
  if (explicit) {
    driveBusy = true;
    showDriveStatus('Loading ' + monthLabel(key) + '…');
    updateDriveDialog();
  } else {
    readingMonths.add(key);
    render();
  }
  try {
    const folder = await client.getFolder();
    if (driveClient !== client) return;
    state.folder = folder;
    const result = folder ? await loadReport(client, folder, key) : null;
    if (driveClient !== client || state.months[key] !== prior) return;
    if (!result?.record) {
      if (explicit) showDriveStatus('No saved report for ' + monthLabel(key) + ' in your Drive.');
      return;
    }
    if (Object.keys(state.months).length === 0) state.currency = result.record.currency;
    state.months[key] = { record: result.record, revision: result.revision, url: result.url, dirty: false };
    clearMonthDraft(client.profile.id, key, prior?.draftId);
    failedDrafts.delete(key);
    if (month === key) render();
    if (explicit) showDriveStatus('Loaded ' + monthLabel(key) + ' from Drive.');
  } catch (error) {
    if (driveClient !== client) return;
    if (explicit) showDriveError(error);
    else {
      if (error.status === 'reauthentication_required') {
        reconnect = true;
        renderDriveLabel();
      }
      if (month === key) announce(error.message, false, 'error');
    }
  } finally {
    if (explicit) driveBusy = false;
    else readingMonths.delete(key);
    if (client === driveClient && month === key) render();
    updateDriveDialog();
    queueMonthSync();
  }
}

$('loadDrive').addEventListener('click', () => { void restoreMonth(month, true); });
$('saveDrive').addEventListener('click', () => { void saveCurrentMonth(); });
function saveCurrentMonth() {
  return saveMonth(month);
}

async function saveMonth(key, automatic = false) {
  const prior = state.months[key];
  if (driveBusy || accountBusy || !driveClient || reconnect || monthIsLoading(key) || !prior?.record ||
      (automatic && (!prior.dirty || navigator.onLine === false || nextSyncTime(key, prior) > Date.now()))) return;
  const client = driveClient;
  const account = client.profile.id;
  driveBusy = true;
  savingMonth = key;
  showDriveStatus('Saving ' + monthLabel(key) + '…');
  updateDriveDialog();
  renderDriveLabel();
  try {
    const retryRevisions = prior.retryRevisions ?? [];
    if (prior.dirty) {
      const revision = await monthlyRevision(prior.record);
      const attempted = [...new Set([...retryRevisions, revision])].slice(-8);
      const draft = state.months[key];
      draft.retryRevisions = attempted;
      if (draft.backedUp) writeMonthDraft(account, draft, draft.draftId);
    }
    const result = await saveReport(client, prior.record, prior.revision, retryRevisions);
    if (driveClient !== client) return;
    state.folder = result.folder;
    const latest = state.months[key];
    const current = latest === prior;
    if (current) {
      clearMonthDraft(account, key, prior.draftId);
      state.months[key] = { record: prior.record, revision: result.revision, url: result.url, dirty: false };
    } else {
      latest.revision = result.revision;
      latest.url = result.url;
      latest.retryRevisions = [];
      if (latest.backedUp) latest.backedUp = writeMonthDraft(account, latest, latest.draftId);
    }
    failedDrafts.delete(key);
    showDriveStatus(current ? 'Saved ' + monthLabel(key) + ' to Google Drive.' : 'Syncing your latest changes…');
    if (current && (!automatic || key === month)) announce(monthLabel(key) + ' saved to Google Drive.', true, 'success');
  } catch (error) {
    if (driveClient === client) {
      const last = failedDrafts.get(key);
      const attempts = last?.draftId === prior.draftId ? last.attempts + 1 : 1;
      const retry = prior.dirty && ['upstream_error', 'rate_limited'].includes(error.status);
      const retryAt = retry ? Date.now() + Math.min(3_000 * 2 ** (attempts - 1), 60_000) : Infinity;
      failedDrafts.set(key, { draftId: prior.draftId, attempts, retryAt });
      const draft = state.months[key];
      const recovery = draft?.backedUp ? ' Your changes are saved on this device.' : '';
      const message = retry ? 'Google Drive is temporarily unavailable. Monthwell will retry.' :
        error.message || 'The month couldn’t be saved. Try again.';
      showDriveError(error);
      showDriveStatus(message + recovery, 'error');
      if (!$('driveDialog').open && (!automatic || attempts === 1)) announce(message + recovery, false, 'error');
    }
  } finally {
    driveBusy = false;
    savingMonth = null;
    render();
    updateDriveDialog();
    queueMonthSync();
  }
}

const balances = setupBalanceView({
  $, node, icon, money, openDrive,
  todayMonth: () => localDate().slice(0, 7),
  viewDps: () => {
    balances.selectTab('savings');
    setView('balances');
  },
  driveStatus: () => ({ busy: driveBusy || accountBusy, expired: reconnect, currency: current().currency }),
  onSaved(folder, message) {
    state.folder = folder;
    announce(message);
  },
  onExpired() {
    reconnect = true;
    renderDriveLabel();
  },
});
$('viewBalanceSummary').addEventListener('click', () => setView('balances'));
setView(viewFromLocation(), { push: false, focus: false });
prepareGoogleProvider();
void restoreDriveConnection();
