import { currencies, decimalPlaces, minorUnits } from './budget.js';
import { balanceTotals, balanceTypes, loadBalances, saveBalances, validBalance } from './balances.js';
import { newEntryId } from './ids.js';

const sampleBalances = [
  ['debt', 'loan', 'Education loan', 180000, 8500, ''],
  ['debt', 'debt', 'Credit card', 18000, 2000, ''],
  ['debt', 'due', 'Unpaid service charge', 2400, 0, ''],
  ['savings', 'savings', 'Emergency savings', 65000, 0, ''],
  ['savings', 'dps', 'Monthly savings plan', 42000, 3500, ''],
  ['savings', 'fdr', 'Fixed deposit', 125000, 0, ''],
].map(([kind, type, name, balance, monthly, date]) => ({
  kind, type, name, balance: balance * 100, monthly: monthly * 100, currency: 'BDT', date,
}));
const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' });

export function setupBalanceView({ $, node, icon, money, openDrive, driveStatus, onSaved, onExpired }) {
  const view = $('balancesView');
  const dialog = $('balanceDialog');
  const form = $('balanceForm');
  const addButtons = { debt: $('addDebt'), savings: $('addSavings') };
  const listIds = { debt: 'debtBalances', savings: 'savingsBalances' };
  let session;
  let kind;
  let editing;
  let entryId;
  let confirmingDelete;

  function connect(drive) {
    session = { drive, entries: [], revision: null, loaded: false, loading: false, saving: false, error: '' };
    editing = null;
    for (const id of [...Object.values(listIds), 'debtBalanceTotal', 'installmentTotal', 'savingsBalanceTotal']) {
      $(id).replaceChildren();
    }
  }
  connect(null);
  form.elements.currency.replaceChildren(...currencies.map(key => new Option(key, key)));

  function formatted(entry, amount) {
    return money(amount, entry.currency) + ' ' + entry.currency;
  }

  function renderAmount(id, totals, currency) {
    const values = totals.size ? totals : new Map([[currency, 0]]);
    $(id).replaceChildren(...[...values.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([code, amount]) => {
      const line = node('li');
      line.append(node('strong', money(amount, code)), node('span', code));
      return line;
    }));
  }

  function renderEntry(entry, disabled) {
    const row = node('li', null, 'balance-row');
    const title = node('div', null, 'balance-row-title');
    const details = [balanceTypes[entry.kind][entry.type]];
    if (entry.kind === 'debt' && entry.balance === 0) details.push('Paid off');
    title.append(node('strong', entry.name), node('span', details.join(' · ')));
    const value = node('strong', formatted(entry, entry.balance), 'balance-row-amount');
    row.append(title, value);
    if (session.drive) {
      const edit = icon(node('button', null, 'icon-button'), 'edit');
      edit.type = 'button';
      edit.title = 'Edit ' + entry.name;
      edit.setAttribute('aria-label', 'Edit ' + entry.name);
      edit.disabled = disabled;
      edit.addEventListener('click', () => openForm(entry.kind, entry));
      row.append(edit);
    }
    const notes = [];
    if (entry.monthly > 0 && (entry.kind === 'savings' || entry.balance > 0)) {
      notes.push(formatted(entry, entry.monthly) + (entry.kind === 'savings' ? ' monthly deposit' : ' / month'));
    }
    if (entry.date && (entry.kind === 'savings' || entry.balance > 0)) {
      notes.push((entry.kind === 'debt' ? 'Due ' : 'Matures ') + dateFormat.format(new Date(entry.date + 'T00:00:00Z')));
    }
    if (notes.length) row.append(node('small', notes.join(' · '), 'balance-row-note'));
    return row;
  }

  function render() {
    if (view.hidden) return;
    const { busy, expired, currency } = driveStatus();
    const { drive, entries, loaded, loading, saving, error } = session;
    if (drive && !loaded && !loading && !error && !busy && !expired) {
      void refresh();
      return;
    }
    const data = drive ? entries : sampleBalances;
    const available = !drive || loaded;
    const disabled = busy || saving || loading || Boolean(drive && !expired && (!loaded || error));
    $('refreshBalances').hidden = !drive;
    $('refreshBalances').disabled = busy || loading || saving || expired;
    $('balancesStatus').textContent = !drive ? 'Sample balances. Connect Google Drive to add your own.' :
      loading ? 'Loading your balances from Drive…' : expired ? 'Reconnect Google Drive to continue.' :
        loaded ? 'Update balances here as you repay debts or add to savings.' : '';
    $('balancesNotice').hidden = !error;
    $('balancesNotice').textContent = error;
    $('balanceMetrics').hidden = !available;
    if (available) {
      const totals = balanceTotals(data);
      renderAmount('debtBalanceTotal', totals.debt, currency);
      renderAmount('installmentTotal', totals.installments, currency);
      renderAmount('savingsBalanceTotal', totals.savings, currency);
    }
    for (const [group, id] of Object.entries(listIds)) {
      const entriesInGroup = data.filter(entry => entry.kind === group).sort((a, b) => a.name.localeCompare(b.name));
      addButtons[group].disabled = disabled;
      $(id).replaceChildren(...entriesInGroup.map(entry => renderEntry(entry, disabled)));
      $(id + 'Empty').hidden = !available || entriesInGroup.length > 0;
    }
  }

  async function refresh() {
    const request = session;
    const { drive } = request;
    if (!drive || request.loading || request.saving || driveStatus().expired) return;
    request.loading = true;
    request.error = '';
    render();
    try {
      Object.assign(request, await loadBalances(drive), { loaded: true });
    } catch (error) {
      if (request === session && error.status === 'reauthentication_required') onExpired();
      request.error = error.message || 'Balances could not be loaded. Try refreshing.';
    } finally {
      request.loading = false;
      if (request === session) render();
    }
  }

  function updateFields() {
    const debt = kind === 'debt';
    const type = form.elements.type.value;
    const showMonthly = debt || type === 'dps';
    const showDate = debt || type !== 'savings';
    const precision = decimalPlaces(form.elements.currency.value);
    for (const field of [form.elements.balance, form.elements.monthly]) field.placeholder = precision ? '0.00' : '0';
    $('balanceMonthlyLabel').textContent = debt ? (['loan', 'emi'].includes(type) ? 'Monthly installment (EMI)' : 'Monthly repayment') : 'Monthly deposit';
    $('balanceMonthlyNote').textContent = debt ? 'Leave blank if there is no monthly payment.' : 'Enter the amount you deposit each month, if applicable.';
    $('balanceMonthlyField').hidden = $('balanceMonthlyNote').hidden = !showMonthly;
    $('balanceDateLabel').textContent = debt ? 'Next due date (optional)' : 'Maturity date (optional)';
    $('balanceDateField').hidden = !showDate;
    form.elements.monthly.disabled = !showMonthly;
    form.elements.date.disabled = !showDate;
  }

  function openForm(group, entry) {
    const { busy, expired, currency } = driveStatus();
    if (!session.drive || expired) return openDrive();
    if (busy || !session.loaded || session.loading || session.saving || session.error) return;
    kind = group;
    editing = entry ?? null;
    entryId = editing?.id ?? newEntryId();
    confirmingDelete = false;
    form.reset();
    const fields = form.elements;
    fields.type.replaceChildren(...Object.entries(balanceTypes[kind]).map(([value, label]) => new Option(label, value)));
    if (editing) fields.type.value = editing.type;
    fields.currency.value = editing?.currency ?? currency;
    const decimals = decimalPlaces(fields.currency.value);
    fields.name.value = editing?.name ?? '';
    fields.name.placeholder = kind === 'debt' ? 'e.g. Education loan' : 'e.g. Emergency savings';
    fields.balance.value = editing ? (editing.balance / 10 ** decimals).toFixed(decimals) : '';
    fields.monthly.value = editing?.monthly ? (editing.monthly / 10 ** decimals).toFixed(decimals) : '';
    fields.date.value = editing?.date ?? '';
    $('balanceFormTitle').textContent = (editing ? 'Edit ' : 'Add ') + kind;
    $('balanceFormDescription').textContent = kind === 'debt' ? 'Enter the amount you still owe.' : 'Enter how much you have saved so far.';
    $('balanceAmountLabel').textContent = kind === 'debt' ? 'Outstanding balance' : 'Current balance';
    $('saveBalance').textContent = 'Save ' + kind;
    $('deleteBalance').hidden = !editing;
    $('deleteBalance').textContent = 'Delete';
    $('balanceDeleteNote').hidden = true;
    $('balanceError').hidden = true;
    updateFields();
    dialog.showModal();
    fields.name.focus();
  }

  function showError(message) {
    $('balanceError').textContent = message;
    $('balanceError').hidden = false;
  }

  async function store(entry) {
    if (session.saving || session.error || driveStatus().expired) return;
    const { drive, revision, entries } = session;
    const updated = [...entries];
    if (editing) {
      const index = updated.findIndex(item => item.id === entryId);
      if (index === -1) return showError('This record is no longer in the list. Close this form and refresh.');
      if (entry) updated[index] = entry;
      else updated.splice(index, 1);
    } else {
      updated.push(entry);
    }
    session.saving = true;
    $('balanceError').hidden = true;
    $('balanceSaving').hidden = false;
    for (const control of form.elements) control.disabled = true;
    try {
      const result = await saveBalances(drive, updated, revision);
      Object.assign(session, result);
      dialog.close();
      const label = kind === 'debt' ? 'Debt' : 'Savings';
      onSaved(result.folder, entry ? label + ' saved to Google Drive.' : label + ' removed.');
    } catch (error) {
      if (error.status === 'reauthentication_required') onExpired();
      if (error.status === 'balance_conflict') session.error = error.message;
      showError(error.message || 'The record could not be saved.');
    } finally {
      session.saving = false;
      $('balanceSaving').hidden = true;
      for (const control of form.elements) control.disabled = false;
      updateFields();
      render();
    }
  }

  for (const [group, button] of Object.entries(addButtons)) button.addEventListener('click', () => openForm(group));
  $('refreshBalances').addEventListener('click', () => { void refresh(); });
  form.elements.type.addEventListener('change', updateFields);
  form.elements.currency.addEventListener('change', updateFields);
  dialog.addEventListener('cancel', event => { if (session.saving) event.preventDefault(); });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const fields = new FormData(form);
    const currency = fields.get('currency');
    const monthly = fields.get('monthly')?.trim();
    const entry = {
      id: entryId, kind, type: fields.get('type'), name: fields.get('name').trim(), currency,
      balance: minorUnits(fields.get('balance'), currency),
      monthly: monthly ? minorUnits(monthly, currency) : 0, date: fields.get('date') ?? '',
    };
    if (!validBalance(entry)) return showError('Enter a name, valid amounts of zero or more, and a valid date if provided.');
    void store(entry);
  });
  $('deleteBalance').addEventListener('click', () => {
    if (confirmingDelete) {
      void store(null);
      return;
    }
    confirmingDelete = true;
    $('deleteBalance').textContent = 'Confirm delete';
    $('balanceDeleteNote').hidden = false;
  });
  return { connect, render, get saving() { return session.saving; } };
}
