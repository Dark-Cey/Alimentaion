import {ChevronLeft, ChevronRight, FileDown} from 'lucide-react';
import {useMemo, useState} from 'react';
import {exportWeeklyPdf, getDefaultWeeklyPdfName} from '../services/pdfService';
import type {AppSettings, Store} from '../types/alimentation';
import {
  DAY_NAMES,
  formatMoney,
  getProductValue,
  getWeekDates,
  parseIsoDate,
} from '../utils/storage';
import {PdfExportModal} from './PdfExportModal';

interface WeeklyViewProps {
  store: Store;
  anchorDateIso: string;
  settings: AppSettings;
  weekOffset: number;
  onShiftWeek: (delta: number) => void;
  onResetWeek: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onJumpToDate: (dateIso: string) => void;
  onNotify?: (message: string) => void;
}

export function WeeklyView({
  store,
  anchorDateIso,
  settings,
  weekOffset,
  onShiftWeek,
  onResetWeek,
  onUpdateSettings,
  onJumpToDate,
  onNotify,
}: WeeklyViewProps) {
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const defaultPdfName = useMemo(
    () => getDefaultWeeklyPdfName(store.name, anchorDateIso, settings, weekOffset),
    [store.name, anchorDateIso, settings, weekOffset]
  );

  const handleConfirmExportPdf = async (filename: string) => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportWeeklyPdf(store, anchorDateIso, settings, weekOffset, filename);
      setPdfModalOpen(false);
      onNotify?.('PDF hebdomadaire téléchargé');
    } catch {
      onNotify?.('Impossible de générer le PDF pour le moment');
    } finally {
      setExportingPdf(false);
    }
  };

  const weekDates = useMemo(
    () => getWeekDates(anchorDateIso, settings.weekStart, settings.weekEnd, weekOffset),
    [anchorDateIso, settings.weekStart, settings.weekEnd, weekOffset]
  );

  const summary = useMemo(() => {
    const byProduct = store.products
      .map((p) => ({
        id: p.id,
        name: p.name,
        type: p.type,
        total: weekDates.reduce((sum, dateIso) => sum + getProductValue(store, p, dateIso), 0),
      }))
      .sort((a, b) => b.total - a.total);

    const byDay = weekDates.map((dateIso) => ({
      dateIso,
      total: store.products.reduce((sum, p) => sum + getProductValue(store, p, dateIso), 0),
    }));

    const weekTotal = byDay.reduce((sum, d) => sum + d.total, 0);
    const maxProductTotal = Math.max(1, byProduct[0]?.total || 0);
    const bestDay = [...byDay].sort((a, b) => b.total - a.total)[0];

    return {byProduct, byDay, weekTotal, maxProductTotal, bestDay};
  }, [store, weekDates]);

  const weekRangeLabel = useMemo(() => {
    const start = parseIsoDate(weekDates[0]);
    const end = parseIsoDate(weekDates[weekDates.length - 1]);
    return `${start.toLocaleDateString('fr-FR', {
      day: 'numeric',
      month: 'short',
    })} – ${end.toLocaleDateString('fr-FR', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })}`;
  }, [weekDates]);

  return (
    <div className="space-y-5">
      {/* Header & week selector */}
      <section className="rounded-2xl border border-[#dce8df] bg-white p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-xl font-bold text-[#14231b]">
              Observation globale — semaine
            </h2>
            <p className="mt-0.5 text-sm text-[#52655a]">
              {store.name} · {weekDates.length}{' '}
              {weekDates.length > 1 ? 'jours inclus' : 'jour inclus'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-[#cbd9ce] bg-[#f4f7f4] p-0.5">
              <button
                type="button"
                onClick={() => onShiftWeek(-1)}
                aria-label="Semaine précédente"
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-[#1f3328] hover:bg-white cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-2.5 text-sm font-semibold text-[#14231b] whitespace-nowrap">
                {weekRangeLabel}
              </span>
              <button
                type="button"
                onClick={() => onShiftWeek(1)}
                aria-label="Semaine suivante"
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-[#1f3328] hover:bg-white cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            {weekOffset !== 0 && (
              <button
                type="button"
                onClick={onResetWeek}
                className="min-h-[40px] rounded-lg bg-[#eaf6ef] px-3 text-xs font-medium text-[#075b35] hover:bg-[#d8efe2] cursor-pointer whitespace-nowrap"
              >
                Cette semaine
              </button>
            )}
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => setPdfModalOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#075b35] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#064b2d] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
              {exportingPdf ? 'Génération…' : 'Exporter PDF'}
            </button>
          </div>
        </div>

        {/* Configurable first & last day of week */}
        <div className="mt-4 grid gap-3 rounded-xl border border-[#e3eee6] bg-[#f6faf7] p-4 sm:grid-cols-2 lg:grid-cols-3 lg:items-end">
          <div>
            <label
              htmlFor="week-start"
              className="mb-1.5 block text-xs font-semibold text-[#475b4f]"
            >
              Premier jour de la semaine
            </label>
            <select
              id="week-start"
              value={settings.weekStart}
              onChange={(e) => onUpdateSettings({weekStart: Number(e.target.value)})}
              className="min-h-[42px] w-full rounded-lg border border-[#cbd9ce] bg-white px-3 text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none"
            >
              {DAY_NAMES.map((name, i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="week-end"
              className="mb-1.5 block text-xs font-semibold text-[#475b4f]"
            >
              Dernier jour de la semaine
            </label>
            <select
              id="week-end"
              value={settings.weekEnd}
              onChange={(e) => onUpdateSettings({weekEnd: Number(e.target.value)})}
              className="min-h-[42px] w-full rounded-lg border border-[#cbd9ce] bg-white px-3 text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none"
            >
              {DAY_NAMES.map((name, i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <p className="text-xs text-[#52655a] sm:col-span-2 lg:col-span-1">
            La période affichée et les moyennes sont recalculées selon ces deux choix.
          </p>
        </div>

        {/* Metrics strip */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-[#dce8df] bg-[#f8fbf9] p-4">
            <p className="text-xs font-medium text-[#52655a]">Total semaine</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#075b35] tabular-nums">
              {formatMoney(summary.weekTotal)}
            </p>
          </div>

          <div className="rounded-xl border border-[#dce8df] bg-[#f8fbf9] p-4">
            <p className="text-xs font-medium text-[#52655a]">Meilleur jour</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#14231b] capitalize">
              {summary.bestDay && summary.bestDay.total > 0
                ? parseIsoDate(summary.bestDay.dateIso).toLocaleDateString('fr-FR', {
                    weekday: 'short',
                    day: 'numeric',
                  })
                : '—'}
            </p>
          </div>

          <div className="rounded-xl border border-[#dce8df] bg-[#f8fbf9] p-4">
            <p className="text-xs font-medium text-[#52655a]">Articles suivis</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#14231b] tabular-nums">
              {store.products.length}
            </p>
          </div>
        </div>
      </section>

      {/* Two tables side-by-side on desktop */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="rounded-2xl border border-[#dce8df] bg-white p-4 sm:p-6 lg:col-span-7">
          <h3 className="font-display text-lg font-bold text-[#14231b]">
            Somme des recettes par article
          </h3>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#dce8df] text-left text-xs text-[#52655a]">
                  <th className="pb-2.5 pr-3 font-semibold">Article</th>
                  <th className="pb-2.5 text-right font-semibold">Recettes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf3ee]">
                {summary.byProduct.map((row) => {
                  const pct =
                    summary.weekTotal > 0 ? Math.round((row.total / summary.maxProductTotal) * 100) : 0;
                  return (
                    <tr key={row.id}>
                      <td className="py-3 pr-4">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-medium text-[#14231b]">{row.name}</span>
                          {row.type === 'composed' && (
                            <span className="text-[11px] text-[#a15c00]">Composé</span>
                          )}
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#eef4ef]">
                          <div
                            className="h-full rounded-full bg-[#075b35] transition-all"
                            style={{width: `${pct}%`}}
                          />
                        </div>
                      </td>
                      <td className="py-3 text-right font-mono font-semibold text-[#14231b] tabular-nums whitespace-nowrap align-top">
                        {formatMoney(row.total)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-2xl border border-[#dce8df] bg-white p-4 sm:p-6 lg:col-span-5">
          <h3 className="font-display text-lg font-bold text-[#14231b]">Total par jour</h3>
          <p className="mt-0.5 text-xs text-[#52655a]">
            Touchez une ligne pour ouvrir la saisie de ce jour.
          </p>
          <div className="mt-4 divide-y divide-[#edf3ee]">
            {summary.byDay.map((day) => {
              const label = parseIsoDate(day.dateIso).toLocaleDateString('fr-FR', {
                weekday: 'long',
                day: 'numeric',
                month: 'short',
              });
              return (
                <button
                  key={day.dateIso}
                  type="button"
                  onClick={() => onJumpToDate(day.dateIso)}
                  className="flex min-h-[48px] w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:bg-[#f6faf7] rounded-lg px-2 -mx-2 cursor-pointer"
                >
                  <span className="text-sm font-medium capitalize text-[#14231b]">{label}</span>
                  <span className="font-mono text-sm font-semibold text-[#075b35] tabular-nums whitespace-nowrap">
                    {formatMoney(day.total)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      <PdfExportModal
        open={pdfModalOpen}
        title="Exporter le bilan hebdomadaire"
        defaultName={defaultPdfName}
        exporting={exportingPdf}
        onConfirm={(filename) => void handleConfirmExportPdf(filename)}
        onClose={() => setPdfModalOpen(false)}
      />
    </div>
  );
}
