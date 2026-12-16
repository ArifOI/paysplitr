import {
  CurrencyCode,
  DecryptedExpense,
  ExpenseCategory,
  GroupMember,
  GroupSettlement,
  MemberBalance,
  SimplifiedDebt,
} from '../types';
import { CATEGORY_LABELS, convertCurrency, formatMoney } from './currency';

export function computeGroupBalances(
  members: GroupMember[],
  expenses: DecryptedExpense[],
  settlements: GroupSettlement[]
): MemberBalance[] {
  const map = new Map<string, MemberBalance>();

  for (const m of members) {
    map.set(m.id, {
      memberId: m.id,
      displayName: m.displayName,
      paidBase: 0,
      owedBase: 0,
      settledPaidBase: 0,
      settledReceivedBase: 0,
      netBalanceBase: 0,
    });
  }

  for (const exp of expenses) {
    const payer = map.get(exp.paidByMemberId);
    if (payer) {
      payer.paidBase += exp.baseAmount;
    }
    for (const [memberId, shareAmountOriginal] of Object.entries(exp.splits || {})) {
      const m = map.get(memberId);
      if (m) {
        const shareBase = shareAmountOriginal * exp.fxRateToBase;
        m.owedBase += shareBase;
      }
    }
  }

  for (const st of settlements) {
    const from = map.get(st.fromMemberId);
    const to = map.get(st.toMemberId);
    if (from) {
      from.settledPaidBase += st.baseAmount;
    }
    if (to) {
      to.settledReceivedBase += st.baseAmount;
    }
  }

  const results: MemberBalance[] = [];
  for (const b of map.values()) {
    // Positive net = user is owed money; Negative net = user owes money
    b.netBalanceBase = Number(
      (b.paidBase - b.owedBase + b.settledPaidBase - b.settledReceivedBase).toFixed(2)
    );
    b.paidBase = Number(b.paidBase.toFixed(2));
    b.owedBase = Number(b.owedBase.toFixed(2));
    results.push(b);
  }

  return results;
}

export function simplifyDebts(
  balances: MemberBalance[],
  members: GroupMember[]
): SimplifiedDebt[] {
  const memberLookup = new Map(members.map((m) => [m.id, m]));
  const creditors: { memberId: string; displayName: string; amount: number }[] = [];
  const debtors: { memberId: string; displayName: string; amount: number }[] = [];

  for (const b of balances) {
    if (b.netBalanceBase > 0.01) {
      creditors.push({ memberId: b.memberId, displayName: b.displayName, amount: b.netBalanceBase });
    } else if (b.netBalanceBase < -0.01) {
      debtors.push({ memberId: b.memberId, displayName: b.displayName, amount: -b.netBalanceBase });
    }
  }

  creditors.sort((a, b) => b.amount - a.amount);
  debtors.sort((a, b) => b.amount - a.amount);

  const debts: SimplifiedDebt[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    const settleAmount = Math.min(debtor.amount, creditor.amount);

    if (settleAmount > 0.01) {
      debts.push({
        fromMemberId: debtor.memberId,
        fromName: debtor.displayName,
        toMemberId: creditor.memberId,
        toName: creditor.displayName,
        toUpiId: memberLookup.get(creditor.memberId)?.upiId,
        amountBase: Number(settleAmount.toFixed(2)),
      });
    }

    debtor.amount -= settleAmount;
    creditor.amount -= settleAmount;

    if (debtor.amount < 0.01) i++;
    if (creditor.amount < 0.01) j++;
  }

  return debts;
}

export interface MonthlyBucket {
  monthKey: string;
  label: string;
  total: number;
  count: number;
}

export function aggregateMonthlySpending(
  expenses: DecryptedExpense[],
  groupCurrency: CurrencyCode,
  displayCurrency: CurrencyCode
): MonthlyBucket[] {
  const buckets = new Map<string, MonthlyBucket>();

  for (const exp of expenses) {
    const monthKey = exp.expenseDate.slice(0, 7); // YYYY-MM
    const [year, month] = monthKey.split('-');
    const dateObj = new Date(Number(year), Number(month) - 1, 1);
    const label = isNaN(dateObj.getTime())
      ? monthKey
      : dateObj.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });

    const converted = convertCurrency(exp.baseAmount, groupCurrency, displayCurrency);
    const prev = buckets.get(monthKey) || { monthKey, label, total: 0, count: 0 };
    prev.total = Number((prev.total + converted).toFixed(2));
    prev.count += 1;
    buckets.set(monthKey, prev);
  }

  return Array.from(buckets.values()).sort((a, b) => a.monthKey.localeCompare(b.monthKey));
}

export interface YearlyBucket {
  year: string;
  total: number;
  count: number;
}

export function aggregateYearlySpending(
  expenses: DecryptedExpense[],
  groupCurrency: CurrencyCode,
  displayCurrency: CurrencyCode
): YearlyBucket[] {
  const buckets = new Map<string, YearlyBucket>();

  for (const exp of expenses) {
    const year = exp.expenseDate.slice(0, 4);
    if (!/^\d{4}$/.test(year)) continue;
    const converted = convertCurrency(exp.baseAmount, groupCurrency, displayCurrency);
    const prev = buckets.get(year) || { year, total: 0, count: 0 };
    prev.total = Number((prev.total + converted).toFixed(2));
    prev.count += 1;
    buckets.set(year, prev);
  }

  return Array.from(buckets.values()).sort((a, b) => a.year.localeCompare(b.year));
}

export interface CategoryBucket {
  category: ExpenseCategory;
  label: string;
  total: number;
  percent: number;
  count: number;
}

export function aggregateCategorySpending(
  expenses: DecryptedExpense[],
  groupCurrency: CurrencyCode,
  displayCurrency: CurrencyCode
): CategoryBucket[] {
  const map = new Map<ExpenseCategory, { total: number; count: number }>();
  let grandTotal = 0;

  for (const exp of expenses) {
    const val = convertCurrency(exp.baseAmount, groupCurrency, displayCurrency);
    grandTotal += val;
    const prev = map.get(exp.category) || { total: 0, count: 0 };
    prev.total += val;
    prev.count += 1;
    map.set(exp.category, prev);
  }

  const list: CategoryBucket[] = [];
  for (const [category, stats] of map.entries()) {
    list.push({
      category,
      label: CATEGORY_LABELS[category],
      total: Number(stats.total.toFixed(2)),
      percent: grandTotal > 0 ? Number(((stats.total / grandTotal) * 100).toFixed(1)) : 0,
      count: stats.count,
    });
  }

  return list.sort((a, b) => b.total - a.total);
}

export interface MemberSpendingBucket {
  memberId: string;
  displayName: string;
  incurredTotal: number;
  paidTotal: number;
  percent: number;
  expenseCount: number;
}

export function aggregateMemberSpending(
  members: GroupMember[],
  expenses: DecryptedExpense[],
  groupCurrency: CurrencyCode,
  displayCurrency: CurrencyCode
): MemberSpendingBucket[] {
  const stats = new Map<
    string,
    { displayName: string; incurred: number; paid: number; count: number }
  >();

  for (const m of members) {
    stats.set(m.id, { displayName: m.displayName, incurred: 0, paid: 0, count: 0 });
  }

  let grandIncurred = 0;

  for (const exp of expenses) {
    const paidConverted = convertCurrency(exp.baseAmount, groupCurrency, displayCurrency);
    const payer = stats.get(exp.paidByMemberId);
    if (payer) {
      payer.paid += paidConverted;
    }

    for (const [memberId, shareOriginal] of Object.entries(exp.splits || {})) {
      if (shareOriginal <= 0) continue;
      const shareBase = shareOriginal * exp.fxRateToBase;
      const shareConverted = convertCurrency(shareBase, groupCurrency, displayCurrency);
      const entry = stats.get(memberId);
      if (entry) {
        entry.incurred += shareConverted;
        entry.count += 1;
        grandIncurred += shareConverted;
      }
    }
  }

  const list: MemberSpendingBucket[] = [];
  for (const [memberId, entry] of stats.entries()) {
    list.push({
      memberId,
      displayName: entry.displayName,
      incurredTotal: Number(entry.incurred.toFixed(2)),
      paidTotal: Number(entry.paid.toFixed(2)),
      percent: grandIncurred > 0 ? Number(((entry.incurred / grandIncurred) * 100).toFixed(1)) : 0,
      expenseCount: entry.count,
    });
  }

  return list.sort((a, b) => b.incurredTotal - a.incurredTotal);
}

export function exportExpensesCsv(
  groupName: string,
  expenses: DecryptedExpense[],
  members: GroupMember[],
  groupBaseCurrency: CurrencyCode
): void {
  const memberMap = new Map(members.map((m) => [m.id, m.displayName]));
  const headers = [
    'Date',
    'Title',
    'Category',
    'Paid By',
    'Original Amount',
    'Currency',
    `Converted (${groupBaseCurrency})`,
    'Split Type',
    'Encrypted',
    'Notes',
  ];

  const escapeCsv = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;

  const rows = expenses.map((exp) => [
    escapeCsv(exp.expenseDate),
    escapeCsv(exp.title),
    escapeCsv(CATEGORY_LABELS[exp.category] || exp.category),
    escapeCsv(memberMap.get(exp.paidByMemberId) || 'Member'),
    exp.amount.toFixed(2),
    escapeCsv(exp.currency),
    exp.baseAmount.toFixed(2),
    escapeCsv(exp.splitType),
    escapeCsv(exp.isDecrypted ? 'AES-GCM Verified' : 'Locked'),
    escapeCsv(exp.notes || ''),
  ]);

  const csv = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const cleanName = String(groupName || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const now = new Date();
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const link = document.createElement('a');
  link.href = url;
  link.download = `PaySplitr- ${cleanName || 'Ledger'} ${dateStr}.csv`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    if (link.parentNode) link.parentNode.removeChild(link);
  }, 250);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
  void formatMoney;
}
