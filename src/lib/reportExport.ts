import {
  CurrencyCode,
  DecryptedExpense,
  GroupMember,
} from '../types';
import {
  CategoryBucket,
  MemberSpendingBucket,
  MonthlyBucket,
  YearlyBucket,
} from './balances';
import { CATEGORY_COLORS, CATEGORY_LABELS, convertCurrency, formatMoney } from './currency';
import {
  buildBarTrendChartHtml,
  buildCategoryDonutRows,
  buildDonutChartHtml,
  buildMemberDonutRows,
  buildMonthlyBarItems,
  buildYearlyBarItems,
  loadPaySplitrLogoDataUri,
  loadPaySplitrLogoPng,
  renderBarTrendChartCardPng,
  renderDonutChartCardPng,
  REPORT_DONUT_SERIES_COLORS,
} from './reportCharts';

export interface CsvExportResult {
  status: 'shared' | 'downloaded' | 'cancelled' | 'error';
  filename: string;
  csv: string;
  error?: string;
}

export interface ExpenseReportPayload {
  groupName: string;
  baseCurrency: CurrencyCode;
  reportCurrency: CurrencyCode;
  filterLabel: string;
  isTripGroup?: boolean;
  expenses: DecryptedExpense[];
  members: GroupMember[];
  categoryData: CategoryBucket[];
  monthlyData: MonthlyBucket[];
  yearlyData: YearlyBucket[];
  memberSpendingData: MemberSpendingBucket[];
  totalSpendReport: number;
  budgetReport: number;
  budgetPct: number;
}

export interface PrintReportResult {
  status: 'printed' | 'shared-pdf' | 'downloaded-pdf' | 'cancelled' | 'fallback-needed' | 'error';
  filename?: string;
  error?: string;
}

export function formatGenerationDateLocal(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildReportFilename(groupName: string, extension: 'pdf' | 'csv'): string {
  const cleanGroup = String(groupName || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const safeName = cleanGroup || 'Ledger';
  const dateStr = formatGenerationDateLocal();
  return `PaySplitr- ${safeName} ${dateStr}.${extension}`;
}

function escapeCsvCell(value: string): string {
  const normalized = String(value ?? '');
  if (/[",\r\n]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return `"${normalized}"`;
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizePdfText(value: string): string {
  return String(value ?? '')
    .replace(/₹/g, 'INR ')
    .replace(/€/g, 'EUR ')
    .replace(/£/g, 'GBP ')
    .replace(/¥/g, 'JPY ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatMoneyPdf(amount: number, currency: CurrencyCode): string {
  const isZeroDec = currency === 'JPY';
  const abs = Math.abs(amount);
  const formatted = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    minimumFractionDigits: isZeroDec ? 0 : 2,
    maximumFractionDigits: isZeroDec ? 0 : 2,
  }).format(abs);
  return `${amount < 0 ? '-' : ''}${currency} ${formatted}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const cleaned = hex.replace('#', '').trim();
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((c) => c + c)
          .join('')
      : cleaned;
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) return [4, 120, 87];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    nav.standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    window.matchMedia?.('(display-mode: fullscreen)').matches === true
  );
}

export function isMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return /iPhone|iPad|iPod|Android/i.test(window.navigator.userAgent);
}

export function isInsideIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();

  window.setTimeout(() => {
    if (link.parentNode) {
      link.parentNode.removeChild(link);
    }
  }, 250);

  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

async function tryNativeFileShare(
  file: File,
  title: string
): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'unsupported';
  }
  try {
    if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
      return 'unsupported';
    }
    await navigator.share({
      files: [file],
      title,
    });
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'unsupported';
  }
}

export function buildExpensesCsv(
  groupName: string,
  expenses: DecryptedExpense[],
  members: GroupMember[],
  groupBaseCurrency: CurrencyCode,
  reportCurrency: CurrencyCode = groupBaseCurrency
): { csv: string; filename: string } {
  const memberMap = new Map(members.map((m) => [m.id, m.displayName]));
  const includeSeparateBase = reportCurrency !== groupBaseCurrency;

  const headers = [
    'Date',
    'Description',
    'Category',
    'Paid By',
    'Original Amount',
    'Currency',
    `Amount (${reportCurrency})`,
    ...(includeSeparateBase ? [`Base Amount (${groupBaseCurrency})`] : []),
    'Split Type',
    'Notes',
  ];

  const rows = expenses.map((exp) => {
    const reportVal = convertCurrency(exp.baseAmount, groupBaseCurrency, reportCurrency);
    return [
      escapeCsvCell(exp.expenseDate),
      escapeCsvCell(exp.title),
      escapeCsvCell(CATEGORY_LABELS[exp.category] || exp.category),
      escapeCsvCell(memberMap.get(exp.paidByMemberId) || 'Member'),
      exp.amount.toFixed(2),
      escapeCsvCell(exp.currency),
      reportVal.toFixed(2),
      ...(includeSeparateBase ? [exp.baseAmount.toFixed(2)] : []),
      escapeCsvCell(exp.splitType),
      escapeCsvCell(exp.notes || ''),
    ];
  });

  const csv = [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
  const filename = buildReportFilename(groupName, 'csv');
  return { csv, filename };
}

export async function exportExpensesCsvFile(
  groupName: string,
  expenses: DecryptedExpense[],
  members: GroupMember[],
  groupBaseCurrency: CurrencyCode,
  reportCurrency: CurrencyCode = groupBaseCurrency
): Promise<CsvExportResult> {
  const { csv, filename } = buildExpensesCsv(
    groupName,
    expenses,
    members,
    groupBaseCurrency,
    reportCurrency
  );

  const csvWithBom = `\uFEFF${csv}`;
  const blob = new Blob([csvWithBom], { type: 'text/csv;charset=utf-8;' });

  try {
    triggerBlobDownload(blob, filename);
    return { status: 'downloaded', filename, csv };
  } catch (err) {
    return {
      status: 'error',
      filename,
      csv,
      error: err instanceof Error ? err.message : 'Unable to export CSV file.',
    };
  }
}

export async function generateExpenseReportPdf(
  payload: ExpenseReportPayload
): Promise<{ blob: Blob; file: File; filename: string }> {
  const [{ jsPDF }, logoPng] = await Promise.all([import('jspdf'), loadPaySplitrLogoPng(720)]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 13;
  const contentWidth = pageWidth - marginX * 2;
  const bottomMargin = 16;
  let y = 13;

  const paintPageBg = () => {
    doc.setFillColor(248, 250, 252);
    doc.rect(0, 0, pageWidth, pageHeight, 'F');
  };

  paintPageBg();

  const ensureSpace = (neededMm: number): boolean => {
    if (y + neededMm > pageHeight - bottomMargin) {
      doc.addPage();
      paintPageBg();
      y = 14;
      return true;
    }
    return false;
  };

  const generatedDisplay = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  // --- Branded App-Matched Header Card ---
  const headerH = 31;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, y, contentWidth, headerH, 3.5, 3.5, 'FD');

  // Top tricolor accent ribbon matching PaySplitr brand mark (emerald, mint, gold)
  doc.setFillColor(4, 120, 87);
  doc.rect(marginX + 3, y, contentWidth * 0.62, 1.3, 'F');
  doc.setFillColor(52, 211, 153);
  doc.rect(marginX + 3 + contentWidth * 0.62, y, contentWidth * 0.22, 1.3, 'F');
  doc.setFillColor(245, 158, 11);
  doc.rect(marginX + 3 + contentWidth * 0.84, y, contentWidth * 0.16 - 6, 1.3, 'F');

  // Official PaySplitr SVG Logo (top-left)
  if (logoPng) {
    const logoH = 7.2;
    const logoW = logoH * logoPng.aspectRatio;
    doc.addImage(logoPng.dataUrl, 'PNG', marginX + 5, y + 4.5, logoW, logoH);
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(4, 120, 87);
    doc.text('PaySplitr', marginX + 5, y + 10);
  }

  // Right header metadata
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(4, 120, 87);
  doc.text('EXPENSE REPORT', marginX + contentWidth - 5, y + 7.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(sanitizePdfText(generatedDisplay), marginX + contentWidth - 5, y + 12, {
    align: 'right',
  });

  // Divider inside header
  doc.setDrawColor(241, 245, 249);
  doc.line(marginX + 5, y + 14.5, marginX + contentWidth - 5, y + 14.5);

  // Ledger Title & Filter Metadata
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(15, 23, 42);
  doc.text(sanitizePdfText(payload.groupName), marginX + 5, y + 21.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    sanitizePdfText(
      `Period: ${payload.filterLabel}  |  Currency: ${payload.reportCurrency}  |  ${payload.expenses.length} recorded ${payload.expenses.length === 1 ? 'expense' : 'expenses'}`
    ),
    marginX + 5,
    y + 27.2
  );

  y += headerH + 5;

  // --- Summary KPI Cards Row ---
  const hasBudget = payload.budgetReport > 0;
  const kpiCols = hasBudget ? 3 : 2;
  const kpiGap = 3.5;
  const kpiW = (contentWidth - kpiGap * (kpiCols - 1)) / kpiCols;
  const kpiH = 19;

  const avgSpend =
    payload.expenses.length > 0 ? payload.totalSpendReport / payload.expenses.length : 0;

  const kpis: Array<{
    label: string;
    value: string;
    sub: string;
    accent: [number, number, number];
  }> = [
    {
      label: 'Total Spend',
      value: formatMoneyPdf(payload.totalSpendReport, payload.reportCurrency),
      sub: `Avg ${formatMoneyPdf(avgSpend, payload.reportCurrency)} / item`,
      accent: [4, 120, 87],
    },
    {
      label: 'Recorded Expenses',
      value: `${payload.expenses.length}`,
      sub: `${payload.members.length} ${payload.members.length === 1 ? 'member' : 'members'} in ledger`,
      accent: [15, 23, 42],
    },
  ];

  if (hasBudget) {
    const budgetAccent: [number, number, number] =
      payload.budgetPct >= 100
        ? [220, 38, 38]
        : payload.budgetPct >= 80
        ? [217, 119, 6]
        : [4, 120, 87];
    kpis.push({
      label: 'Budget Used',
      value: `${payload.budgetPct}%`,
      sub: `of ${formatMoneyPdf(payload.budgetReport, payload.reportCurrency)}`,
      accent: budgetAccent,
    });
  }

  kpis.forEach((kpi, idx) => {
    const kx = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(kx, y, kpiW, kpiH, 3, 3, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.label, kx + 4, y + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(kpi.accent[0], kpi.accent[1], kpi.accent[2]);
    doc.text(sanitizePdfText(kpi.value), kx + 4, y + 11.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(sanitizePdfText(kpi.sub), kx + 4, y + 16.3);
  });

  y += kpiH + 4.5;

  // --- Budget Utilization Progress Card (matches AnalyticsReportsView) ---
  if (hasBudget) {
    const bCardH = 14.5;
    ensureSpace(bCardH + 4);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(marginX, y, contentWidth, bCardH, 3, 3, 'FD');

    const statusText =
      payload.budgetPct >= 100
        ? 'Over Budget'
        : payload.budgetPct >= 80
        ? 'Near Limit'
        : 'On Track';
    const barColor: [number, number, number] =
      payload.budgetPct >= 100
        ? [220, 38, 38]
        : payload.budgetPct >= 80
        ? [245, 158, 11]
        : [4, 120, 87];

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text('Budget Utilization', marginX + 4, y + 5.5);

    doc.setTextColor(barColor[0], barColor[1], barColor[2]);
    doc.text(
      `${payload.budgetPct}% used · ${statusText}`,
      marginX + contentWidth - 4,
      y + 5.5,
      { align: 'right' }
    );

    const trackX = marginX + 4;
    const trackW = contentWidth - 8;
    const trackY = y + 8.5;
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(trackX, trackY, trackW, 3, 1.5, 1.5, 'F');

    const fillW = Math.max(2.5, (Math.min(100, payload.budgetPct) / 100) * trackW);
    doc.setFillColor(barColor[0], barColor[1], barColor[2]);
    doc.roundedRect(trackX, trackY, fillW, 3, 1.5, 1.5, 'F');

    y += bCardH + 4.5;
  }

  // --- Helper to embed a full-width app-styled Chart Card image ---
  const addChartCardImage = (img: { dataUrl: string; aspectRatio: number } | null) => {
    if (!img) return;
    const drawW = contentWidth;
    const drawH = drawW / img.aspectRatio;
    ensureSpace(drawH + 4.5);
    doc.addImage(img.dataUrl, 'PNG', marginX, y, drawW, drawH);
    y += drawH + 4.5;
  };

  // --- 1. Category Spending Pattern Donut Chart + Legend Bars ---
  if (payload.categoryData.length > 0) {
    const catChart = renderDonutChartCardPng({
      title: 'Category Spending Pattern',
      centerLabel: 'Total Spend',
      centerValue: formatMoney(payload.totalSpendReport, payload.reportCurrency, true),
      rows: buildCategoryDonutRows(payload.categoryData),
      currency: payload.reportCurrency,
    });
    addChartCardImage(catChart);
  }

  // --- 2. Monthly Spending Pattern Vertical Bar + Trend Chart ---
  if (payload.monthlyData.length > 0) {
    const monthlyChart = renderBarTrendChartCardPng({
      title: 'Monthly Spending Pattern',
      totalLabel: 'Total',
      items: buildMonthlyBarItems(payload.monthlyData),
      currency: payload.reportCurrency,
    });
    addChartCardImage(monthlyChart);
  }

  // --- 3. Yearly Spending Pattern Vertical Bar + Trend Chart (Non-Trip Ledgers) ---
  if (!payload.isTripGroup && payload.yearlyData.length > 0) {
    const yearlyChart = renderBarTrendChartCardPng({
      title: 'Yearly Spending Pattern',
      totalLabel: 'All Years',
      items: buildYearlyBarItems(payload.yearlyData),
      currency: payload.reportCurrency,
    });
    addChartCardImage(yearlyChart);
  }

  // --- 4. Member Spending Distribution Donut Chart + Table ---
  if (payload.memberSpendingData.length > 0) {
    const totalIncurred = payload.memberSpendingData.reduce((s, m) => s + m.incurredTotal, 0);
    if (totalIncurred > 0) {
      const memberChart = renderDonutChartCardPng({
        title: 'Member Spending Distribution',
        centerLabel: 'Total Incurred',
        centerValue: formatMoney(totalIncurred, payload.reportCurrency, true),
        rows: buildMemberDonutRows(payload.memberSpendingData),
        currency: payload.reportCurrency,
      });
      addChartCardImage(memberChart);
    }

    // Member Paid vs Incurred Summary Table Card
    const memberTableH = 14 + payload.memberSpendingData.length * 6.4;
    ensureSpace(Math.min(memberTableH + 4, 48));
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(marginX, y, contentWidth, 8.5, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Member Summary Table', marginX + 4, y + 5.7);
    y += 9.5;

    doc.setFillColor(241, 245, 249);
    doc.rect(marginX, y, contentWidth, 6.5, 'F');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Member', marginX + 3, y + 4.4);
    doc.text('Share', marginX + contentWidth * 0.5, y + 4.4, { align: 'right' });
    doc.text('Paid', marginX + contentWidth * 0.74, y + 4.4, { align: 'right' });
    doc.text('Incurred', marginX + contentWidth - 3, y + 4.4, { align: 'right' });
    y += 6.5;

    payload.memberSpendingData.forEach((m, idx) => {
      ensureSpace(6.8);
      doc.setFillColor(255, 255, 255);
      doc.rect(marginX, y, contentWidth, 6.4, 'F');

      const [r, g, b] = hexToRgb(
        REPORT_DONUT_SERIES_COLORS[idx % REPORT_DONUT_SERIES_COLORS.length]
      );
      doc.setFillColor(r, g, b);
      doc.circle(marginX + 4.5, y + 3.2, 1.15, 'F');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text(sanitizePdfText(m.displayName), marginX + 8, y + 4.3);
      doc.setTextColor(71, 85, 105);
      doc.text(`${m.percent.toFixed(1)}%`, marginX + contentWidth * 0.5, y + 4.3, {
        align: 'right',
      });
      doc.text(
        formatMoneyPdf(m.paidTotal, payload.reportCurrency),
        marginX + contentWidth * 0.74,
        y + 4.3,
        { align: 'right' }
      );
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(
        formatMoneyPdf(m.incurredTotal, payload.reportCurrency),
        marginX + contentWidth - 3,
        y + 4.3,
        { align: 'right' }
      );
      doc.setDrawColor(241, 245, 249);
      doc.line(marginX, y + 6.4, marginX + contentWidth, y + 6.4);
      y += 6.4;
    });

    y += 5;
  }

  // --- 5. Detailed Expense Statement Table ---
  const memberLookup = new Map(payload.members.map((m) => [m.id, m.displayName]));

  const drawStatementHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.rect(marginX, y, contentWidth, 6.8, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, y + 6.8, marginX + contentWidth, y + 6.8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(71, 85, 105);
    doc.text('Date', marginX + 2.5, y + 4.5);
    doc.text('Description', marginX + 23, y + 4.5);
    doc.text('Category', marginX + 77, y + 4.5);
    doc.text('Paid By', marginX + 111, y + 4.5);
    doc.text('Original', marginX + 152, y + 4.5, { align: 'right' });
    doc.text(`In ${payload.reportCurrency}`, marginX + contentWidth - 2.5, y + 4.5, {
      align: 'right',
    });
    y += 6.8;
  };

  ensureSpace(24);
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, y, contentWidth, 9, 2.5, 2.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.8);
  doc.setTextColor(15, 23, 42);
  doc.text('Detailed Expense Statement', marginX + 4, y + 5.9);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `${payload.expenses.length} ${payload.expenses.length === 1 ? 'item' : 'items'}`,
    marginX + contentWidth - 4,
    y + 5.9,
    { align: 'right' }
  );
  y += 10;
  drawStatementHeader();

  if (payload.expenses.length === 0) {
    doc.setFillColor(255, 255, 255);
    doc.rect(marginX, y, contentWidth, 12, 'F');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No expenses recorded for this report period.', marginX + contentWidth / 2, y + 7, {
      align: 'center',
    });
    y += 12;
  } else {
    payload.expenses.forEach((exp, idx) => {
      const didAddPage = ensureSpace(7.2);
      if (didAddPage) {
        drawStatementHeader();
      }
      const reportVal = convertCurrency(
        exp.baseAmount,
        payload.baseCurrency,
        payload.reportCurrency
      );

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
      } else {
        doc.setFillColor(255, 255, 255);
      }
      doc.rect(marginX, y, contentWidth, 6.4, 'F');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(100, 116, 139);
      doc.text(sanitizePdfText(exp.expenseDate), marginX + 2.5, y + 4.4);

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      const titleLines = doc.splitTextToSize(sanitizePdfText(exp.title), 51);
      doc.text(titleLines[0] || '', marginX + 23, y + 4.4);

      // Category color indicator dot
      const [cr, cg, cb] = hexToRgb(CATEGORY_COLORS[exp.category] || '#047857');
      doc.setFillColor(cr, cg, cb);
      doc.circle(marginX + 78.2, y + 3.4, 1.05, 'F');

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      const catLines = doc.splitTextToSize(
        sanitizePdfText(CATEGORY_LABELS[exp.category] || exp.category),
        28
      );
      doc.text(catLines[0] || '', marginX + 81, y + 4.4);

      const payerLines = doc.splitTextToSize(
        sanitizePdfText(memberLookup.get(exp.paidByMemberId) || 'Member'),
        22
      );
      doc.text(payerLines[0] || '', marginX + 111, y + 4.4);

      doc.text(formatMoneyPdf(exp.amount, exp.currency), marginX + 152, y + 4.4, {
        align: 'right',
      });
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(
        formatMoneyPdf(reportVal, payload.reportCurrency),
        marginX + contentWidth - 2.5,
        y + 4.4,
        { align: 'right' }
      );

      doc.setDrawColor(241, 245, 249);
      doc.line(marginX, y + 6.4, marginX + contentWidth, y + 6.4);
      y += 6.4;
    });

    // Total Footer Row
    ensureSpace(8);
    doc.setFillColor(236, 253, 245);
    doc.rect(marginX, y, contentWidth, 7.2, 'F');
    doc.setDrawColor(167, 243, 208);
    doc.line(marginX, y, marginX + contentWidth, y);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(4, 120, 87);
    doc.text('Total Spend', marginX + 3, y + 4.9);
    doc.text(
      formatMoneyPdf(payload.totalSpendReport, payload.reportCurrency),
      marginX + contentWidth - 2.5,
      y + 4.9,
      { align: 'right' }
    );
    y += 7.2;
  }

  // --- Branded Footer on Every Page ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, pageHeight - 11.5, marginX + contentWidth, pageHeight - 11.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(148, 163, 184);
    doc.text(
      sanitizePdfText(`PaySplitr · ${payload.groupName}`),
      marginX,
      pageHeight - 7.5
    );
    doc.text(`Page ${p} of ${totalPages}`, marginX + contentWidth, pageHeight - 7.5, {
      align: 'right',
    });
  }

  const filename = buildReportFilename(payload.groupName, 'pdf');
  const blob = doc.output('blob');
  const file = new File([blob], filename, { type: 'application/pdf' });
  return { blob, file, filename };
}

export function buildPrintableReportHtml(
  payload: ExpenseReportPayload,
  logoDataUri?: string | null
): string {
  const memberLookup = new Map(payload.members.map((m) => [m.id, m.displayName]));
  const generatedAt = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const avgSpend =
    payload.expenses.length > 0 ? payload.totalSpendReport / payload.expenses.length : 0;

  const logoSrc = logoDataUri || `${import.meta.env.BASE_URL || '/'}paysplitr-dark.svg`;

  const categoryChartHtml =
    payload.categoryData.length > 0
      ? buildDonutChartHtml({
          centerLabel: 'Total Spend',
          centerValue: formatMoney(payload.totalSpendReport, payload.reportCurrency, true),
          rows: buildCategoryDonutRows(payload.categoryData),
          currency: payload.reportCurrency,
        })
      : '';

  const monthlyChartHtml =
    payload.monthlyData.length > 0
      ? buildBarTrendChartHtml({
          totalLabel: 'Total',
          items: buildMonthlyBarItems(payload.monthlyData),
          currency: payload.reportCurrency,
        })
      : '';

  const yearlyChartHtml =
    !payload.isTripGroup && payload.yearlyData.length > 0
      ? buildBarTrendChartHtml({
          totalLabel: 'All Years',
          items: buildYearlyBarItems(payload.yearlyData),
          currency: payload.reportCurrency,
        })
      : '';

  const totalIncurred = payload.memberSpendingData.reduce((s, m) => s + m.incurredTotal, 0);
  const memberChartHtml =
    payload.memberSpendingData.length > 0 && totalIncurred > 0
      ? buildDonutChartHtml({
          centerLabel: 'Total Incurred',
          centerValue: formatMoney(totalIncurred, payload.reportCurrency, true),
          rows: buildMemberDonutRows(payload.memberSpendingData),
          currency: payload.reportCurrency,
        })
      : '';

  const memberRows = payload.memberSpendingData
    .map(
      (m, idx) => `
      <tr>
        <td>
          <span class="cat-cell">
            <span class="dot-inline" style="background:${
              REPORT_DONUT_SERIES_COLORS[idx % REPORT_DONUT_SERIES_COLORS.length]
            }"></span>
            <span class="strong">${escapeHtml(m.displayName)}</span>
          </span>
        </td>
        <td class="num mono">${m.percent.toFixed(1)}%</td>
        <td class="num mono">${escapeHtml(formatMoney(m.paidTotal, payload.reportCurrency))}</td>
        <td class="num mono strong">${escapeHtml(
          formatMoney(m.incurredTotal, payload.reportCurrency)
        )}</td>
      </tr>`
    )
    .join('');

  const expenseRows =
    payload.expenses.length === 0
      ? `<tr><td colspan="6" class="empty">No expenses match this report period.</td></tr>`
      : payload.expenses
          .map((exp) => {
            const reportVal = convertCurrency(
              exp.baseAmount,
              payload.baseCurrency,
              payload.reportCurrency
            );
            const catColor = CATEGORY_COLORS[exp.category] || '#047857';
            return `
            <tr>
              <td class="mono nowrap muted">${escapeHtml(exp.expenseDate)}</td>
              <td class="strong">${escapeHtml(exp.title)}</td>
              <td>
                <span class="cat-cell">
                  <span class="dot-inline" style="background:${escapeHtml(catColor)}"></span>
                  <span>${escapeHtml(CATEGORY_LABELS[exp.category] || exp.category)}</span>
                </span>
              </td>
              <td>${escapeHtml(memberLookup.get(exp.paidByMemberId) || 'Member')}</td>
              <td class="num mono nowrap">${escapeHtml(formatMoney(exp.amount, exp.currency))}</td>
              <td class="num mono strong nowrap">${escapeHtml(
                formatMoney(reportVal, payload.reportCurrency)
              )}</td>
            </tr>`;
          })
          .join('');

  const budgetBarColor =
    payload.budgetPct >= 100
      ? '#dc2626'
      : payload.budgetPct >= 80
      ? '#f59e0b'
      : '#047857';
  const budgetStatusLabel =
    payload.budgetPct >= 100
      ? 'Over Budget'
      : payload.budgetPct >= 80
      ? 'Near Limit'
      : 'On Track';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(buildReportFilename(payload.groupName, 'pdf').replace(/\.pdf$/, ''))}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 18px;
      font-family: "DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #0f172a;
      background: #f8fafc;
      font-size: 12px;
      line-height: 1.45;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .page {
      max-width: 780px;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      padding: 16px 18px;
      break-inside: avoid;
    }
    .card-table {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 16px;
      overflow: hidden;
    }
    .brand-card {
      padding: 0;
      overflow: hidden;
    }
    .brand-ribbon {
      height: 4px;
      display: flex;
    }
    .brand-ribbon span:nth-child(1) { flex: 62; background: #047857; }
    .brand-ribbon span:nth-child(2) { flex: 22; background: #34d399; }
    .brand-ribbon span:nth-child(3) { flex: 16; background: #f59e0b; }
    .brand-inner {
      padding: 16px 20px;
    }
    .brand-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 12px;
      border-bottom: 1px solid #f1f5f9;
    }
    .brand-logo {
      height: 26px;
      width: auto;
      display: block;
    }
    .brand-meta-right {
      text-align: right;
    }
    .brand-eyebrow {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: #047857;
      text-transform: uppercase;
    }
    .brand-date {
      font-size: 11px;
      color: #64748b;
      margin-top: 2px;
    }
    .brand-title {
      margin: 12px 0 0;
      font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 19px;
      font-weight: 700;
      color: #0f172a;
    }
    .brand-sub {
      margin: 3px 0 0;
      font-size: 11.5px;
      color: #64748b;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 12px;
    }
    .kpi {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 13px 15px;
    }
    .kpi-label {
      font-size: 11px;
      font-weight: 600;
      color: #64748b;
    }
    .kpi-val {
      font-size: 18px;
      font-weight: 700;
      margin-top: 4px;
      color: #0f172a;
    }
    .kpi-val.emerald { color: #047857; }
    .kpi-sub {
      font-size: 10.5px;
      color: #94a3b8;
      margin-top: 2px;
    }
    .section-title {
      margin: 0 0 12px;
      font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 13.5px;
      font-weight: 700;
      color: #0f172a;
    }
    .budget-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      margin-bottom: 8px;
    }
    .budget-track {
      height: 9px;
      border-radius: 999px;
      background: #f1f5f9;
      overflow: hidden;
    }
    .budget-fill {
      height: 100%;
      border-radius: 999px;
    }
    .donut-grid {
      display: grid;
      grid-template-columns: 164px 1fr;
      gap: 18px;
      align-items: center;
    }
    .donut-wrap {
      position: relative;
      width: 144px;
      height: 144px;
      margin: 0 auto;
    }
    .donut-center {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 0 12px;
    }
    .donut-center-label {
      font-size: 10px;
      color: #64748b;
    }
    .donut-center-val {
      font-size: 12.5px;
      font-weight: 700;
      color: #0f172a;
      margin-top: 2px;
    }
    .legend-list {
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .legend-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      font-size: 11.5px;
      margin-bottom: 4px;
    }
    .legend-left {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }
    .swatch {
      width: 9px;
      height: 9px;
      border-radius: 3px;
      flex-shrink: 0;
    }
    .legend-name { font-weight: 600; color: #1e293b; }
    .legend-val { color: #475569; white-space: nowrap; font-size: 11px; }
    .bar-track {
      height: 5px;
      border-radius: 999px;
      background: #f1f5f9;
      overflow: hidden;
    }
    .bar-fill {
      height: 100%;
      border-radius: 999px;
    }
    .bar-meta {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10.5px;
      color: #64748b;
      margin-bottom: 8px;
    }
    .bar-legend {
      display: inline-flex;
      align-items: center;
      gap: 10px;
    }
    .bar-legend span {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .bar-legend i.dot {
      display: inline-block;
      width: 7px;
      height: 7px;
      border-radius: 2px;
    }
    .bar-legend i.line {
      display: inline-block;
      width: 11px;
      height: 2px;
      background: #0f172a;
      border-radius: 2px;
    }
    .bar-svg {
      width: 100%;
      height: auto;
      display: block;
    }
    .table-header-bar {
      padding: 13px 18px;
      border-bottom: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .table-header-bar h2 {
      margin: 0;
      font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 13.5px;
      font-weight: 700;
      color: #0f172a;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    thead { display: table-header-group; }
    tr { break-inside: avoid; }
    th {
      text-align: left;
      font-size: 10.5px;
      font-weight: 700;
      color: #475569;
      background: #f8fafc;
      padding: 8px 12px;
      border-bottom: 1px solid #e2e8f0;
    }
    td {
      padding: 8px 12px;
      border-bottom: 1px solid #f1f5f9;
      color: #334155;
      font-size: 11.5px;
      vertical-align: middle;
    }
    tbody tr:nth-child(even) { background: #fcfdff; }
    tfoot td {
      background: #ecfdf5;
      color: #047857;
      font-weight: 700;
      border-top: 1px solid #a7f3d0;
      border-bottom: none;
    }
    .cat-cell {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .dot-inline {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      flex-shrink: 0;
    }
    .num { text-align: right; }
    .strong { font-weight: 600; color: #0f172a; }
    .muted { color: #64748b; }
    .mono { font-variant-numeric: tabular-nums; font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace; }
    .nowrap { white-space: nowrap; }
    .empty { text-align: center; color: #64748b; padding: 20px; }
    .footer {
      text-align: center;
      font-size: 10.5px;
      color: #94a3b8;
      padding-top: 4px;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
    }
  </style>
</head>
<body>
  <div class="page">
    <div class="card brand-card">
      <div class="brand-ribbon"><span></span><span></span><span></span></div>
      <div class="brand-inner">
        <div class="brand-top">
          <img src="${logoSrc}" alt="PaySplitr" class="brand-logo" />
          <div class="brand-meta-right">
            <div class="brand-eyebrow">Expense Report</div>
            <div class="brand-date">${escapeHtml(generatedAt)}</div>
          </div>
        </div>
        <h1 class="brand-title">${escapeHtml(payload.groupName)}</h1>
        <p class="brand-sub">Period: ${escapeHtml(payload.filterLabel)} · Reporting in ${escapeHtml(
          payload.reportCurrency
        )} · ${payload.expenses.length} recorded ${
          payload.expenses.length === 1 ? 'expense' : 'expenses'
        }</p>
      </div>
    </div>

    <div class="kpis">
      <div class="kpi">
        <div class="kpi-label">Total Spend</div>
        <div class="kpi-val emerald mono">${escapeHtml(
          formatMoney(payload.totalSpendReport, payload.reportCurrency)
        )}</div>
        <div class="kpi-sub mono">Avg ${escapeHtml(
          formatMoney(avgSpend, payload.reportCurrency)
        )} / item</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Recorded Expenses</div>
        <div class="kpi-val mono">${payload.expenses.length}</div>
        <div class="kpi-sub">${payload.members.length} ${
          payload.members.length === 1 ? 'member' : 'members'
        } in ledger</div>
      </div>
      ${
        payload.budgetReport > 0
          ? `<div class="kpi">
              <div class="kpi-label">Budget Used</div>
              <div class="kpi-val mono" style="color:${budgetBarColor}">${payload.budgetPct}%</div>
              <div class="kpi-sub mono">of ${escapeHtml(
                formatMoney(payload.budgetReport, payload.reportCurrency)
              )}</div>
            </div>`
          : ''
      }
    </div>

    ${
      payload.budgetReport > 0
        ? `<div class="card">
            <div class="budget-head">
              <span class="section-title" style="margin:0">Budget Utilization</span>
              <span class="mono" style="font-size:11.5px;font-weight:700;color:${budgetBarColor}">${payload.budgetPct}% used · ${budgetStatusLabel}</span>
            </div>
            <div class="budget-track">
              <div class="budget-fill" style="width:${Math.min(
                100,
                payload.budgetPct
              )}%;background:${budgetBarColor}"></div>
            </div>
          </div>`
        : ''
    }

    ${
      categoryChartHtml
        ? `<div class="card">
            <h2 class="section-title">Category Spending Pattern</h2>
            ${categoryChartHtml}
          </div>`
        : ''
    }

    ${
      monthlyChartHtml
        ? `<div class="card">
            <h2 class="section-title">Monthly Spending Pattern</h2>
            ${monthlyChartHtml}
          </div>`
        : ''
    }

    ${
      yearlyChartHtml
        ? `<div class="card">
            <h2 class="section-title">Yearly Spending Pattern</h2>
            ${yearlyChartHtml}
          </div>`
        : ''
    }

    ${
      memberChartHtml
        ? `<div class="card">
            <h2 class="section-title">Member Spending Distribution</h2>
            ${memberChartHtml}
          </div>`
        : ''
    }

    ${
      payload.memberSpendingData.length > 0
        ? `<div class="card-table">
            <div class="table-header-bar">
              <h2>Member Summary Table</h2>
              <span class="mono muted" style="font-size:11px">${payload.memberSpendingData.length} members</span>
            </div>
            <table>
              <thead>
                <tr>
                  <th>Member</th>
                  <th class="num">Share</th>
                  <th class="num">Paid</th>
                  <th class="num">Incurred</th>
                </tr>
              </thead>
              <tbody>${memberRows}</tbody>
            </table>
          </div>`
        : ''
    }

    <div class="card-table">
      <div class="table-header-bar">
        <h2>Detailed Expense Statement</h2>
        <span class="mono muted" style="font-size:11px">${payload.expenses.length} items</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Description</th>
            <th>Category</th>
            <th>Paid By</th>
            <th class="num">Original</th>
            <th class="num">In ${escapeHtml(payload.reportCurrency)}</th>
          </tr>
        </thead>
        <tbody>${expenseRows}</tbody>
        ${
          payload.expenses.length > 0
            ? `<tfoot>
                <tr>
                  <td colspan="5">Total Spend</td>
                  <td class="num mono nowrap">${escapeHtml(
                    formatMoney(payload.totalSpendReport, payload.reportCurrency)
                  )}</td>
                </tr>
              </tfoot>`
            : ''
        }
      </table>
    </div>

    <div class="footer">PaySplitr · ${escapeHtml(payload.groupName)} · Generated ${escapeHtml(
      generatedAt
    )}</div>
  </div>
</body>
</html>`;
}

export function buildPlainTextReport(payload: ExpenseReportPayload): string {
  const memberLookup = new Map(payload.members.map((m) => [m.id, m.displayName]));
  const lines: string[] = [
    `PaySplitr — ${payload.groupName} Expense Report`,
    `Period: ${payload.filterLabel} | Reporting in ${payload.reportCurrency}`,
    `Total Spend: ${formatMoney(payload.totalSpendReport, payload.reportCurrency)} (${payload.expenses.length} expenses)`,
  ];

  if (payload.budgetReport > 0) {
    lines.push(
      `Budget: ${payload.budgetPct}% used (${formatMoney(payload.budgetReport, payload.reportCurrency)})`
    );
  }

  if (payload.categoryData.length > 0) {
    lines.push('', 'Category Breakdown:');
    payload.categoryData.forEach((cat) => {
      lines.push(
        `- ${cat.label}: ${formatMoney(cat.total, payload.reportCurrency)} (${cat.percent.toFixed(1)}%, ${cat.count} items)`
      );
    });
  }

  if (payload.expenses.length > 0) {
    lines.push('', 'Detailed Statement:');
    payload.expenses.forEach((exp, i) => {
      const reportVal = convertCurrency(
        exp.baseAmount,
        payload.baseCurrency,
        payload.reportCurrency
      );
      const payer = memberLookup.get(exp.paidByMemberId) || 'Member';
      lines.push(
        `${i + 1}. ${exp.expenseDate} | ${exp.title} | ${CATEGORY_LABELS[exp.category]} | Paid by ${payer} | ${formatMoney(reportVal, payload.reportCurrency)}`
      );
    });
  }

  return lines.join('\n');
}

export async function sharePdfFileNative(
  file: File,
  title: string
): Promise<'shared-pdf' | 'cancelled' | 'unsupported'> {
  const shareResult = await tryNativeFileShare(file, title);
  if (shareResult === 'shared') return 'shared-pdf';
  if (shareResult === 'cancelled') return 'cancelled';
  return 'unsupported';
}

export async function printOrShareExpenseReport(
  payload: ExpenseReportPayload
): Promise<PrintReportResult> {
  if (isStandalonePwa() || isMobileDevice()) {
    try {
      const { blob, filename } = await generateExpenseReportPdf(payload);
      triggerBlobDownload(blob, filename);
      return { status: 'downloaded-pdf', filename };
    } catch (err) {
      return {
        status: 'error',
        error: err instanceof Error ? err.message : 'Unable to generate PDF report.',
      };
    }
  }

  const logoDataUri = await loadPaySplitrLogoDataUri();

  return new Promise<PrintReportResult>((resolve) => {
    const html = buildPrintableReportHtml(payload, logoDataUri);
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';

    let settled = false;
    let printDialogOpened = false;

    const cleanup = () => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    const finish = (result: PrintReportResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    iframe.onload = () => {
      const win = iframe.contentWindow;
      if (!win) {
        cleanup();
        finish({ status: 'fallback-needed' });
        return;
      }

      const handleBeforePrint = () => {
        printDialogOpened = true;
      };
      const handleAfterPrint = () => {
        window.setTimeout(cleanup, 300);
      };

      win.addEventListener('beforeprint', handleBeforePrint);
      win.addEventListener('afterprint', handleAfterPrint);

      try {
        win.focus();
        win.print();
      } catch {
        cleanup();
        finish({ status: 'fallback-needed' });
        return;
      }

      window.setTimeout(() => {
        if (printDialogOpened) {
          finish({ status: 'printed' });
          window.setTimeout(cleanup, 60_000);
        } else {
          cleanup();
          finish({ status: 'fallback-needed' });
        }
      }, 300);
    };

    iframe.srcdoc = html;
    document.body.appendChild(iframe);
  });
}
