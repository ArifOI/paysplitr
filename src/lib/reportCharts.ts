import { CurrencyCode } from '../types';
import { CategoryBucket, MemberSpendingBucket, MonthlyBucket, YearlyBucket } from './balances';
import { CATEGORY_COLORS, formatMoney } from './currency';

export const REPORT_DONUT_SERIES_COLORS = [
  '#047857',
  '#0EA5E9',
  '#6366F1',
  '#F59E0B',
  '#EC4899',
  '#14B8A6',
  '#8B5CF6',
  '#64748B',
];

const SANS_FONT = '"DM Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const DISPLAY_FONT = '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const MONO_FONT = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

export interface RenderedImageAsset {
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  aspectRatio: number;
}

function getLogoUrl(file = 'paysplitr-dark.svg'): string {
  const base = import.meta.env.BASE_URL || '/';
  return base.endsWith('/') ? `${base}${file}` : `${base}/${file}`;
}

/**
 * Loads the official PaySplitr SVG logo and rasterizes it at high DPI for crisp PDF embedding.
 */
export async function loadPaySplitrLogoPng(
  targetWidthPx = 680
): Promise<RenderedImageAsset | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const url = getLogoUrl('paysplitr-dark.svg');
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const svgText = await res.text();
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to load logo SVG'));
        el.src = objectUrl;
      });

      const aspectRatio = 848 / 140;
      const widthPx = targetWidthPx;
      const heightPx = Math.round(targetWidthPx / aspectRatio);
      const canvas = document.createElement('canvas');
      canvas.width = widthPx;
      canvas.height = heightPx;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.clearRect(0, 0, widthPx, heightPx);
      ctx.drawImage(img, 0, 0, widthPx, heightPx);
      return {
        dataUrl: canvas.toDataURL('image/png'),
        widthPx,
        heightPx,
        aspectRatio,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

export async function loadPaySplitrLogoDataUri(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  try {
    const res = await fetch(getLogoUrl('paysplitr-dark.svg'));
    if (!res.ok) return null;
    const svgText = await res.text();
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
  } catch {
    return null;
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawTopRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h);
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
}

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

export interface DonutChartRow {
  label: string;
  value: number;
  percent: number;
  color: string;
  meta?: string;
}

/**
 * Renders a high-DPI PaySplitr-style Donut Chart + colorful legend progress bars card onto Canvas.
 */
export function renderDonutChartCardPng(options: {
  title: string;
  centerLabel: string;
  centerValue: string;
  rows: DonutChartRow[];
  currency: CurrencyCode;
}): RenderedImageAsset | null {
  if (typeof document === 'undefined' || options.rows.length === 0) return null;

  const scale = 2.5;
  const visibleRows = options.rows.slice(0, 8);
  const logicalW = 760;
  const rowsHeight = Math.max(196, visibleRows.length * 32 + 12);
  const logicalH = 62 + rowsHeight + 22;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(logicalW * scale);
  canvas.height = Math.round(logicalH * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(scale, scale);

  // Outer card matching app: rounded-2xl bg-white border-slate-200
  drawRoundedRect(ctx, 1, 1, logicalW - 2, logicalH - 2, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Card Title
  ctx.font = `700 15px ${DISPLAY_FONT}`;
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(options.title, 22, 30);

  // Subtle divider
  ctx.beginPath();
  ctx.moveTo(22, 49);
  ctx.lineTo(logicalW - 22, 49);
  ctx.strokeStyle = '#f1f5f9';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Donut on the left
  const total = options.rows.reduce((sum, r) => sum + Math.max(0, r.value), 0);
  const cx = 132;
  const cy = 54 + rowsHeight / 2;
  const outerR = 82;
  const innerR = 57;

  if (total > 0) {
    let startRad = -Math.PI / 2;
    const gapRad = options.rows.filter((r) => r.value > 0).length > 1 ? 0.018 : 0;

    for (const row of options.rows) {
      if (row.value <= 0) continue;
      const sweep = (row.value / total) * Math.PI * 2;
      const segStart = startRad + gapRad / 2;
      const segEnd = startRad + Math.max(sweep - gapRad / 2, 0.01);

      ctx.beginPath();
      ctx.arc(cx, cy, outerR, segStart, segEnd, false);
      ctx.arc(cx, cy, innerR, segEnd, segStart, true);
      ctx.closePath();
      ctx.fillStyle = row.color;
      ctx.fill();

      startRad += sweep;
    }
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.arc(cx, cy, innerR, Math.PI * 2, 0, true);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
  }

  // Center Donut Labels
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `500 11px ${SANS_FONT}`;
  ctx.fillStyle = '#64748b';
  ctx.fillText(options.centerLabel, cx, cy - 10);

  ctx.font = `700 14px ${MONO_FONT}`;
  ctx.fillStyle = '#0f172a';
  ctx.fillText(truncateCanvasText(ctx, options.centerValue, 102), cx, cy + 10);

  // Right-side legend + colorful progress bars
  const listX = 252;
  const listW = logicalW - listX - 24;
  const totalListH = visibleRows.length * 32;
  let rowY = 54 + Math.max(8, (rowsHeight - totalListH) / 2);

  for (const row of visibleRows) {
    // Swatch
    drawRoundedRect(ctx, listX, rowY + 3, 10, 10, 3);
    ctx.fillStyle = row.color;
    ctx.fill();

    // Value + percent right-aligned
    const valueText = `${formatMoney(row.value, options.currency)} · ${row.percent.toFixed(1)}%`;
    ctx.font = `600 11.5px ${MONO_FONT}`;
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(valueText, listX + listW, rowY + 8);
    const valWidth = ctx.measureText(valueText).width;

    // Label left-aligned
    ctx.font = `600 12px ${SANS_FONT}`;
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'left';
    const labelStr = row.meta ? `${row.label} (${row.meta})` : row.label;
    ctx.fillText(truncateCanvasText(ctx, labelStr, Math.max(80, listW - valWidth - 28)), listX + 16, rowY + 8);

    // Track bar
    const barY = rowY + 19;
    const barH = 6;
    drawRoundedRect(ctx, listX, barY, listW, barH, 3);
    ctx.fillStyle = '#f1f5f9';
    ctx.fill();

    // Fill bar
    const fillW = row.value > 0 ? Math.max(8, (Math.min(100, row.percent) / 100) * listW) : 0;
    if (fillW > 0) {
      drawRoundedRect(ctx, listX, barY, fillW, barH, 3);
      ctx.fillStyle = row.color;
      ctx.fill();
    }

    rowY += 32;
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    widthPx: logicalW,
    heightPx: logicalH,
    aspectRatio: logicalW / logicalH,
  };
}

export interface BarTrendItem {
  label: string;
  total: number;
  count: number;
}

/**
 * Renders a high-DPI PaySplitr-style Vertical Bar Chart with Red (Up) / Emerald (Down) / Slate (Baseline)
 * bars and smooth overlaid Bezier trend line matching MonthlySpendingChart & YearlySpendingChart.
 */
export function renderBarTrendChartCardPng(options: {
  title: string;
  totalLabel: string;
  items: BarTrendItem[];
  currency: CurrencyCode;
}): RenderedImageAsset | null {
  if (typeof document === 'undefined' || options.items.length === 0) return null;

  const scale = 2.5;
  const items = options.items.slice(-12); // Keep chart legible with up to 12 most recent periods
  const logicalW = 760;
  const logicalH = 290;

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(logicalW * scale);
  canvas.height = Math.round(logicalH * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(scale, scale);

  // Outer card
  drawRoundedRect(ctx, 1, 1, logicalW - 2, logicalH - 2, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Header row
  ctx.font = `700 15px ${DISPLAY_FONT}`;
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(options.title, 22, 28);

  const maxVal = Math.max(...items.map((d) => d.total), 1);
  const totalSpend = items.reduce((s, d) => s + d.total, 0);

  // Peak / Total meta on left, Up / Down / Trend legend on right
  ctx.font = `500 11px ${MONO_FONT}`;
  ctx.fillStyle = '#64748b';
  ctx.fillText(
    `Peak: ${formatMoney(maxVal, options.currency, true)}  ·  ${options.totalLabel}: ${formatMoney(totalSpend, options.currency, true)}`,
    22,
    50
  );

  // Legend
  let legX = logicalW - 22;
  ctx.textAlign = 'right';
  ctx.font = `500 11px ${SANS_FONT}`;
  if (items.length >= 2) {
    ctx.fillStyle = '#475569';
    ctx.fillText('Trend', legX, 50);
    legX -= ctx.measureText('Trend').width + 6;
    ctx.beginPath();
    ctx.moveTo(legX - 12, 50);
    ctx.lineTo(legX, 50);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.stroke();
    legX -= 22;
  }

  ctx.fillStyle = '#475569';
  ctx.fillText('Down', legX, 50);
  legX -= ctx.measureText('Down').width + 6;
  drawRoundedRect(ctx, legX - 8, 46, 8, 8, 2);
  ctx.fillStyle = '#047857';
  ctx.fill();
  legX -= 18;

  ctx.fillStyle = '#475569';
  ctx.fillText('Up', legX, 50);
  legX -= ctx.measureText('Up').width + 6;
  drawRoundedRect(ctx, legX - 8, 46, 8, 8, 2);
  ctx.fillStyle = '#dc2626';
  ctx.fill();

  // Plot area
  const plotLeft = 24;
  const plotRight = logicalW - 24;
  const plotTop = 76;
  const plotBottom = 248;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;

  // Dashed reference lines (100% & 50%)
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(plotLeft, plotTop);
  ctx.lineTo(plotRight, plotTop);
  ctx.moveTo(plotLeft, plotTop + plotH / 2);
  ctx.lineTo(plotRight, plotTop + plotH / 2);
  ctx.stroke();
  ctx.restore();

  // Baseline axis
  ctx.beginPath();
  ctx.moveTo(plotLeft, plotBottom);
  ctx.lineTo(plotRight, plotBottom);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1;
  ctx.stroke();

  const colW = plotW / items.length;
  const barW = Math.min(58, Math.max(22, colW * 0.62));

  const points: Array<{ x: number; y: number; color: string }> = [];

  items.forEach((item, idx) => {
    const prev = idx > 0 ? items[idx - 1].total : null;
    const color =
      prev === null ? '#334155' : item.total > prev ? '#dc2626' : '#047857';
    const ratio = Math.max(0.18, item.total / maxVal);
    const barH = ratio * plotH;
    const centerX = plotLeft + colW * (idx + 0.5);
    const barX = centerX - barW / 2;
    const barY = plotBottom - barH;

    points.push({ x: centerX, y: barY, color });

    // Bar
    drawTopRoundedRect(ctx, barX, barY, barW, barH, 8);
    ctx.fillStyle = color;
    ctx.fill();

    // Compact value label inside bar top (or above if narrow/short)
    const valStr = formatMoney(item.total, options.currency, true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 9.5px ${MONO_FONT}`;
    if (barH >= 28 && barW >= 34) {
      ctx.fillStyle = '#ffffff';
      ctx.fillText(truncateCanvasText(ctx, valStr, barW - 6), centerX, barY + 14);
    } else {
      ctx.fillStyle = '#0f172a';
      ctx.fillText(truncateCanvasText(ctx, valStr, colW - 4), centerX, barY - 10);
    }

    // X-axis label
    ctx.font = `500 10.5px ${MONO_FONT}`;
    ctx.fillStyle = '#64748b';
    ctx.fillText(truncateCanvasText(ctx, item.label, colW - 4), centerX, plotBottom + 18);
  });

  // Smooth Catmull-Rom trend line overlaid across bar crests
  if (points.length >= 2) {
    const traceTrend = () => {
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      if (points.length === 2) {
        ctx.lineTo(points[1].x, points[1].y);
        return;
      }
      for (let i = 0; i < points.length - 1; i++) {
        const p0 = points[Math.max(0, i - 1)];
        const p1 = points[i];
        const p2 = points[i + 1];
        const p3 = points[Math.min(points.length - 1, i + 2)];
        const cp1x = p1.x + (p2.x - p0.x) / 6;
        const cp1y = Math.max(plotTop, Math.min(plotBottom, p1.y + (p2.y - p0.y) / 6));
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        const cp2y = Math.max(plotTop, Math.min(plotBottom, p2.y - (p3.y - p1.y) / 6));
        ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
      }
    };

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    traceTrend();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 4.5;
    ctx.stroke();

    traceTrend();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Anchor nodes
    for (const pt of points) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = pt.color;
      ctx.fill();
    }
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    widthPx: logicalW,
    heightPx: logicalH,
    aspectRatio: logicalW / logicalH,
  };
}

export function buildCategoryDonutRows(categoryData: CategoryBucket[]): DonutChartRow[] {
  return categoryData.map((cat) => ({
    label: cat.label,
    value: cat.total,
    percent: cat.percent,
    color: CATEGORY_COLORS[cat.category] || '#047857',
    meta: `${cat.count}`,
  }));
}

export function buildMemberDonutRows(memberData: MemberSpendingBucket[]): DonutChartRow[] {
  return memberData.map((m, idx) => ({
    label: m.displayName,
    value: m.incurredTotal,
    percent: m.percent,
    color: REPORT_DONUT_SERIES_COLORS[idx % REPORT_DONUT_SERIES_COLORS.length],
  }));
}

export function buildMonthlyBarItems(monthlyData: MonthlyBucket[]): BarTrendItem[] {
  return monthlyData.map((m) => ({
    label: m.label,
    total: m.total,
    count: m.count,
  }));
}

export function buildYearlyBarItems(yearlyData: YearlyBucket[]): BarTrendItem[] {
  return yearlyData.map((y) => ({
    label: y.year,
    total: y.total,
    count: y.count,
  }));
}

// --- Inline SVG builders for the Printable HTML Report (crisp vector output at any print DPI) ---

function escapeSvgText(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number
): string {
  const sweep = endAngle - startAngle;
  if (sweep >= 359.9) {
    return [
      `M ${cx} ${cy - outerR}`,
      `A ${outerR} ${outerR} 0 1 1 ${cx} ${cy + outerR}`,
      `A ${outerR} ${outerR} 0 1 1 ${cx} ${cy - outerR}`,
      `M ${cx} ${cy - innerR}`,
      `A ${innerR} ${innerR} 0 1 0 ${cx} ${cy + innerR}`,
      `A ${innerR} ${innerR} 0 1 0 ${cx} ${cy - innerR}`,
      'Z',
    ].join(' ');
  }
  const o1 = polarToCartesian(cx, cy, outerR, startAngle);
  const o2 = polarToCartesian(cx, cy, outerR, endAngle);
  const i2 = polarToCartesian(cx, cy, innerR, endAngle);
  const i1 = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArc = sweep > 180 ? 1 : 0;
  return [
    `M ${o1.x.toFixed(2)} ${o1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${o2.x.toFixed(2)} ${o2.y.toFixed(2)}`,
    `L ${i2.x.toFixed(2)} ${i2.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${i1.x.toFixed(2)} ${i1.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function buildDonutChartHtml(options: {
  centerLabel: string;
  centerValue: string;
  rows: DonutChartRow[];
  currency: CurrencyCode;
}): string {
  const total = options.rows.reduce((sum, r) => sum + Math.max(0, r.value), 0);
  let angle = 0;
  const activeCount = options.rows.filter((r) => r.value > 0).length;
  const gapDeg = activeCount > 1 ? 1.1 : 0;

  const paths = options.rows
    .map((row) => {
      if (row.value <= 0 || total <= 0) return '';
      const sweep = (row.value / total) * 360;
      const start = angle + gapDeg / 2;
      const end = angle + Math.max(sweep - gapDeg / 2, 0.4);
      angle += sweep;
      const d = describeDonutArc(70, 70, 62, 44, start, end);
      return `<path d="${d}" fill="${escapeSvgText(row.color)}" fill-rule="evenodd" />`;
    })
    .join('');

  const legendHtml = options.rows
    .map(
      (row) => `
      <div class="legend-item">
        <div class="legend-row">
          <span class="legend-left">
            <span class="swatch" style="background:${escapeSvgText(row.color)}"></span>
            <span class="legend-name">${escapeSvgText(row.label)}${
              row.meta ? ` <span class="muted">(${escapeSvgText(row.meta)})</span>` : ''
            }</span>
          </span>
          <span class="legend-val mono">${escapeSvgText(
            formatMoney(row.value, options.currency)
          )} · ${row.percent.toFixed(1)}%</span>
        </div>
        <div class="bar-track">
          <div class="bar-fill" style="width:${
            row.value > 0 ? Math.max(4, Math.min(100, row.percent)) : 0
          }%;background:${escapeSvgText(row.color)}"></div>
        </div>
      </div>`
    )
    .join('');

  return `
    <div class="donut-grid">
      <div class="donut-wrap">
        <svg viewBox="0 0 140 140" width="144" height="144" aria-hidden="true">
          ${paths || '<circle cx="70" cy="70" r="53" fill="none" stroke="#e2e8f0" stroke-width="18" />'}
        </svg>
        <div class="donut-center">
          <div class="donut-center-label">${escapeSvgText(options.centerLabel)}</div>
          <div class="donut-center-val mono">${escapeSvgText(options.centerValue)}</div>
        </div>
      </div>
      <div class="legend-list">${legendHtml}</div>
    </div>`;
}

export function buildBarTrendChartHtml(options: {
  totalLabel: string;
  items: BarTrendItem[];
  currency: CurrencyCode;
}): string {
  const items = options.items.slice(-12);
  if (items.length === 0) return '';

  const maxVal = Math.max(...items.map((d) => d.total), 1);
  const totalSpend = items.reduce((s, d) => s + d.total, 0);

  const svgW = 680;
  const svgH = 190;
  const plotLeft = 10;
  const plotRight = svgW - 10;
  const plotTop = 18;
  const plotBottom = 160;
  const plotW = plotRight - plotLeft;
  const plotH = plotBottom - plotTop;
  const colW = plotW / items.length;
  const barW = Math.min(50, Math.max(20, colW * 0.62));

  const points: Array<{ x: number; y: number; color: string }> = [];
  const barsSvg = items
    .map((item, idx) => {
      const prev = idx > 0 ? items[idx - 1].total : null;
      const color =
        prev === null ? '#334155' : item.total > prev ? '#dc2626' : '#047857';
      const ratio = Math.max(0.18, item.total / maxVal);
      const barH = ratio * plotH;
      const cx = plotLeft + colW * (idx + 0.5);
      const bx = cx - barW / 2;
      const by = plotBottom - barH;
      points.push({ x: cx, y: by, color });
      const valStr = formatMoney(item.total, options.currency, true);
      const insideLabel = barH >= 26 && barW >= 30;

      return `
        <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="6" fill="${color}" />
        <text x="${cx.toFixed(1)}" y="${(insideLabel ? by + 13 : by - 5).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="${insideLabel ? '#ffffff' : '#0f172a'}">${escapeSvgText(valStr)}</text>
        <text x="${cx.toFixed(1)}" y="${(plotBottom + 16).toFixed(1)}" text-anchor="middle" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#64748b">${escapeSvgText(item.label)}</text>
      `;
    })
    .join('');

  let trendSvg = '';
  if (points.length >= 2) {
    let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
    if (points.length === 2) {
      d += ` L ${points[1].x.toFixed(1)} ${points[1].y.toFixed(1)}`;
    } else {
      for (let i = 0; i < points.length - 1; i++) {
        const p0 = points[Math.max(0, i - 1)];
        const p1 = points[i];
        const p2 = points[i + 1];
        const p3 = points[Math.min(points.length - 1, i + 2)];
        const cp1x = p1.x + (p2.x - p0.x) / 6;
        const cp1y = Math.max(plotTop, Math.min(plotBottom, p1.y + (p2.y - p0.y) / 6));
        const cp2x = p2.x - (p3.x - p1.x) / 6;
        const cp2y = Math.max(plotTop, Math.min(plotBottom, p2.y - (p3.y - p1.y) / 6));
        d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
      }
    }
    const dots = points
      .map(
        (pt) =>
          `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="3.6" fill="#ffffff" /><circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="2.3" fill="${pt.color}" />`
      )
      .join('');
    trendSvg = `
      <path d="${d}" fill="none" stroke="#ffffff" stroke-opacity="0.9" stroke-width="4" stroke-linecap="round" />
      <path d="${d}" fill="none" stroke="#0f172a" stroke-width="1.8" stroke-linecap="round" />
      ${dots}
    `;
  }

  return `
    <div class="bar-meta">
      <span class="mono">Peak: ${escapeSvgText(formatMoney(maxVal, options.currency, true))} · ${escapeSvgText(options.totalLabel)}: ${escapeSvgText(formatMoney(totalSpend, options.currency, true))}</span>
      <span class="bar-legend">
        <span><i class="dot" style="background:#dc2626"></i>Up</span>
        <span><i class="dot" style="background:#047857"></i>Down</span>
        ${items.length >= 2 ? '<span><i class="line"></i>Trend</span>' : ''}
      </span>
    </div>
    <svg viewBox="0 0 ${svgW} ${svgH}" class="bar-svg" aria-hidden="true">
      <line x1="${plotLeft}" y1="${plotTop}" x2="${plotRight}" y2="${plotTop}" stroke="#e2e8f0" stroke-dasharray="4 4" />
      <line x1="${plotLeft}" y1="${(plotTop + plotH / 2).toFixed(1)}" x2="${plotRight}" y2="${(plotTop + plotH / 2).toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="4 4" />
      <line x1="${plotLeft}" y1="${plotBottom}" x2="${plotRight}" y2="${plotBottom}" stroke="#cbd5e1" />
      ${barsSvg}
      ${trendSvg}
    </svg>`;
}
