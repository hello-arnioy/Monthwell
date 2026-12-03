export const categories = {
  Income: ['Salary', 'Freelance', 'Business', 'Other income'],
  Needs: ['Housing', 'Groceries', 'Utilities', 'Transport', 'Healthcare', 'Minimum debt payment', 'Other essentials'],
  Wants: ['Dining out', 'Shopping', 'Entertainment', 'Travel', 'Other lifestyle'],
  Savings: ['Emergency fund', 'Extra debt repayment', 'Savings', 'Investment'],
};

export const transactionSources = { bank: 'Bank account', cash: 'Cash', other: 'Other' };

export const currencies = ['BDT', 'USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD', 'JPY', 'SGD', 'AED'];
export const monthPattern = /^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/;
export const defaultPriorities = { essentials: 0, emergency: 'unknown', debt: 'unknown' };

export function summarize(entries) {
  const totals = { income: 0, needs: 0, wants: 0, savings: 0, invested: 0 };
  for (const entry of entries) {
    totals[entry.type.toLowerCase()] += entry.amount;
    if (entry.category === 'Investment') totals.invested += entry.amount;
  }
  totals.expenses = totals.needs + totals.wants;
  totals.balance = totals.income - totals.expenses - totals.savings;
  return totals;
}

export function recommend(totals, priorities, preset = 'auto') {
  const essentials = Math.max(totals.needs, priorities.essentials);
  const knownRatio = totals.income ? Math.ceil(essentials * 100 / totals.income) : 0;
  let [needs, wants, future] = [50, 30, 20];
  let title = 'Balanced budget';
  let reason = 'A starting split for essentials, flexible spending, and long-term goals.';
  if (preset === 'growth') {
    [needs, wants, future] = [50, 20, 30];
    title = 'Savings focus';
    reason = 'A larger share goes toward future goals when essentials leave room.';
  } else if (preset === 'flex') {
    [needs, wants, future] = [70, 20, 10];
    title = 'Essentials first';
    reason = 'More room for essential bills, with a smaller future goals target.';
  } else if (preset === 'auto' && knownRatio > 50) {
    [needs, wants, future] = [Math.min(100, Math.max(60, Math.ceil(knownRatio / 5) * 5)), 0, 0];
    future = Math.min(20, Math.floor((100 - needs) / 2));
    wants = 100 - needs - future;
    title = 'Essentials first';
    reason = 'Your essential costs take a larger share of income, so the plan gives those bills more room.';
  } else if (preset === 'auto' && knownRatio > 0 && knownRatio <= 40 && priorities.emergency === 'ready' && priorities.debt === 'no') {
    [needs, wants, future] = [50, 20, 30];
    title = 'Savings focus';
    reason = 'Your essentials leave room for a larger future goals target.';
  }
  if (totals.income && essentials >= totals.income) {
    reason = essentials > totals.income ? 'Your essential costs exceed your income. The plan prioritizes those bills.' : 'Your essential costs use all of this month’s income.';
    [needs, wants, future] = [100, 0, 0];
    title = 'Essentials first';
  }
  const available = Math.max(0, totals.income);
  const forNeeds = Math.floor(available * needs / 100);
  const forWants = Math.floor(available * wants / 100);
  const forFuture = future ? available - forNeeds - forWants : 0;
  const amounts = [forNeeds + (future ? 0 : available - forNeeds - forWants), forWants, forFuture];
  const investmentReady = priorities.emergency === 'ready' && priorities.debt === 'no';
  const otherGoals = totals.savings - totals.invested;
  const cashForGoals = available - essentials - Math.max(forWants, totals.wants);
  const investment = investmentReady ? Math.max(0, Math.min(forFuture, cashForGoals) - otherGoals) : 0;
  let priority = 'Add your emergency savings and debt status to see an investing target.';
  if (priorities.debt === 'yes') priority = 'Use your future goals allocation for emergency savings and extra payments on high-interest debt.';
  else if (priorities.emergency === 'building') priority = 'Use your future goals allocation to build your emergency fund.';
  else if (investmentReady && investment > 0) priority = 'This target accounts for planned spending and savings already set aside for other goals.';
  else if (investmentReady) priority = 'Spending and other savings goals use the available room in this month’s budget.';
  return { title, reason, percentages: [needs, wants, future], amounts, investment, priority };
}

export function validateMonth(record, month) {
  if (!record || record.month !== month || !monthPattern.test(month) || !currencies.includes(record.currency)) return false;
  if (!record.priorities || !['unknown', 'building', 'ready'].includes(record.priorities.emergency) ||
      !['unknown', 'yes', 'no'].includes(record.priorities.debt) ||
      !Number.isSafeInteger(record.priorities.essentials) || record.priorities.essentials < 0 || record.priorities.essentials > 1e10) return false;
  if (!Array.isArray(record.entries) || record.entries.length > 500) return false;
  const ids = new Set();
  return record.entries.every(entry => {
    if (!entry || typeof entry.id !== 'string' || !/^[A-Za-z0-9-]{1,60}$/.test(entry.id) || ids.has(entry.id)) return false;
    ids.add(entry.id);
    if (typeof entry.date !== 'string' || !entry.date.startsWith(month + '-') || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) return false;
    if (entry.receivedAs !== undefined && (!Object.hasOwn(transactionSources, entry.receivedAs) ||
        (entry.receivedAs === 'other' && entry.type !== 'Income'))) return false;
    if (entry.taxBasisBdt !== undefined && (entry.type !== 'Income' || entry.receivedAs !== 'bank' ||
        !Number.isSafeInteger(entry.taxBasisBdt) || entry.taxBasisBdt < 0 || entry.taxBasisBdt > 1e10)) return false;
    const date = new Date(entry.date);
    if (isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== entry.date) return false;
    return typeof entry.type === 'string' && Object.hasOwn(categories, entry.type) &&
      categories[entry.type].includes(entry.category) && typeof entry.name === 'string' &&
      entry.name.trim().length > 0 && entry.name.length <= 100 &&
      Number.isSafeInteger(entry.amount) && entry.amount > 0 && entry.amount <= 1e10;
  });
}

export function decimalPlaces(currency) {
  return currency === 'JPY' ? 0 : 2;
}

export function minorUnits(value, currency) {
  const decimals = decimalPlaces(currency);
  const input = String(value).trim();
  const pattern = decimals ? /^\d+(?:\.\d{1,2})?$/ : /^\d+$/;
  if (!pattern.test(input)) return NaN;
  const [whole, fraction = ''] = input.split('.');
  const result = Number(whole) * 10 ** decimals + Number(fraction.padEnd(decimals, '0'));
  return Number.isSafeInteger(result) && result <= 1e10 ? result : NaN;
}
