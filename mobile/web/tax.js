import { monthPattern } from './budget.js';

export const taxpayerCategories = {
  general: 'General',
  senior: 'Woman or aged 65+',
  disabled: 'Person with a disability or third-gender taxpayer',
  gazetted: 'Gazetted war-wounded freedom fighter or injured July Warrior',
};
export const defaultTaxProfile = { category: 'general', dependents: 0, newTaxpayer: false };

const taka = 100;
const salaryExemptionCap = 500_000 * taka;
const standardBands = [[300_000, 10], [400_000, 15], [500_000, 20], [2_000_000, 25]];
const bands2026 = [...standardBands, [Infinity, 30]];

// Finance Act 2026, Schedule 2, Part 1 (A–C). Income year precedes the assessment year.
const rules2026 = { thresholds: [400_000, 450_000, 525_000, 550_000], bands: bands2026 };
const rules2028 = { thresholds: [450_000, 500_000, 575_000, 600_000], bands: [...standardBands, [26_350_000, 30], [Infinity, 35]] };
const rules2030 = { thresholds: [500_000, 550_000, 625_000, 650_000], bands: [...standardBands, [26_300_000, 30], [Infinity, 35]] };
const schedules = { 2026: rules2026, 2027: rules2026, 2028: rules2028, 2029: rules2028, 2030: rules2030 };

export function bangladeshIncomeYear(month) {
  if (!monthPattern.test(month)) return null;
  const [year, monthNumber] = month.split('-').map(Number);
  const start = year - (monthNumber < 7 ? 1 : 0);
  const months = Array.from({ length: 12 }, (_, index) => {
    const offset = 6 + index;
    return (start + Math.floor(offset / 12)) + '-' + String(offset % 12 + 1).padStart(2, '0');
  });
  const assessment = start + 1;
  return { start, assessment, months, supported: Object.hasOwn(schedules, assessment) };
}

export function summarizeBankIncome(record, throughDate) {
  const total = { salary: 0, ordinary: 0, cash: 0, unclassified: 0, noBdt: 0, usedDeposit: 0 };
  for (const entry of record.entries) {
    if (entry.type !== 'Income' || (throughDate && entry.date > throughDate)) continue;
    if (entry.receivedAs === 'cash') {
      total.cash++;
      continue;
    }
    if (entry.receivedAs !== 'bank') {
      if (!entry.receivedAs) total.unclassified++;
      continue;
    }
    if (record.currency !== 'BDT' && entry.taxBasisBdt === undefined) {
      total.noBdt++;
      continue;
    }
    const amount = entry.taxBasisBdt ?? entry.amount;
    if (amount === 0) continue;
    if (entry.taxBasisBdt === undefined) total.usedDeposit++;
    if (entry.category === 'Salary') total.salary += amount;
    else total.ordinary += amount;
  }
  return total;
}

export function estimateBangladeshTax({ salary, ordinary }, assessmentYear, profile = defaultTaxProfile) {
  const schedule = schedules[assessmentYear];
  if (!schedule) return null;
  const categoryIndex = Math.max(0, Object.keys(taxpayerCategories).indexOf(profile.category));
  const dependents = Number.isSafeInteger(profile.dependents) && profile.dependents >= 0 ? profile.dependents : 0;
  const threshold = (schedule.thresholds[categoryIndex] + 50_000 * dependents) * taka;
  // Income Tax Act 2023, Sixth Schedule Part 1(27), as amended in 2025.
  const salaryExemption = Math.min(salaryExemptionCap, Math.floor(salary / 3));
  const taxable = salary + ordinary - salaryExemption;
  let remainder = Math.max(0, taxable - threshold);
  let weightedTax = 0;
  const bands = [];
  for (const [width, rate] of schedule.bands) {
    const slice = Math.min(remainder, width * taka);
    if (!slice) break;
    weightedTax += slice * rate;
    bands.push({ amount: slice, rate, tax: Math.round(slice * rate / 100) });
    remainder -= slice;
  }
  const slabTax = Math.round(weightedTax / 100);
  const minimum = taxable > threshold ? (profile.newTaxpayer ? 1_000 : 5_000) * taka : 0;
  return { threshold, salaryExemption, taxable, bands, slabTax, minimum, tax: Math.max(minimum, slabTax) };
}
