import React, { useEffect, useId, useMemo, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import {
  Archive,
  ArrowUpRight,
  CheckCircle2,
  Home,
  Plane,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  CurrencyCode,
  DecryptedExpense,
  ExpenseCategory,
  ExpenseGroup,
  GroupExpense,
  GroupMember,
  GroupSettlement,
  UserProfile,
} from '../types';
import { db } from '../lib/firebase';
import { CategoryBucket, MonthlyBucket, YearlyBucket, computeGroupBalances } from '../lib/balances';
import { CATEGORY_LABELS, convertCurrency, formatMoney } from '../lib/currency';
import { formatPhoneDisplay } from '../lib/phone';
import { CategoryBreakdownChart, MonthlySpendingChart, YearlySpendingChart } from './Charts';
import { CustomSelect } from './CustomSelect';

interface ProfileAnalyticsViewProps {
  profile: UserProfile;
  currentUserUid: string;
  googlePhotoUrl?: string | null;
  groups: ExpenseGroup[];
  accountCurrency: CurrencyCode;
  getGroupDisplayName: (grp: ExpenseGroup) => string;
  onOpenGroup: (groupId: string) => void;
}

interface GroupPositionRow {
  groupId: string;
  name: string;
  kind: ExpenseGroup['kind'];
  archived: boolean;
  netAccount: number;
  userSpendAccount: number;
}

interface UserSpendEntry {
  id: string;
  groupId: string;
  monthKey: string;
  monthLabel: string;
  category: ExpenseCategory;
  amountAccount: number;
}

interface UnsettledCategorySlice {
  category: ExpenseCategory;
  label: string;
  amount: number;
  percent: number;
  count: number;
}

interface PendingCategoryRaw {
  category: ExpenseCategory;
  amount: number;
  direction: 'owe' | 'owed';
}

type UnsettledScope = 'all' | 'owe' | 'owed';

// Apple Card–inspired luminous category spectrum
const APPLE_CARD_CATEGORY_PALETTE: Record<
  ExpenseCategory,
  { primary: string; glow: string; dot: string }
> = {
  food: { primary: '#FF9500', glow: '#FFB340', dot: '#F97316' },
  stay: { primary: '#10B981', glow: '#34D399', dot: '#10B981' },
  transport: { primary: '#0EA5E9', glow: '#38BDF8', dot: '#0284C7' },
  utilities: { primary: '#6366F1', glow: '#818CF8', dot: '#4F46E5' },
  groceries: { primary: '#22C55E', glow: '#4ADE80', dot: '#16A34A' },
  activities: { primary: '#EC4899', glow: '#F472B6', dot: '#DB2777' },
  shopping: { primary: '#A855F7', glow: '#C084FC', dot: '#9333EA' },
  other: { primary: '#64748B', glow: '#94A3B8', dot: '#64748B' },
};

// Organic Apple Card watercolor blob anchor points across the 800x480 card canvas
const CARD_BLOB_ANCHORS = [
  { cx: 650, cy: 85, baseR: 320 },
  { cx: 145, cy: 395, baseR: 300 },
  { cx: 700, cy: 405, baseR: 280 },
  { cx: 170, cy: 90, baseR: 265 },
  { cx: 430, cy: 255, baseR: 250 },
  { cx: 420, cy: 60, baseR: 220 },
];

function formatMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-');
  const dateObj = new Date(Number(year), Number(month) - 1, 1);
  if (isNaN(dateObj.getTime())) return monthKey;
  return dateObj.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
}

function getExpenseSortKey(exp: DecryptedExpense): number {
  const dateMs = Date.parse(exp.expenseDate || '');
  const created =
    exp.createdAt && typeof exp.createdAt === 'object' && 'toMillis' in exp.createdAt
      ? Number((exp.createdAt as { toMillis: () => number }).toMillis())
      : 0;
  return (Number.isFinite(dateMs) ? dateMs : 0) + (created % 86400000) / 1e10;
}

export const ProfileAnalyticsView: React.FC<ProfileAnalyticsViewProps> = ({
  profile,
  currentUserUid,
  googlePhotoUrl,
  groups,
  accountCurrency,
  getGroupDisplayName,
  onOpenGroup,
}) => {
  const svgUid = useId().replace(/:/g, '');
  const [loading, setLoading] = useState(true);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [groupPositions, setGroupPositions] = useState<GroupPositionRow[]>([]);
  const [spendEntries, setSpendEntries] = useState<UserSpendEntry[]>([]);
  const [pendingItems, setPendingItems] = useState<PendingCategoryRaw[]>([]);
  const [unsettledScope, setUnsettledScope] = useState<UnsettledScope>('all');
  const [yearFilter, setYearFilter] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<ExpenseCategory | null>(null);

  useEffect(() => {
    setAvatarFailed(false);
  }, [profile.photoUrl, googlePhotoUrl]);

  useEffect(() => {
    let active = true;

    const loadAllGroupAnalytics = async () => {
      if (groups.length === 0) {
        if (active) {
          setGroupPositions([]);
          setSpendEntries([]);
          setPendingItems([]);
          setLoading(false);
        }
        return;
      }

      setLoading(true);
      try {
        const results = await Promise.all(
          groups.map(async (grp) => {
            try {
              const [memSnap, expSnap, stlSnap] = await Promise.all([
                getDocs(
                  query(
                    collection(db, 'groups', grp.id, 'members'),
                    where('groupMemberUids', 'array-contains', currentUserUid),
                    limit(50)
                  )
                ),
                getDocs(
                  query(
                    collection(db, 'groups', grp.id, 'expenses'),
                    where('groupMemberUids', 'array-contains', currentUserUid),
                    limit(500)
                  )
                ),
                getDocs(
                  query(
                    collection(db, 'groups', grp.id, 'settlements'),
                    where('groupMemberUids', 'array-contains', currentUserUid),
                    limit(500)
                  )
                ),
              ]);

              const grpMembers = memSnap.docs.map((d) => d.data() as GroupMember);
              const grpExpenses: DecryptedExpense[] = expSnap.docs.map((d) => {
                const raw = d.data() as GroupExpense;
                return {
                  ...raw,
                  title: raw.title || raw.fallbackTitle || 'Expense',
                  notes: raw.notes || '',
                  isDecrypted: true,
                };
              });
              const grpSettlements = stlSnap.docs.map((d) => d.data() as GroupSettlement);

              const balances = computeGroupBalances(grpMembers, grpExpenses, grpSettlements);
              const myMember = grpMembers.find((m) => m.uid === currentUserUid);
              const myBal = myMember
                ? balances.find((b) => b.memberId === myMember.id)
                : undefined;

              const netAccount = myBal
                ? Number(
                    convertCurrency(
                      myBal.netBalanceBase,
                      grp.baseCurrency,
                      accountCurrency
                    ).toFixed(2)
                  )
                : 0;

              let userSpendAccount = 0;
              const entries: UserSpendEntry[] = [];
              const ledgerPending: PendingCategoryRaw[] = [];

              if (myMember) {
                for (const exp of grpExpenses) {
                  const shareOriginal = exp.splits?.[myMember.id] || 0;
                  if (shareOriginal <= 0) continue;
                  const shareBase = shareOriginal * exp.fxRateToBase;
                  const shareAccount = Number(
                    convertCurrency(shareBase, grp.baseCurrency, accountCurrency).toFixed(2)
                  );
                  if (shareAccount <= 0) continue;
                  userSpendAccount += shareAccount;
                  const monthKey = exp.expenseDate.slice(0, 7);
                  entries.push({
                    id: `${grp.id}_${exp.id}`,
                    groupId: grp.id,
                    monthKey,
                    monthLabel: formatMonthLabel(monthKey),
                    category: exp.category,
                    amountAccount: shareAccount,
                  });
                }

                // Attribute unsettled balance in this ledger to newest expenses by category (FIFO)
                if (Math.abs(netAccount) >= 0.01) {
                  const direction: 'owe' | 'owed' = netAccount < 0 ? 'owe' : 'owed';
                  let remaining = Math.abs(netAccount);
                  const newestFirst = [...grpExpenses].sort(
                    (a, b) => getExpenseSortKey(b) - getExpenseSortKey(a)
                  );

                  for (const exp of newestFirst) {
                    if (remaining <= 0.005) break;
                    const myShareOriginal = exp.splits?.[myMember.id] || 0;
                    const myShareBase = myShareOriginal * exp.fxRateToBase;
                    let exposureBase = 0;

                    if (direction === 'owe') {
                      if (exp.paidByMemberId !== myMember.id && myShareBase > 0) {
                        exposureBase = myShareBase;
                      }
                    } else {
                      if (exp.paidByMemberId === myMember.id) {
                        exposureBase = Math.max(0, exp.baseAmount - myShareBase);
                      }
                    }

                    if (exposureBase <= 0.005) continue;
                    const exposureAccount = convertCurrency(
                      exposureBase,
                      grp.baseCurrency,
                      accountCurrency
                    );
                    const allocated = Number(Math.min(remaining, exposureAccount).toFixed(2));
                    if (allocated > 0) {
                      ledgerPending.push({
                        category: exp.category,
                        amount: allocated,
                        direction,
                      });
                      remaining = Number((remaining - allocated).toFixed(2));
                    }
                  }

                  // Fallback for any residual balance from complex multi-way splits
                  if (remaining >= 0.01) {
                    const fallbackCat: ExpenseCategory = newestFirst[0]?.category || 'other';
                    ledgerPending.push({
                      category: fallbackCat,
                      amount: Number(remaining.toFixed(2)),
                      direction,
                    });
                  }
                }
              }

              const row: GroupPositionRow = {
                groupId: grp.id,
                name: getGroupDisplayName(grp),
                kind: grp.kind,
                archived: Boolean(grp.archived),
                netAccount,
                userSpendAccount: Number(userSpendAccount.toFixed(2)),
              };

              return { row, entries, ledgerPending };
            } catch {
              return {
                row: {
                  groupId: grp.id,
                  name: getGroupDisplayName(grp),
                  kind: grp.kind,
                  archived: Boolean(grp.archived),
                  netAccount: 0,
                  userSpendAccount: 0,
                } as GroupPositionRow,
                entries: [] as UserSpendEntry[],
                ledgerPending: [] as PendingCategoryRaw[],
              };
            }
          })
        );

        if (!active) return;

        const nextRows = results
          .map((r) => r.row)
          .sort((a, b) => Math.abs(b.netAccount) - Math.abs(a.netAccount));
        const nextEntries = results.flatMap((r) => r.entries);
        const nextPending = results.flatMap((r) => r.ledgerPending);

        setGroupPositions(nextRows);
        setSpendEntries(nextEntries);
        setPendingItems(nextPending);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadAllGroupAnalytics();
    return () => {
      active = false;
    };
  }, [groups, currentUserUid, accountCurrency, getGroupDisplayName]);

  const combinedStats = useMemo(() => {
    let combinedNet = 0;
    let totalOwedToYou = 0;
    let totalYouOwe = 0;
    let totalSpend = 0;
    let unsettledLedgerCount = 0;

    for (const row of groupPositions) {
      combinedNet += row.netAccount;
      if (row.netAccount >= 0.01) {
        totalOwedToYou += row.netAccount;
        unsettledLedgerCount += 1;
      } else if (row.netAccount <= -0.01) {
        totalYouOwe += Math.abs(row.netAccount);
        unsettledLedgerCount += 1;
      }
      totalSpend += row.userSpendAccount;
    }

    const totalPendingVolume = Number((totalOwedToYou + totalYouOwe).toFixed(2));

    return {
      combinedNet: Number(combinedNet.toFixed(2)),
      totalOwedToYou: Number(totalOwedToYou.toFixed(2)),
      totalYouOwe: Number(totalYouOwe.toFixed(2)),
      totalPendingVolume,
      totalSpend: Number(totalSpend.toFixed(2)),
      unsettledLedgerCount,
    };
  }, [groupPositions]);

  // Build Apple Card–style category-wise unsettled slices for the selected scope
  const unsettledCategorySlices: UnsettledCategorySlice[] = useMemo(() => {
    const scoped =
      unsettledScope === 'all'
        ? pendingItems
        : pendingItems.filter((item) => item.direction === unsettledScope);

    const map = new Map<ExpenseCategory, { amount: number; count: number }>();
    let total = 0;
    for (const item of scoped) {
      total += item.amount;
      const prev = map.get(item.category) || { amount: 0, count: 0 };
      prev.amount += item.amount;
      prev.count += 1;
      map.set(item.category, prev);
    }

    const slices: UnsettledCategorySlice[] = [];
    for (const [category, stats] of map.entries()) {
      slices.push({
        category,
        label: CATEGORY_LABELS[category],
        amount: Number(stats.amount.toFixed(2)),
        percent: total > 0 ? Number(((stats.amount / total) * 100).toFixed(1)) : 0,
        count: stats.count,
      });
    }
    return slices.sort((a, b) => b.amount - a.amount);
  }, [pendingItems, unsettledScope]);

  const cardHeadlineAmount = useMemo(() => {
    if (unsettledScope === 'owe') return combinedStats.totalYouOwe;
    if (unsettledScope === 'owed') return combinedStats.totalOwedToYou;
    return combinedStats.totalPendingVolume;
  }, [unsettledScope, combinedStats]);

  const cardHeadlineLabel = useMemo(() => {
    if (unsettledScope === 'owe') return 'Pending You Owe';
    if (unsettledScope === 'owed') return 'Pending Owed to You';
    return 'Unsettled Expenses';
  }, [unsettledScope]);

  const hasUnsettledInScope = !loading && unsettledCategorySlices.length > 0 && cardHeadlineAmount >= 0.01;

  // Precompute proportional SVG segments for the Apple Card category spectrum bar
  const categoryBarSegments = useMemo(() => {
    let cursor = 0;
    return unsettledCategorySlices.map((slice) => {
      const width = Math.max(2, slice.percent);
      const x = cursor;
      cursor += width;
      return {
        ...slice,
        x,
        width,
        color: APPLE_CARD_CATEGORY_PALETTE[slice.category].primary,
      };
    });
  }, [unsettledCategorySlices]);

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    for (const item of spendEntries) {
      const yr = item.monthKey.slice(0, 4);
      if (/^\d{4}$/.test(yr)) set.add(yr);
    }
    return Array.from(set).sort().reverse();
  }, [spendEntries]);

  const yearOptions = useMemo(
    () => [
      { value: 'all', label: 'All Years' },
      ...availableYears.map((yr) => ({ value: yr, label: yr })),
    ],
    [availableYears]
  );

  const handleYearChange = (nextYear: string) => {
    setYearFilter(nextYear);
    if (nextYear !== 'all' && selectedMonth && !selectedMonth.startsWith(nextYear)) {
      setSelectedMonth(null);
    }
  };

  const yearScopedEntries = useMemo(() => {
    if (yearFilter === 'all') return spendEntries;
    return spendEntries.filter((e) => e.monthKey.startsWith(yearFilter));
  }, [spendEntries, yearFilter]);

  const yearlyData: YearlyBucket[] = useMemo(() => {
    const filtered = selectedCategory
      ? spendEntries.filter((e) => e.category === selectedCategory)
      : spendEntries;
    const map = new Map<string, YearlyBucket>();
    for (const item of filtered) {
      const yr = item.monthKey.slice(0, 4);
      if (!/^\d{4}$/.test(yr)) continue;
      const prev = map.get(yr) || { year: yr, total: 0, count: 0 };
      prev.total = Number((prev.total + item.amountAccount).toFixed(2));
      prev.count += 1;
      map.set(yr, prev);
    }
    return Array.from(map.values()).sort((a, b) => a.year.localeCompare(b.year));
  }, [spendEntries, selectedCategory]);

  const monthlyData: MonthlyBucket[] = useMemo(() => {
    const filtered = selectedCategory
      ? yearScopedEntries.filter((e) => e.category === selectedCategory)
      : yearScopedEntries;

    const map = new Map<string, MonthlyBucket>();
    for (const item of filtered) {
      const prev = map.get(item.monthKey) || {
        monthKey: item.monthKey,
        label: item.monthLabel,
        total: 0,
        count: 0,
      };
      prev.total = Number((prev.total + item.amountAccount).toFixed(2));
      prev.count += 1;
      map.set(item.monthKey, prev);
    }

    return Array.from(map.values()).sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  }, [yearScopedEntries, selectedCategory]);

  const categoryData: CategoryBucket[] = useMemo(() => {
    const filtered = selectedMonth
      ? yearScopedEntries.filter((e) => e.monthKey === selectedMonth)
      : yearScopedEntries;

    const map = new Map<ExpenseCategory, { total: number; count: number }>();
    let grand = 0;
    for (const item of filtered) {
      grand += item.amountAccount;
      const prev = map.get(item.category) || { total: 0, count: 0 };
      prev.total += item.amountAccount;
      prev.count += 1;
      map.set(item.category, prev);
    }

    const list: CategoryBucket[] = [];
    for (const [category, stats] of map.entries()) {
      list.push({
        category,
        label: CATEGORY_LABELS[category],
        total: Number(stats.total.toFixed(2)),
        percent: grand > 0 ? Number(((stats.total / grand) * 100).toFixed(1)) : 0,
        count: stats.count,
      });
    }
    return list.sort((a, b) => b.total - a.total);
  }, [yearScopedEntries, selectedMonth]);

  const maxAbsPosition = useMemo(
    () => Math.max(...groupPositions.map((g) => Math.abs(g.netAccount)), 1),
    [groupPositions]
  );

  const effectivePhoto = profile.photoUrl || googlePhotoUrl || '';
  const initials = (profile.displayName || profile.email || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  const sharedCount = groups.filter((g) => g.kind !== 'direct').length;
  const directCount = groups.filter((g) => g.kind === 'direct').length;

  const selectedMonthLabel = selectedMonth ? formatMonthLabel(selectedMonth) : null;
  const selectedCategoryLabel = selectedCategory ? CATEGORY_LABELS[selectedCategory] : null;

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Apple Card–Style Dynamic Unsettled-Expenses Details Card */}
      <section
        aria-label="Dashboard unsettled expenses card"
        className="relative overflow-hidden rounded-[26px] border border-slate-200/90 dark:border-white/15 bg-gradient-to-br from-white via-slate-50 to-slate-100 dark:from-slate-900 dark:via-[#111827] dark:to-slate-950 shadow-[0_18px_48px_-20px_rgba(15,23,42,0.22)] dark:shadow-[0_24px_60px_-20px_rgba(0,0,0,0.65)] ring-1 ring-inset ring-white/70 dark:ring-white/10"
      >
        {/* Dynamic Category-Wise Radial Mesh Gradient Layer (Apple Card Aura) */}
        <svg
          aria-hidden="true"
          viewBox="0 0 800 480"
          preserveAspectRatio="xMidYMid slice"
          className="absolute inset-0 w-full h-full pointer-events-none select-none"
        >
          <defs>
            {hasUnsettledInScope ? (
              unsettledCategorySlices.slice(0, CARD_BLOB_ANCHORS.length).map((slice, idx) => {
                const pal = APPLE_CARD_CATEGORY_PALETTE[slice.category];
                const coreOpacity = Math.min(0.88, Math.max(0.42, 0.36 + (slice.percent / 100) * 0.62));
                const midOpacity = Number((coreOpacity * 0.52).toFixed(2));
                return (
                  <radialGradient
                    key={`grad-${slice.category}-${idx}`}
                    id={`${svgUid}-blob-${idx}`}
                    cx="50%"
                    cy="50%"
                    r="50%"
                  >
                    <stop offset="0%" stopColor={pal.primary} stopOpacity={coreOpacity} />
                    <stop offset="48%" stopColor={pal.glow} stopOpacity={midOpacity} />
                    <stop offset="100%" stopColor={pal.glow} stopOpacity="0" />
                  </radialGradient>
                );
              })
            ) : (
              <>
                <radialGradient id={`${svgUid}-settled-a`} cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#E2E8F0" stopOpacity="0.65" />
                  <stop offset="60%" stopColor="#F8FAFC" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
                </radialGradient>
                <radialGradient id={`${svgUid}-settled-b`} cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#A7F3D0" stopOpacity="0.32" />
                  <stop offset="60%" stopColor="#D1FAE5" stopOpacity="0.12" />
                  <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
                </radialGradient>
              </>
            )}
          </defs>

          {hasUnsettledInScope ? (
            unsettledCategorySlices.slice(0, CARD_BLOB_ANCHORS.length).map((slice, idx) => {
              const anchor = CARD_BLOB_ANCHORS[idx];
              const weightBoost = 0.72 + (slice.percent / 100) * 0.65;
              const radius = Math.round(anchor.baseR * weightBoost);
              return (
                <circle
                  key={`circle-${slice.category}-${idx}`}
                  cx={anchor.cx}
                  cy={anchor.cy}
                  r={radius}
                  fill={`url(#${svgUid}-blob-${idx})`}
                />
              );
            })
          ) : (
            <>
              <circle cx="640" cy="80" r="320" fill={`url(#${svgUid}-settled-a)`} />
              <circle cx="150" cy="400" r="280" fill={`url(#${svgUid}-settled-b)`} />
            </>
          )}
        </svg>

        {/* Frosted Titanium Contrast Veil for Crisp Legibility in Both Light & Dark Mode */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-white/62 dark:bg-slate-950/58 backdrop-blur-[2px] pointer-events-none"
        />

        {/* Card Foreground Content */}
        <div className="relative z-10 p-5 sm:p-7 space-y-6">
          {/* Top Identity & Status Row */}
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
              {effectivePhoto && !avatarFailed ? (
                <img
                  src={effectivePhoto}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-14 h-14 sm:w-16 sm:h-16 rounded-full object-cover border-2 border-white/90 dark:border-white/20 shadow-sm shrink-0"
                />
              ) : (
                <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-display text-lg sm:text-xl font-bold flex items-center justify-center shadow-sm shrink-0">
                  {initials}
                </div>
              )}
              <div className="min-w-0 space-y-0.5">
                <h2 className="font-display text-lg sm:text-2xl font-bold text-slate-900 dark:text-white truncate">
                  {profile.displayName}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 truncate">
                  {profile.email}
                  {profile.phoneNumber ? ` · ${formatPhoneDisplay(profile.phoneNumber)}` : ''}
                </p>
                <p className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">
                  {sharedCount} {sharedCount === 1 ? 'group' : 'groups'} · {directCount}{' '}
                  {directCount === 1 ? 'friend' : 'friends'} · {accountCurrency}
                </p>
              </div>
            </div>

            {!loading && (
              <div className="shrink-0 text-right hidden sm:block">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {combinedStats.unsettledLedgerCount === 0 ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>All Settled</span>
                    </>
                  ) : (
                    <>
                      <span className="w-2 h-2 rounded-full bg-amber-500" />
                      <span>
                        {combinedStats.unsettledLedgerCount}{' '}
                        {combinedStats.unsettledLedgerCount === 1 ? 'unsettled ledger' : 'unsettled ledgers'}
                      </span>
                    </>
                  )}
                </span>
              </div>
            )}
          </div>

          {/* Center Hero: Unsettled Balance & Scope Switcher */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                {cardHeadlineLabel}
              </p>

              {/* Compact Scope Switcher */}
              <div
                className="inline-flex items-center rounded-xl bg-slate-900/6 dark:bg-white/10 p-0.5 border border-slate-900/10 dark:border-white/10"
                role="tablist"
                aria-label="Filter unsettled balance scope"
              >
                {(
                  [
                    { id: 'all', label: 'All Pending' },
                    { id: 'owe', label: 'You Owe' },
                    { id: 'owed', label: 'Owed to You' },
                  ] as const
                ).map(({ id, label }) => {
                  const active = unsettledScope === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setUnsettledScope(id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {loading ? (
              <div className="h-11 w-48 rounded-xl bg-slate-200/70 dark:bg-white/10 animate-pulse" />
            ) : (
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p
                  className={`font-display text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums ${
                    unsettledScope === 'owe' && cardHeadlineAmount >= 0.01
                      ? 'text-red-600 dark:text-red-400'
                      : unsettledScope === 'owed' && cardHeadlineAmount >= 0.01
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {formatMoney(cardHeadlineAmount, accountCurrency)}
                </p>

                <span className="text-xs sm:text-sm font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                  {combinedStats.combinedNet >= 0.01 ? (
                    <span className="text-emerald-700 dark:text-emerald-400">
                      Net +{formatMoney(combinedStats.combinedNet, accountCurrency)} owed to you
                    </span>
                  ) : combinedStats.combinedNet <= -0.01 ? (
                    <span className="text-red-600 dark:text-red-400">
                      Net -{formatMoney(Math.abs(combinedStats.combinedNet), accountCurrency)} you owe
                    </span>
                  ) : (
                    <span className="text-emerald-700 dark:text-emerald-400">
                      Settled across all ledgers
                    </span>
                  )}
                </span>
              </div>
            )}

            {/* Apple Card Category Spectrum Bar & Legend */}
            {!loading && hasUnsettledInScope ? (
              <div className="space-y-2.5 pt-1">
                <svg
                  aria-label="Category share of unsettled expenses"
                  viewBox="0 0 100 4"
                  preserveAspectRatio="none"
                  className="w-full h-2.5 rounded-full overflow-hidden bg-slate-900/10 dark:bg-white/10"
                >
                  {categoryBarSegments.map((seg) => (
                    <rect
                      key={seg.category}
                      x={seg.x}
                      y={0}
                      width={seg.width}
                      height={4}
                      fill={seg.color}
                    />
                  ))}
                </svg>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                  {unsettledCategorySlices.slice(0, 6).map((slice) => {
                    const pal = APPLE_CARD_CATEGORY_PALETTE[slice.category];
                    const isFocused = selectedCategory === slice.category;
                    return (
                      <button
                        key={slice.category}
                        type="button"
                        onClick={() =>
                          setSelectedCategory((prev) =>
                            prev === slice.category ? null : slice.category
                          )
                        }
                        className={`inline-flex items-center gap-1.5 text-xs font-medium transition-opacity cursor-pointer ${
                          selectedCategory && !isFocused
                            ? 'opacity-55 hover:opacity-100'
                            : 'opacity-100'
                        }`}
                        title={`Filter charts by ${slice.label}`}
                      >
                        <svg aria-hidden="true" viewBox="0 0 10 10" className="w-2.5 h-2.5 shrink-0">
                          <circle cx="5" cy="5" r="5" fill={pal.dot} />
                        </svg>
                        <span className="text-slate-800 dark:text-slate-100">{slice.label}</span>
                        <span className="font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                          {Math.round(slice.percent)}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : !loading ? (
              <p className="text-xs text-slate-600 dark:text-slate-300 pt-0.5">
                {unsettledScope === 'owe'
                  ? 'You do not owe any pending balances right now.'
                  : unsettledScope === 'owed'
                  ? 'No friends or groups currently owe you a balance.'
                  : 'All caught up — your card glows with category colors whenever you have unsettled expenses.'}
              </p>
            ) : null}
          </div>

          {/* Integrated Footer Trio */}
          <div className="grid grid-cols-3 gap-3 sm:gap-5 pt-4 border-t border-slate-900/10 dark:border-white/12">
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs font-medium text-slate-600 dark:text-slate-400 truncate">
                Owed to You
              </p>
              <p className="font-mono text-sm sm:text-lg font-bold text-emerald-700 dark:text-emerald-400 mt-0.5 tabular-nums truncate">
                {loading ? '—' : formatMoney(combinedStats.totalOwedToYou, accountCurrency)}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs font-medium text-slate-600 dark:text-slate-400 truncate">
                You Owe
              </p>
              <p className="font-mono text-sm sm:text-lg font-bold text-red-600 dark:text-red-400 mt-0.5 tabular-nums truncate">
                {loading ? '—' : formatMoney(combinedStats.totalYouOwe, accountCurrency)}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs font-medium text-slate-600 dark:text-slate-400 truncate">
                Total Spending
              </p>
              <p className="font-mono text-sm sm:text-lg font-bold text-slate-900 dark:text-white mt-0.5 tabular-nums truncate">
                {loading ? '—' : formatMoney(combinedStats.totalSpend, accountCurrency)}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Group & Friend Net Position Horizontal Bar Chart */}
      <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Unsettled &amp; Ledger Positions
          </h3>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
            {groupPositions.length} {groupPositions.length === 1 ? 'ledger' : 'ledgers'}
          </span>
        </div>

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="space-y-1.5">
                <div className="h-3.5 w-36 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 animate-pulse" />
              </div>
            ))}
          </div>
        ) : groupPositions.length === 0 ? (
          <div className="h-32 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
            Create or join a group or add a friend to view ledger balances.
          </div>
        ) : (
          <div className="space-y-3">
            {groupPositions.map((row) => {
              const pct = Math.min(100, Math.round((Math.abs(row.netAccount) / maxAbsPosition) * 100));
              const isPositive = row.netAccount >= 0.01;
              const isNegative = row.netAccount <= -0.01;
              return (
                <button
                  key={row.groupId}
                  type="button"
                  onClick={() => onOpenGroup(row.groupId)}
                  className="w-full text-left space-y-1.5 p-2 -mx-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer group"
                >
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-2 min-w-0">
                      {row.archived ? (
                        <Archive className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      ) : row.kind === 'direct' ? (
                        <UserIcon className="w-3.5 h-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                      ) : row.kind === 'trip' ? (
                        <Plane className="w-3.5 h-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                      ) : (
                        <Home className="w-3.5 h-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                      )}
                      <span className="truncate">{row.name}</span>
                      <ArrowUpRight className="w-3 h-3 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                    </span>
                    <span
                      className={`font-mono font-semibold shrink-0 tabular-nums ${
                        isPositive
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : isNegative
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isPositive ? 'Owed ' : isNegative ? 'Owes ' : 'Settled · '}
                      {formatMoney(Math.abs(row.netAccount), accountCurrency)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-0.5 h-2.5 bg-slate-100 dark:bg-slate-800/80 rounded-full overflow-hidden p-0.5">
                    <div className="flex justify-end">
                      {isNegative && (
                        <div
                          style={{ width: `${Math.max(8, pct)}%` }}
                          className="h-full rounded-l-full bg-red-500 dark:bg-red-500 transition-all duration-150"
                        />
                      )}
                    </div>
                    <div className="flex justify-start">
                      {isPositive && (
                        <div
                          style={{ width: `${Math.max(8, pct)}%` }}
                          className="h-full rounded-r-full bg-emerald-700 dark:bg-emerald-400 transition-all duration-150"
                        />
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
            <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
              <span>You Owe</span>
              <span>Balanced</span>
              <span>Owed to You</span>
            </div>
          </div>
        )}
      </section>

      {/* Category Spending Pattern */}
      <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Category Spending Pattern
          </h3>
          <div className="flex items-center gap-2 text-xs">
            {selectedMonthLabel && (
              <button
                type="button"
                onClick={() => setSelectedMonth(null)}
                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                <span>{selectedMonthLabel}</span>
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {selectedCategory && (
              <button
                type="button"
                onClick={() => setSelectedCategory(null)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Clear
              </button>
            )}
            <CustomSelect
              value={yearFilter}
              onChange={handleYearChange}
              options={yearOptions}
              ariaLabel="Filter category spending by year"
              compact
              mono
              className="w-28"
            />
          </div>
        </div>

        {loading ? (
          <div className="h-44 flex items-center justify-center">
            <div className="w-7 h-7 rounded-full border-2 border-emerald-700 dark:border-emerald-400 border-t-transparent animate-spin" />
          </div>
        ) : (
          <CategoryBreakdownChart
            data={categoryData}
            currency={accountCurrency}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            emptyText={
              selectedMonthLabel
                ? `No category expenses in ${selectedMonthLabel}.`
                : 'No category spend recorded yet.'
            }
          />
        )}
      </section>

      {/* Monthly Spending Pattern */}
      <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Monthly Spending Pattern
          </h3>
          <div className="flex items-center gap-2 text-xs">
            {selectedCategoryLabel && (
              <button
                type="button"
                onClick={() => setSelectedCategory(null)}
                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                <span>{selectedCategoryLabel}</span>
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {selectedMonth && (
              <button
                type="button"
                onClick={() => setSelectedMonth(null)}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Clear
              </button>
            )}
            <CustomSelect
              value={yearFilter}
              onChange={handleYearChange}
              options={yearOptions}
              ariaLabel="Filter monthly spending by year"
              compact
              mono
              className="w-28"
            />
          </div>
        </div>

        {loading ? (
          <div className="h-56 flex items-center justify-center">
            <div className="w-7 h-7 rounded-full border-2 border-emerald-700 dark:border-emerald-400 border-t-transparent animate-spin" />
          </div>
        ) : (
          <MonthlySpendingChart
            data={monthlyData}
            currency={accountCurrency}
            selectedMonth={selectedMonth}
            onSelectMonth={setSelectedMonth}
            emptyText={
              selectedCategoryLabel
                ? `No monthly expenses in ${selectedCategoryLabel}.`
                : 'Log expenses to visualize your monthly spending.'
            }
          />
        )}
      </section>

      {/* Yearly Spending Pattern */}
      <section className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Yearly Spending Pattern
          </h3>
          <div className="flex items-center gap-2 text-xs">
            {selectedCategoryLabel && (
              <button
                type="button"
                onClick={() => setSelectedCategory(null)}
                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                <span>{selectedCategoryLabel}</span>
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {yearFilter !== 'all' && (
              <button
                type="button"
                onClick={() => handleYearChange('all')}
                className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                All Years
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="h-52 flex items-center justify-center">
            <div className="w-7 h-7 rounded-full border-2 border-emerald-700 dark:border-emerald-400 border-t-transparent animate-spin" />
          </div>
        ) : (
          <YearlySpendingChart
            data={yearlyData}
            currency={accountCurrency}
            selectedYear={yearFilter === 'all' ? null : yearFilter}
            onSelectYear={(yr) => handleYearChange(yr ?? 'all')}
            emptyText={
              selectedCategoryLabel
                ? `No yearly expenses in ${selectedCategoryLabel}.`
                : 'Log expenses to visualize your yearly spending.'
            }
          />
        )}
      </section>
    </div>
  );
};
