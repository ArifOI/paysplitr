import React, { useId, useMemo } from 'react';
import { CurrencyCode, DecryptedExpense, ExpenseCategory } from '../types';
import { aggregateCategorySpending } from '../lib/balances';
import { formatMoney } from '../lib/currency';

interface GroupSpendHeroCardProps {
  expenses: DecryptedExpense[];
  settlementsCount: number;
  baseCurrency: CurrencyCode;
  displayCurrency: CurrencyCode;
  totalSpendDisplay: number;
  showTravelAccountConversion: boolean;
  totalSpendAccount: number;
  accountCurrency: CurrencyCode;
}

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

const CARD_BLOB_ANCHORS = [
  { cx: 650, cy: 85, baseR: 320 },
  { cx: 145, cy: 395, baseR: 300 },
  { cx: 700, cy: 405, baseR: 280 },
  { cx: 170, cy: 90, baseR: 265 },
  { cx: 430, cy: 255, baseR: 250 },
  { cx: 420, cy: 60, baseR: 220 },
];

export const GroupSpendHeroCard: React.FC<GroupSpendHeroCardProps> = ({
  expenses,
  settlementsCount,
  baseCurrency,
  displayCurrency,
  totalSpendDisplay,
  showTravelAccountConversion,
  totalSpendAccount,
  accountCurrency,
}) => {
  const svgUid = useId().replace(/:/g, '');

  const categorySlices = useMemo(
    () => aggregateCategorySpending(expenses, baseCurrency, displayCurrency),
    [expenses, baseCurrency, displayCurrency]
  );

  const hasCategorySpend = categorySlices.length > 0 && totalSpendDisplay >= 0.01;

  const categoryBarSegments = useMemo(() => {
    let cursor = 0;
    return categorySlices.map((slice) => {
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
  }, [categorySlices]);

  return (
    <section
      aria-label="Total group spend"
      className="relative overflow-hidden rounded-[24px] border border-slate-200/90 dark:border-white/15 bg-gradient-to-br from-white via-slate-50 to-slate-100 dark:from-slate-900 dark:via-[#111827] dark:to-slate-950 shadow-[0_18px_48px_-20px_rgba(15,23,42,0.20)] dark:shadow-[0_24px_60px_-20px_rgba(0,0,0,0.65)] ring-1 ring-inset ring-white/70 dark:ring-white/10"
    >
      {/* Dynamic Category-Wise Radial Mesh Gradient Layer (Dashboard-Matched Aura) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 800 480"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full pointer-events-none select-none"
      >
        <defs>
          {hasCategorySpend ? (
            categorySlices.slice(0, CARD_BLOB_ANCHORS.length).map((slice, idx) => {
              const pal = APPLE_CARD_CATEGORY_PALETTE[slice.category];
              const coreOpacity = Math.min(
                0.88,
                Math.max(0.42, 0.36 + (slice.percent / 100) * 0.62)
              );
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
              <radialGradient id={`${svgUid}-empty-a`} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#E2E8F0" stopOpacity="0.65" />
                <stop offset="60%" stopColor="#F8FAFC" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
              </radialGradient>
              <radialGradient id={`${svgUid}-empty-b`} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#A7F3D0" stopOpacity="0.32" />
                <stop offset="60%" stopColor="#D1FAE5" stopOpacity="0.12" />
                <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
              </radialGradient>
            </>
          )}
        </defs>

        {hasCategorySpend ? (
          categorySlices.slice(0, CARD_BLOB_ANCHORS.length).map((slice, idx) => {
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
            <circle cx="640" cy="80" r="320" fill={`url(#${svgUid}-empty-a)`} />
            <circle cx="150" cy="400" r="280" fill={`url(#${svgUid}-empty-b)`} />
          </>
        )}
      </svg>

      {/* Frosted Contrast Veil for Crisp Legibility in Both Light & Dark Mode */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-white/62 dark:bg-slate-950/58 backdrop-blur-[2px] pointer-events-none"
      />

      {/* Foreground Content */}
      <div className="relative z-10 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Total Group Spend
          </p>
          <span className="font-mono text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
            {expenses.length} {expenses.length === 1 ? 'expense' : 'expenses'} ·{' '}
            {settlementsCount} {settlementsCount === 1 ? 'settlement' : 'settlements'}
          </span>
        </div>

        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums text-slate-900 dark:text-white">
            {formatMoney(totalSpendDisplay, displayCurrency)}
          </p>
          {showTravelAccountConversion && (
            <p className="font-mono text-xs sm:text-sm font-medium text-slate-600/90 dark:text-slate-300/90 tabular-nums">
              ≈ {formatMoney(totalSpendAccount, accountCurrency)}
            </p>
          )}
        </div>

        {hasCategorySpend && (
          <div className="space-y-2.5 pt-0.5">
            <svg
              aria-label="Category share of group spend"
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
              {categorySlices.slice(0, 6).map((slice) => {
                const pal = APPLE_CARD_CATEGORY_PALETTE[slice.category];
                return (
                  <span
                    key={slice.category}
                    className="inline-flex items-center gap-1.5 text-xs font-medium"
                  >
                    <svg aria-hidden="true" viewBox="0 0 10 10" className="w-2.5 h-2.5 shrink-0">
                      <circle cx="5" cy="5" r="5" fill={pal.dot} />
                    </svg>
                    <span className="text-slate-800 dark:text-slate-100">{slice.label}</span>
                    <span className="font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                      {Math.round(slice.percent)}%
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
