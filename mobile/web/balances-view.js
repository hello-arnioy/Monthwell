import { currencies, decimalPlaces, minorUnits } from './budget.js';
import { balanceAmount, balanceTotals, balanceTypes, bondValue, changeDpsPayment, dpsDue, loadBalances, saveBalances, validBalance } from './balances.js';
import { bondDigits, scanPrizeBond } from './prize-bonds.js';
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

const installmentMonth = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const formatMonth = month => installmentMonth.format(new Date(month + '-01T00:00:00Z'));

export function setupBalanceView({ $, node, icon, money, openDrive, driveStatus, onSaved, onExpired, todayMonth, viewDps }) {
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
  let paymentId;
  let scanRequest = 0;
  const paymentDialog = $('dpsDialog');
  const paymentForm = $('dpsForm');
  const tabs = [...view.querySelectorAll('[data-balance-tab]')];
  $('viewDps').addEventListener('click', viewDps);

  function selectTab(group, focus = false) {
    for (const tab of tabs) {
      const selected = tab.dataset.balanceTab === group;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      $(tab.getAttribute('aria-controls')).hidden = !selected;
      if (selected && focus) tab.focus();
    }
  }

  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener('click', () => selectTab(tab.dataset.balanceTab));
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
        (index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
      selectTab(tabs[next].dataset.balanceTab, true);
    });
  }

  function connect(drive) {
    session = { drive, entries: [], revision: null, loaded: false, loading: false, saving: false, error: '' };
    editing = null;
    paymentId = null;
    scanRequest++;
    if (dialog.open) dialog.close();
    if (paymentDialog.open) paymentDialog.close();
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
    const value = node('strong', formatted(entry, balanceAmount(entry)), 'balance-row-amount');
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
    if (entry.type === 'prizebond') notes.push(entry.series + ' ' + entry.serial);
    if (entry.date && (entry.kind === 'savings' || entry.balance > 0)) {
      notes.push((entry.kind === 'debt' ? 'Due ' : 'Matures ') + dateFormat.format(new Date(entry.date + 'T00:00:00Z')));
    }
    if (notes.length) row.append(node('small', notes.join(' · '), 'balance-row-note'));
    if (entry.type === 'dps') {
      const month = todayMonth();
      const paid = entry.payments?.find(payment => payment.month === month);
      const due = dpsDue(entry, month);
      const latest = entry.payments?.reduce((last, payment) => !last || payment.month > last.month ? payment : last, null);
      const period = node('div', null, 'dps-period');
      const status = node('span', paid ? 'Paid · ' + formatted(entry, paid.amount) :
        !session.drive ? 'No payment recorded' : due ? 'Payment due' : 'No payment scheduled', 'dps-status');
      status.dataset.state = paid ? 'paid' : due && session.drive ? 'due' : 'inactive';
      period.append(node('strong', formatMonth(month)), status);
      if (!paid && latest) period.append(node('small', 'Last paid ' + formatMonth(latest.month), 'dps-last-paid'));
      row.append(period);
      if (!session.drive) return row;
      const actions = node('div', null, 'dps-actions');
      if (due || paid) {
        const action = node('button', paid ? 'Edit ' + formatMonth(month) + ' payment' : 'Confirm ' + formatMonth(month) + ' payment', 'button light');
        action.type = 'button';
        action.disabled = disabled;
        action.addEventListener('click', () => openPayment(entry, month));
        actions.append(action);
      }
      if (entry.monthly > 0 && !due && !paid && entry.starts > month) {
        actions.append(node('small', 'Payments start ' + formatMonth(entry.starts), 'field-note'));
      }
      if (entry.payments?.length) {
        const history = node('details', null, 'dps-history');
        history.append(node('summary', 'Installment history (' + entry.payments.length + ')'));
        const list = node('ul');
        for (const payment of [...entry.payments].sort((a, b) => b.month.localeCompare(a.month))) {
          const item = node('li');
          const edit = node('button', formatMonth(payment.month) + ' · ' + formatted(entry, payment.amount), 'text-button');
          edit.type = 'button';
          edit.disabled = disabled;
          edit.addEventListener('click', () => openPayment(entry, payment.month));
          item.append(edit);
          list.append(item);
        }
        history.append(list);
        actions.append(history);
      }
      if (actions.childElementCount) row.append(actions);
    }
    return row;
  }

  function render() {
    const { busy, expired, currency } = driveStatus();
    const { drive, entries, loaded, loading, saving, error } = session;
    const overview = !$('overview').hidden;
    const due = overview && drive && loaded && !expired ? entries.filter(entry => dpsDue(entry, todayMonth())) : [];
    $('dpsReminder').hidden = !due.length;
    $('dpsReminderText').textContent = due.length === 1
      ? due[0].name + ' · ' + formatted(due[0], due[0].monthly)
      : due.length + ' installments to review';
    if (view.hidden && !overview) return;
    if (drive && !loaded && !loading && !error && !busy && !expired) {
      void refresh();
      return;
    }
    if (view.hidden) return;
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
    const fields = form.elements;
    const type = fields.type.value;
    const bond = type === 'prizebond';
    const dps = type === 'dps';
    const showMonthly = debt || dps;
    const showDate = debt || dps || type === 'fdr';
    if (bond) fields.currency.value = 'BDT';
    const precision = decimalPlaces(fields.currency.value);
    for (const field of [fields.balance, fields.monthly]) field.placeholder = precision ? '0.00' : '0';
    $('balanceNameField').hidden = fields.name.disabled = bond;
    $('balanceAmountField').hidden = fields.balance.disabled = bond;
    fields.currency.disabled = bond || Boolean(editing?.payments?.length);
    fields.type.disabled = Boolean(editing?.payments?.length) || editing?.type === 'prizebond';
    $('balanceAmountLabel').textContent = debt ? 'Outstanding balance' : dps ? 'Opening balance before tracked payments' : 'Current balance';
    $('balanceMonthlyLabel').textContent = debt ? (['loan', 'emi'].includes(type) ? 'Monthly installment (EMI)' : 'Monthly repayment') : 'Monthly deposit';
    $('balanceMonthlyNote').textContent = debt ? 'Leave blank if there is no monthly payment.' : 'Monthwell asks you to confirm this amount each month.';
    $('balanceMonthlyField').hidden = $('balanceMonthlyNote').hidden = fields.monthly.disabled = !showMonthly;
    fields.monthly.required = dps;
    $('balanceDateLabel').textContent = debt ? 'Next due date (optional)' : 'Maturity date (optional)';
    $('balanceDateField').hidden = fields.date.disabled = !showDate;
    $('balanceStartField').hidden = fields.starts.disabled = !dps;
    fields.starts.required = dps;
    $('prizeBondFields').hidden = !bond;
    for (const field of [fields.series, fields.serial]) field.disabled = !bond;
    $('prizeBondPhoto').disabled = !bond;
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
    fields.starts.value = editing?.starts || todayMonth();
    fields.series.value = editing?.series ?? '';
    fields.serial.value = editing?.serial ?? '';
    scanRequest++;
    $('prizeBondScanNote').textContent = 'Choose a close-up of the series and number, or type them below.';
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
    (fields.name.disabled ? fields.series : fields.name).focus();
  }

  function showError(message) {
    $('balanceError').textContent = message;
    $('balanceError').hidden = false;
  }

  async function persist(entries, activeDialog, activeForm, errorNode, message) {
    const active = session;
    if (active.saving || active.error || driveStatus().expired) return;
    active.saving = true;
    errorNode.hidden = true;
    if (activeDialog === dialog) $('balanceSaving').hidden = false;
    for (const control of activeForm.elements) control.disabled = true;
    render();
    try {
      const result = await saveBalances(active.drive, entries, active.revision);
      if (session !== active) return;
      Object.assign(active, result);
      activeDialog.close();
      onSaved(result.folder, message);
    } catch (error) {
      if (session !== active) return;
      if (error.status === 'reauthentication_required') onExpired();
      if (error.status === 'balance_conflict') active.error = error.message;
      errorNode.textContent = error.message || 'The record could not be saved.';
      errorNode.hidden = false;
    } finally {
      active.saving = false;
      $('balanceSaving').hidden = true;
      for (const control of activeForm.elements) control.disabled = false;
      if (activeDialog === dialog) updateFields();
      render();
    }
  }

  function store(entry) {
    if (entry?.type === 'prizebond' && session.entries.some(item => item.id !== entry.id && item.type === entry.type &&
        item.serial === entry.serial && item.series === entry.series)) {
      return showError('That prize bond is already in your savings.');
    }
    const entries = editing ? session.entries.flatMap(item => item.id === entryId ? (entry ? [entry] : []) : [item]) :
      [...session.entries, entry];
    const label = kind === 'debt' ? 'Debt' : entry?.type === 'prizebond' || editing?.type === 'prizebond' ? 'Prize bond' : 'Savings';
    void persist(entries, dialog, form, $('balanceError'), entry ? label + ' saved to Google Drive.' : label + ' removed.');
  }

  function openPayment(entry, month) {
    if (driveStatus().expired) return openDrive();
    if (session.saving || driveStatus().busy) return;
    const fields = paymentForm.elements;
    paymentId = entry.id;
    fields.month.max = todayMonth();
    fields.month.value = month;
    $('dpsName').textContent = entry.name;
    updatePaymentFields();
    paymentDialog.showModal();
  }

  function updatePaymentFields() {
    const entry = session.entries.find(item => item.id === paymentId);
    if (!entry) return;
    const fields = paymentForm.elements;
    const existing = entry.payments?.find(payment => payment.month === fields.month.value);
    const precision = decimalPlaces(entry.currency);
    fields.amount.value = ((existing?.amount ?? entry.monthly) / 10 ** precision).toFixed(precision);
    $('dpsAmountLabel').textContent = 'Amount paid (' + entry.currency + ')';
    $('dpsTitle').textContent = existing ? 'Edit DPS payment' : 'Confirm DPS payment';
    $('saveDpsPayment').textContent = existing ? 'Save changes' : 'Confirm payment';
    $('deleteDpsPayment').hidden = !existing;
    $('dpsError').hidden = true;
  }

  function updatePayment(remove) {
    const entry = session.entries.find(item => item.id === paymentId);
    if (!entry || session.saving || !paymentForm.reportValidity()) return;
    const fields = paymentForm.elements;
    const month = fields.month.value;
    if (remove && !window.confirm('Delete the DPS payment for ' + formatMonth(month) + '?')) return;
    try {
      const updated = changeDpsPayment(entry, month, remove ? null : minorUnits(fields.amount.value, entry.currency), todayMonth());
      const entries = session.entries.map(item => item.id === paymentId ? updated : item);
      const message = remove ? 'DPS payment removed.' : 'DPS payment for ' + formatMonth(month) + ' saved.';
      void persist(entries, paymentDialog, paymentForm, $('dpsError'), message);
    } catch (error) {
      $('dpsError').textContent = error.message;
      $('dpsError').hidden = false;
    }
  }

  paymentForm.elements.month.addEventListener('change', updatePaymentFields);
  paymentForm.addEventListener('submit', event => {
    event.preventDefault();
    updatePayment(false);
  });
  paymentDialog.addEventListener('cancel', event => { if (session.saving) event.preventDefault(); });
  $('deleteDpsPayment').addEventListener('click', () => updatePayment(true));
  $('prizeBondPhoto').addEventListener('change', async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    const request = ++scanRequest;
    const note = $('prizeBondScanNote');
    note.textContent = 'Reading the photo on this device…';
    try {
      const matches = await scanPrizeBond(file);
      if (request !== scanRequest || !dialog.open || form.elements.type.value !== 'prizebond') return;
      if (matches.length === 1) {
        form.elements.serial.value = matches[0].serial;
        if (matches[0].series) form.elements.series.value = matches[0].series;
        note.textContent = 'Check the series and number against the bond before saving.';
      } else {
        note.textContent = matches.length ? 'The photo has several possible numbers. Try a close-up or enter the number manually.' :
          'The number could not be read. Try a clearer photo or enter it manually.';
      }
    } catch (error) {
      if (request === scanRequest && dialog.open) note.textContent = error.message || 'Could not scan. Enter the number manually.';
    } finally {
      if (request === scanRequest) event.target.value = '';
    }
  });

  for (const [group, button] of Object.entries(addButtons)) button.addEventListener('click', () => openForm(group));
  $('refreshBalances').addEventListener('click', () => { void refresh(); });
  form.elements.type.addEventListener('change', updateFields);
  form.elements.currency.addEventListener('change', updateFields);
  dialog.addEventListener('cancel', event => { if (session.saving) event.preventDefault(); });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const fields = form.elements;
    const type = fields.type.value;
    const currency = fields.currency.value;
    const monthly = fields.monthly.disabled ? '' : fields.monthly.value.trim();
    const entry = {
      id: entryId, kind, type, name: fields.name.value.trim(), currency,
      balance: minorUnits(fields.balance.value, currency),
      monthly: monthly ? minorUnits(monthly, currency) : 0, date: fields.date.disabled ? '' : fields.date.value,
    };
    if (type === 'dps') {
      if (!entry.monthly) return showError('Enter a monthly deposit amount greater than zero.');
      entry.starts = fields.starts.value;
      entry.payments = editing?.payments ?? [];
    }
    if (type === 'prizebond') {
      Object.assign(entry, { name: '৳100 prize bond', balance: bondValue, currency: 'BDT',
        series: fields.series.value.trim().normalize('NFC').toUpperCase(), serial: bondDigits(fields.serial.value).replace(/\s+/g, '') });
      if (!validBalance(entry)) return showError('Enter the series and all seven digits as printed on the bond.');
    }
    if (!validBalance(entry)) return showError('Check the name, amounts, and the start or maturity dates.');
    store(entry);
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
  return { connect, render, selectTab, get saving() { return session.saving; } };
}
