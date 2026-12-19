import {FileDown} from 'lucide-react';
import {useMemo, useState} from 'react';
import {exportWeeklyPdf, getDefaultWeeklyPdfName} from '../services/pdfService';
import type {AppSettings, Store} from '../types/alimentation';
import {formatMoney, getProductValue, getWeekDates, parseIsoDate} from '../utils/storage';
import {PdfExportModal} from './PdfExportModal';

interface StatsViewProps {
  store: Store;
  anchorDateIso: string;
  settings: AppSettings;
  weekOffset: number;
  onNotify?: (message: string) => void;
}

export function StatsView({
  store,
  anchorDateIso,
  settings,
  weekOffset,
  onNotify,
}: StatsViewProps) {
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
      onNotify?.('PDF des statistiques téléchargé');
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

  const stats = useMemo(() => {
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
      label: parseIsoDate(dateIso).toLocaleDateString('fr-FR', {weekday: 'short'}),
      total: store.products.reduce((sum, p) => sum + getProductValue(store, p, dateIso), 0),
    }));

    const weekTotal = byDay.reduce((sum, d) => sum + d.total, 0);
    const average = weekDates.length > 0 ? weekTotal / weekDates.length : 0;
    const maxDayTotal = Math.max(1, ...byDay.map((d) => d.total));
    const topProduct = byProduct[0]?.total > 0 ? byProduct[0] : null;

    return {byProduct, byDay, weekTotal, average, maxDayTotal, topProduct};
  }, [store, weekDates]);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#dce8df] bg-white p-4">
          <p className="text-xs font-medium text-[#52655a]">Article avec le plus de recettes</p>
          <p className="mt-1 truncate font-display text-2xl font-bold text-[#14231b]">
            {stats.topProduct ? stats.topProduct.name : '—'}
          </p>
          {stats.topProduct && (
            <p className="mt-0.5 font-mono text-xs text-[#075b35] tabular-nums">
              {formatMoney(stats.topProduct.total)}
            </p>
          )}
        </div>

        <div className="rounded-xl border border-[#dce8df] bg-white p-4">
          <p className="text-xs font-medium text-[#52655a]">Recettes semaine</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#075b35] tabular-nums">
            {formatMoney(stats.weekTotal)}
          </p>
        </div>

        <div className="rounded-xl border border-[#dce8df] bg-white p-4">
          <p className="text-xs font-medium text-[#52655a]">Moyenne par jour</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#14231b] tabular-nums">
            {formatMoney(stats.average)}
          </p>
        </div>
      </div>

      {/* Inline SVG bar chart for daily revenue */}
      <section className="rounded-2xl border border-[#dce8df] bg-white p-4 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-[#14231b]">
            Évolution journalière des recettes
          </h2>
          <span className="text-xs text-[#52655a]">{store.name}</span>
        </div>

        <div
          className="mt-6 grid items-end gap-2 sm:gap-4"
          style={{
            height: 180,
            gridTemplateColumns: `repeat(${Math.max(1, stats.byDay.length)}, minmax(0, 1fr))`,
          }}
        >
          {stats.byDay.map((day) => {
            const heightPct = stats.weekTotal > 0 ? Math.max(4, (day.total / stats.maxDayTotal) * 100) : 0;
            return (
              <div key={day.dateIso} className="flex h-full flex-col items-center justify-end gap-1.5">
                <span className="hidden font-mono text-[10px] text-[#52655a] tabular-nums sm:inline">
                  {day.total > 0 ? new Intl.NumberFormat('fr-FR', {maximumFractionDigits: 0}).format(day.total) : '0'}
                </span>
                <div className="flex h-[120px] w-full max-w-[44px] items-end justify-center rounded-md bg-[#f1f6f2] p-0.5">
                  <div
                    className={`w-full rounded-sm transition-all ${
                      day.total > 0 ? 'bg-[#075b35]' : 'bg-transparent'
                    }`}
                    style={{height: `${heightPct}%`}}
                    title={`${day.label} : ${formatMoney(day.total)}`}
                  />
                </div>
                <span className="text-xs font-medium capitalize text-[#4e6156]">{day.label}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Ranked table */}
      <section className="rounded-2xl border border-[#dce8df] bg-white p-4 sm:p-6">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-[#14231b]">
              Classement hebdomadaire par recettes
            </h2>
            <p className="mt-0.5 text-xs text-[#52655a]">
              Le classement est basé sur les recettes en FCFA, pas sur les quantités vendues.
            </p>
          </div>
          <button
            type="button"
            disabled={exportingPdf}
            onClick={() => setPdfModalOpen(true)}
            className="inline-flex min-h-[40px] self-start items-center gap-1.5 rounded-lg bg-[#eaf6ef] px-3.5 text-xs font-medium text-[#075b35] transition-colors hover:bg-[#d8efe2] disabled:opacity-60 cursor-pointer whitespace-nowrap sm:self-auto"
          >
            <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
            {exportingPdf ? 'Génération…' : 'Exporter en PDF'}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-[#dce8df] text-left text-xs text-[#52655a]">
                <th className="w-10 pb-2.5 font-semibold">#</th>
                <th className="pb-2.5 pr-4 font-semibold">Article</th>
                <th className="pb-2.5 pr-4 text-right font-semibold">Part</th>
                <th className="pb-2.5 text-right font-semibold">Recettes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf3ee]">
              {stats.byProduct.map((row, idx) => {
                const share =
                  stats.weekTotal > 0 ? ((row.total / stats.weekTotal) * 100).toFixed(1) : '0.0';
                return (
                  <tr key={row.id}>
                    <td className="py-3 font-mono text-xs text-[#64786c] tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-3 pr-4 font-medium text-[#14231b]">{row.name}</td>
                    <td className="py-3 pr-4 text-right font-mono text-xs text-[#52655a] tabular-nums">
                      {share} %
                    </td>
                    <td className="py-3 text-right font-mono font-semibold text-[#14231b] tabular-nums whitespace-nowrap">
                      {formatMoney(row.total)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <PdfExportModal
        open={pdfModalOpen}
        title="Exporter les statistiques"
        defaultName={defaultPdfName}
        exporting={exportingPdf}
        onConfirm={(filename) => void handleConfirmExportPdf(filename)}
        onClose={() => setPdfModalOpen(false)}
      />
    </div>
  );
}
