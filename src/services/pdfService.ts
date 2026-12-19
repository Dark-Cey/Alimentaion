import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {AppSettings, Store} from '../types/alimentation';
import {
  formatLongDate,
  getComponentValue,
  getProductValue,
  getWeekDates,
  parseIsoDate,
} from '../utils/storage';

const BRAND_GREEN: [number, number, number] = [7, 91, 53]; // #075b35
const BRAND_LIGHT: [number, number, number] = [234, 246, 239]; // #eaf6ef
const BRAND_SOFT_ROW: [number, number, number] = [247, 252, 249]; // #f7fcf9
const BORDER_COLOR: [number, number, number] = [220, 232, 223]; // #dce8df
const TEXT_DARK: [number, number, number] = [20, 35, 27]; // #14231b
const TEXT_MUTED: [number, number, number] = [82, 101, 90]; // #52655a
const TEXT_SUBTLE: [number, number, number] = [100, 120, 108]; // #64786c

interface AutoTableDoc extends jsPDF {
  lastAutoTable?: {finalY: number};
}

/**
 * Standard Helvetica in jsPDF uses WinAnsiEncoding, which does not support
 * narrow non-breaking spaces (\u202f), curly quotes, em-dashes, or oe ligatures.
 */
function cleanPdfText(value: string): string {
  return value
    .replace(/[\u00a0\u202f\u2009]/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u0153/g, 'oe')
    .replace(/\u0152/g, 'OE')
    .replace(/\u00ab\s?/g, '"')
    .replace(/\s?\u00bb/g, '"');
}

function formatPdfNumber(amount: number): string {
  const rounded = Math.round(Number(amount) || 0);
  const sign = rounded < 0 ? '-' : '';
  const digits = Math.abs(rounded).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${sign}${grouped}`;
}

function formatPdfMoney(amount: number): string {
  return `${formatPdfNumber(amount)} FCFA`;
}

function capitalize(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function slugify(value: string): string {
  return (
    value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'boutique'
  );
}

function triggerPdfDownload(doc: jsPDF, filename: string): void {
  try {
    const blob = doc.output('blob');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 2500);
  } catch {
    doc.save(filename);
  }
}

let cachedLogoDataUrl: string | null | undefined;

async function loadLogoDataUrl(): Promise<string | null> {
  if (cachedLogoDataUrl !== undefined) {
    return cachedLogoDataUrl;
  }

  try {
    const res = await fetch('/pwa-192x192.png', {cache: 'force-cache'});
    if (!res.ok) {
      cachedLogoDataUrl = null;
      return null;
    }
    const blob = await res.blob();
    const dataUrl = await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
    cachedLogoDataUrl = dataUrl;
    return dataUrl;
  } catch {
    cachedLogoDataUrl = null;
    return null;
  }
}

function drawHeader(
  doc: jsPDF,
  title: string,
  subtitle: string,
  logoDataUrl: string | null
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  // Top emerald accent bar
  doc.setFillColor(...BRAND_GREEN);
  doc.rect(0, 0, pageWidth, 4, 'F');

  let textX = margin;
  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'PNG', margin, 11, 13, 13);
      textX = margin + 17;
    } catch {
      textX = margin;
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...BRAND_GREEN);
  doc.text(cleanPdfText(title), textX, 17);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(cleanPdfText(subtitle), textX, 22.8);

  // Subtle divider
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.4);
  doc.line(margin, 28.5, pageWidth - margin, 28.5);

  return 34;
}

function drawKpiRow(
  doc: jsPDF,
  startY: number,
  cards: Array<{label: string; value: string; accent?: boolean}>
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const gap = 4;
  const cardWidth = (pageWidth - margin * 2 - gap * (cards.length - 1)) / cards.length;
  const cardHeight = 19;

  cards.forEach((card, idx) => {
    const x = margin + idx * (cardWidth + gap);
    doc.setFillColor(248, 251, 249);
    doc.setDrawColor(...BORDER_COLOR);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, startY, cardWidth, cardHeight, 2.2, 2.2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(cleanPdfText(card.label), x + 4, startY + 6.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(...(card.accent ? BRAND_GREEN : TEXT_DARK));
    const maxTextWidth = cardWidth - 8;
    const fitted = doc.splitTextToSize(cleanPdfText(card.value), maxTextWidth)[0] ?? '';
    doc.text(fitted, x + 4, startY + 14);
  });

  return startY + cardHeight + 7;
}

function addFooters(doc: jsPDF, storeName: string): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...BORDER_COLOR);
    doc.setLineWidth(0.25);
    doc.line(margin, pageHeight - 12, pageWidth - margin, pageHeight - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...TEXT_SUBTLE);
    doc.text(cleanPdfText(`Alimentation - ${storeName}`), margin, pageHeight - 7);
    doc.text(`Page ${i} / ${totalPages}`, pageWidth - margin, pageHeight - 7, {align: 'right'});
  }
}

export function sanitizePdfFilename(rawName: string, fallbackBase: string): string {
  const withoutExt = rawName.trim().replace(/\.pdf$/i, '');
  const cleaned = withoutExt
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 100);
  return `${cleaned || fallbackBase}.pdf`;
}

export function getDefaultDailyPdfName(storeName: string, dateIso: string): string {
  return `rapport-jour-${slugify(storeName)}-${dateIso}`;
}

export function getDefaultWeeklyPdfName(
  storeName: string,
  anchorDateIso: string,
  settings: AppSettings,
  weekOffset: number
): string {
  const weekDates = getWeekDates(anchorDateIso, settings.weekStart, settings.weekEnd, weekOffset);
  const startIso = weekDates[0];
  const endIso = weekDates[weekDates.length - 1];
  return `rapport-semaine-${slugify(storeName)}-${startIso}_${endIso}`;
}

export async function exportDailyPdf(
  store: Store,
  dateIso: string,
  customFilename?: string
): Promise<string> {
  const logoDataUrl = await loadLogoDataUrl();
  const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'}) as AutoTableDoc;

  const longDate = capitalize(formatLongDate(dateIso));
  const yAfterHeader = drawHeader(
    doc,
    'Alimentation - Rapport journalier',
    `Boutique : ${store.name} · ${longDate}`,
    logoDataUrl
  );

  let grandTotal = 0;
  let filledCount = 0;
  for (const p of store.products) {
    const val = getProductValue(store, p, dateIso);
    grandTotal += val;
    if (val > 0) filledCount++;
  }

  const yAfterKpis = drawKpiRow(doc, yAfterHeader, [
    {label: 'Total du jour', value: formatPdfMoney(grandTotal), accent: true},
    {label: 'Articles renseignés', value: `${filledCount} / ${store.products.length}`},
    {label: 'Boutique active', value: store.name},
  ]);

  const bodyRows: Array<
    Array<string | {content: string; styles?: Record<string, unknown>}>
  > = [];

  for (const product of store.products) {
    const productTotal = getProductValue(store, product, dateIso);
    const isComposed = product.type === 'composed';
    const components = product.components ?? [];

    bodyRows.push([
      {
        content: cleanPdfText(product.name),
        styles: {
          fontStyle: 'bold',
          textColor: TEXT_DARK,
          fillColor: isComposed ? BRAND_SOFT_ROW : undefined,
        },
      },
      {
        content: isComposed ? 'Composé' : 'Simple',
        styles: {
          textColor: isComposed ? [161, 92, 0] : TEXT_SUBTLE,
          fontSize: 8.5,
          fillColor: isComposed ? BRAND_SOFT_ROW : undefined,
        },
      },
      {
        content: formatPdfMoney(productTotal),
        styles: {
          halign: 'right',
          fontStyle: 'bold',
          textColor: productTotal > 0 ? BRAND_GREEN : TEXT_SUBTLE,
          fillColor: isComposed ? BRAND_SOFT_ROW : undefined,
        },
      },
    ]);

    if (isComposed && components.length > 0) {
      for (const comp of components) {
        const compVal = getComponentValue(store, product.id, comp.id, dateIso);
        bodyRows.push([
          {
            content: cleanPdfText(`    - ${comp.name}`),
            styles: {
              textColor: TEXT_MUTED,
              fontSize: 8.5,
              cellPadding: {top: 1.8, right: 3, bottom: 1.8, left: 6},
            },
          },
          {
            content: 'Composant',
            styles: {
              textColor: TEXT_SUBTLE,
              fontSize: 7.5,
              cellPadding: {top: 1.8, right: 3, bottom: 1.8, left: 3},
            },
          },
          {
            content: formatPdfMoney(compVal),
            styles: {
              halign: 'right',
              textColor: compVal > 0 ? TEXT_DARK : TEXT_SUBTLE,
              fontSize: 8.5,
              cellPadding: {top: 1.8, right: 3, bottom: 1.8, left: 3},
            },
          },
        ]);
      }
    }
  }

  if (bodyRows.length === 0) {
    bodyRows.push([
      {
        content: 'Aucun article configuré dans cette boutique.',
        styles: {textColor: TEXT_MUTED},
      },
      '',
      formatPdfMoney(0),
    ]);
  }

  autoTable(doc, {
    startY: yAfterKpis,
    margin: {left: 14, right: 14, bottom: 18},
    head: [['Article', 'Type', 'Recettes (FCFA)']],
    body: bodyRows,
    foot: [['Total de la journée', '', formatPdfMoney(grandTotal)]],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9.5,
      lineColor: BORDER_COLOR,
      lineWidth: 0.25,
      cellPadding: 3,
      valign: 'middle',
    },
    headStyles: {
      fillColor: BRAND_GREEN,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 9,
      halign: 'left',
    },
    footStyles: {
      fillColor: BRAND_LIGHT,
      textColor: BRAND_GREEN,
      fontStyle: 'bold',
      fontSize: 10.5,
    },
    columnStyles: {
      0: {cellWidth: 'auto'},
      1: {cellWidth: 28, halign: 'left'},
      2: {cellWidth: 42, halign: 'right'},
    },
    didParseCell: (data) => {
      if ((data.section === 'head' || data.section === 'foot') && data.column.index === 2) {
        data.cell.styles.halign = 'right';
      }
    },
  });

  addFooters(doc, store.name);

  const fallbackBase = getDefaultDailyPdfName(store.name, dateIso);
  const filename = sanitizePdfFilename(customFilename ?? fallbackBase, fallbackBase);
  triggerPdfDownload(doc, filename);
  return filename;
}

export async function exportWeeklyPdf(
  store: Store,
  anchorDateIso: string,
  settings: AppSettings,
  weekOffset: number,
  customFilename?: string
): Promise<string> {
  const logoDataUrl = await loadLogoDataUrl();
  const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'}) as AutoTableDoc;

  const weekDates = getWeekDates(anchorDateIso, settings.weekStart, settings.weekEnd, weekOffset);
  const startIso = weekDates[0];
  const endIso = weekDates[weekDates.length - 1];

  const startLabel = parseIsoDate(startIso).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
  });
  const endLabel = parseIsoDate(endIso).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const yAfterHeader = drawHeader(
    doc,
    'Alimentation - Bilan hebdomadaire',
    `Boutique : ${store.name} · Période : ${startLabel} - ${endLabel} (${weekDates.length} ${
      weekDates.length > 1 ? 'jours' : 'jour'
    })`,
    logoDataUrl
  );

  const byProduct = store.products
    .map((p) => ({
      name: p.name,
      type: p.type,
      total: weekDates.reduce((sum, d) => sum + getProductValue(store, p, d), 0),
    }))
    .sort((a, b) => b.total - a.total);

  const byDay = weekDates.map((d) => ({
    dateIso: d,
    dayLabel: capitalize(
      parseIsoDate(d).toLocaleDateString('fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
      })
    ),
    shortLabel: capitalize(parseIsoDate(d).toLocaleDateString('fr-FR', {weekday: 'short'})),
    total: store.products.reduce((sum, p) => sum + getProductValue(store, p, d), 0),
  }));

  const weekTotal = byDay.reduce((sum, d) => sum + d.total, 0);
  const avgPerDay = weekDates.length > 0 ? weekTotal / weekDates.length : 0;
  const bestDay = [...byDay].sort((a, b) => b.total - a.total)[0];
  const bestDayLabel =
    bestDay && bestDay.total > 0
      ? capitalize(
          parseIsoDate(bestDay.dateIso).toLocaleDateString('fr-FR', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
          })
        )
      : '-';

  let cursorY = drawKpiRow(doc, yAfterHeader, [
    {label: 'Total semaine', value: formatPdfMoney(weekTotal), accent: true},
    {label: 'Moyenne par jour', value: formatPdfMoney(avgPerDay)},
    {label: 'Meilleur jour', value: bestDayLabel},
  ]);

  // Section 1: Daily bar chart (pure vector)
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const chartBoxW = pageWidth - margin * 2;
  const chartBoxH = 44;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...TEXT_DARK);
  doc.text('Évolution journalière des recettes', margin, cursorY + 2);
  cursorY += 5;

  doc.setFillColor(248, 251, 249);
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.3);
  doc.roundedRect(margin, cursorY, chartBoxW, chartBoxH, 2.2, 2.2, 'FD');

  const maxDayTotal = Math.max(1, ...byDay.map((d) => d.total));
  const innerPadX = 6;
  const barAreaTop = cursorY + 9;
  const barAreaHeight = 23;
  const slotWidth = (chartBoxW - innerPadX * 2) / Math.max(1, byDay.length);
  const barWidth = Math.min(18, Math.max(6, slotWidth * 0.55));

  byDay.forEach((day, idx) => {
    const centerX = margin + innerPadX + slotWidth * idx + slotWidth / 2;
    const x = centerX - barWidth / 2;

    // Background track
    doc.setFillColor(232, 240, 234);
    doc.roundedRect(x, barAreaTop, barWidth, barAreaHeight, 1, 1, 'F');

    // Value bar
    if (day.total > 0) {
      const h = Math.max(2, (day.total / maxDayTotal) * barAreaHeight);
      doc.setFillColor(...BRAND_GREEN);
      doc.roundedRect(x, barAreaTop + barAreaHeight - h, barWidth, h, 1, 1, 'F');
    }

    // Value label above bar
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(formatPdfNumber(day.total), centerX, barAreaTop - 2, {align: 'center'});

    // Day label below bar
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT_DARK);
    doc.text(cleanPdfText(day.shortLabel), centerX, barAreaTop + barAreaHeight + 5.5, {
      align: 'center',
    });
  });

  cursorY += chartBoxH + 8;

  // Section 2: Table by product
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...TEXT_DARK);
  doc.text('Classement des recettes par article', margin, cursorY);

  autoTable(doc, {
    startY: cursorY + 3,
    margin: {left: 14, right: 14, bottom: 18},
    head: [['#', 'Article', 'Type', 'Part', 'Recettes (FCFA)']],
    body:
      byProduct.length > 0
        ? byProduct.map((row, idx) => {
            const share = weekTotal > 0 ? ((row.total / weekTotal) * 100).toFixed(1) : '0.0';
            return [
              String(idx + 1),
              cleanPdfText(row.name),
              row.type === 'composed' ? 'Composé' : 'Simple',
              `${share} %`,
              formatPdfMoney(row.total),
            ];
          })
        : [['-', 'Aucun article configuré.', '', '0.0 %', formatPdfMoney(0)]],
    foot: [['', 'Total semaine', '', '100.0 %', formatPdfMoney(weekTotal)]],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      lineColor: BORDER_COLOR,
      lineWidth: 0.25,
      cellPadding: 2.8,
      valign: 'middle',
      textColor: TEXT_DARK,
    },
    headStyles: {
      fillColor: BRAND_GREEN,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    footStyles: {
      fillColor: BRAND_LIGHT,
      textColor: BRAND_GREEN,
      fontStyle: 'bold',
      fontSize: 9.5,
    },
    columnStyles: {
      0: {cellWidth: 10, halign: 'center'},
      1: {cellWidth: 'auto'},
      2: {cellWidth: 24},
      3: {cellWidth: 20, halign: 'right'},
      4: {cellWidth: 38, halign: 'right'},
    },
    didParseCell: (data) => {
      if (data.column.index === 0 && data.section !== 'body') {
        data.cell.styles.halign = 'center';
      }
      if ((data.column.index === 3 || data.column.index === 4) && data.section !== 'body') {
        data.cell.styles.halign = 'right';
      }
      if (data.section === 'body' && data.column.index === 4) {
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  // Section 3: Table by day
  let dayTableTitleY = (doc.lastAutoTable?.finalY ?? cursorY + 30) + 9;
  if (dayTableTitleY > doc.internal.pageSize.getHeight() - 55) {
    doc.addPage();
    dayTableTitleY = 18;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...TEXT_DARK);
  doc.text('Détail par jour', margin, dayTableTitleY);

  autoTable(doc, {
    startY: dayTableTitleY + 3,
    margin: {left: 14, right: 14, bottom: 18},
    head: [['Jour', 'Date', 'Recettes (FCFA)']],
    body: byDay.map((d) => [cleanPdfText(d.dayLabel), d.dateIso, formatPdfMoney(d.total)]),
    foot: [['Total semaine', `${weekDates.length} j`, formatPdfMoney(weekTotal)]],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      lineColor: BORDER_COLOR,
      lineWidth: 0.25,
      cellPadding: 2.8,
      textColor: TEXT_DARK,
    },
    headStyles: {
      fillColor: BRAND_GREEN,
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.5,
    },
    footStyles: {
      fillColor: BRAND_LIGHT,
      textColor: BRAND_GREEN,
      fontStyle: 'bold',
      fontSize: 9.5,
    },
    columnStyles: {
      0: {cellWidth: 'auto'},
      1: {cellWidth: 32, halign: 'center'},
      2: {cellWidth: 42, halign: 'right'},
    },
    didParseCell: (data) => {
      if (data.column.index === 1 && data.section !== 'body') {
        data.cell.styles.halign = 'center';
      }
      if (data.column.index === 2 && data.section !== 'body') {
        data.cell.styles.halign = 'right';
      }
      if (data.section === 'body' && data.column.index === 2) {
        data.cell.styles.fontStyle = 'bold';
      }
    },
  });

  addFooters(doc, store.name);

  const fallbackBase = `rapport-semaine-${slugify(store.name)}-${startIso}_${endIso}`;
  const filename = sanitizePdfFilename(customFilename ?? fallbackBase, fallbackBase);
  triggerPdfDownload(doc, filename);
  return filename;
}
