import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileDown,
  Search,
  Trash2,
} from 'lucide-react';
import {useMemo, useState} from 'react';
import {exportDailyPdf, getDefaultDailyPdfName} from '../services/pdfService';
import type {Store} from '../types/alimentation';
import {
  formatLongDate,
  formatMoney,
  getComponentValue,
  getProductValue,
  shiftIsoDate,
  todayIso,
} from '../utils/storage';
import {ConfirmModal} from './ConfirmModal';
import {PdfExportModal} from './PdfExportModal';

interface DailyViewProps {
  store: Store;
  dateIso: string;
  savedLabel: string;
  onDateChange: (nextIso: string) => void;
  onSimpleChange: (productId: string, amount: number) => void;
  onComponentChange: (productId: string, componentId: string, amount: number) => void;
  onSaveNotice: () => void;
  onClearDay: () => void;
  onNotify?: (message: string) => void;
}

export function DailyView({
  store,
  dateIso,
  savedLabel,
  onDateChange,
  onSimpleChange,
  onComponentChange,
  onSaveNotice,
  onClearDay,
  onNotify,
}: DailyViewProps) {
  const [openComposedIds, setOpenComposedIds] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState('');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const defaultPdfName = useMemo(
    () => getDefaultDailyPdfName(store.name, dateIso),
    [store.name, dateIso]
  );

  const handleConfirmExportPdf = async (filename: string) => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      await exportDailyPdf(store, dateIso, filename);
      setPdfModalOpen(false);
      onNotify?.('PDF journalier téléchargé');
    } catch {
      onNotify?.('Impossible de générer le PDF pour le moment');
    } finally {
      setExportingPdf(false);
    }
  };

  const daySummary = useMemo(() => {
    let total = 0;
    let filled = 0;
    for (const p of store.products) {
      const v = getProductValue(store, p, dateIso);
      total += v;
      if (v > 0) filled++;
    }
    return {total, filled};
  }, [store, dateIso]);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return store.products;
    return store.products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.components ?? []).some((c) => c.name.toLowerCase().includes(q))
    );
  }, [store.products, query]);

  const toggleComposed = (productId: string) => {
    setOpenComposedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  const isToday = dateIso === todayIso();

  return (
    <div className="space-y-5">
      {/* Summary KPI Row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#dce8df] bg-white p-4">
          <p className="text-xs font-medium text-[#52655a]">Total du jour</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#075b35] tabular-nums">
            {formatMoney(daySummary.total)}
          </p>
        </div>

        <div className="rounded-xl border border-[#dce8df] bg-white p-4">
          <p className="text-xs font-medium text-[#52655a]">Articles renseignés</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#14231b] tabular-nums">
            {daySummary.filled}
            <span className="ml-1.5 text-sm font-normal text-[#5f7267]">
              / {store.products.length}
            </span>
          </p>
        </div>

        <div className="rounded-xl border border-[#dce8df] bg-white p-4">
          <p className="text-xs font-medium text-[#52655a]">Boutique active</p>
          <p className="mt-1 truncate font-display text-2xl font-bold text-[#14231b]">
            {store.name}
          </p>
        </div>
      </div>

      {/* Main Entry Card */}
      <section className="rounded-2xl border border-[#dce8df] bg-white p-4 sm:p-6">
        <div className="flex flex-col gap-3 border-b border-[#e8f0ea] pb-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="font-display text-xl font-bold text-[#14231b]">Saisie du jour</h2>
            <p className="mt-0.5 text-sm capitalize text-[#52655a]">{formatLongDate(dateIso)}</p>
          </div>

          {/* Date stepper */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-[#cbd9ce] bg-[#f4f7f4] p-0.5">
              <button
                type="button"
                onClick={() => onDateChange(shiftIsoDate(dateIso, -1))}
                aria-label="Jour précédent"
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-[#1f3328] transition-colors hover:bg-white cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <input
                type="date"
                value={dateIso}
                onChange={(e) => e.target.value && onDateChange(e.target.value)}
                aria-label="Choisir la date"
                className="min-h-[38px] border-0 bg-transparent px-2 text-sm font-medium text-[#14231b] focus:outline-none tabular-nums"
              />
              <button
                type="button"
                onClick={() => onDateChange(shiftIsoDate(dateIso, 1))}
                aria-label="Jour suivant"
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-[#1f3328] transition-colors hover:bg-white cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {!isToday && (
              <button
                type="button"
                onClick={() => onDateChange(todayIso())}
                className="min-h-[40px] rounded-lg border border-[#dce8df] bg-[#eaf6ef] px-3 text-xs font-medium text-[#075b35] transition-colors hover:bg-[#d8efe2] cursor-pointer whitespace-nowrap"
              >
                Aujourd’hui
              </button>
            )}
          </div>
        </div>

        {/* Search filter when many products */}
        {store.products.length > 6 && (
          <div className="relative mt-4">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667a6e]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un article ou un composant…"
              className="min-h-[42px] w-full rounded-lg border border-[#dce8df] bg-[#f8fbf9] pl-9 pr-3 text-sm text-[#14231b] placeholder:text-[#6e8276] focus:border-[#075b35] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#075b35]/15"
            />
          </div>
        )}

        {/* Entry items grid */}
        {filteredProducts.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#52655a]">
            {store.products.length === 0
              ? 'Aucun article dans cette boutique. Ajoutez-en depuis l’onglet Boutiques.'
              : 'Aucun article ne correspond à votre recherche.'}
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {filteredProducts.map((product) => {
              const value = getProductValue(store, product, dateIso);
              const isComposed = product.type === 'composed';
              const isOpen = openComposedIds.has(product.id);

              if (isComposed) {
                const components = product.components ?? [];
                return (
                  <div
                    key={product.id}
                    className={`rounded-xl border transition-colors ${
                      value > 0
                        ? 'border-[#b9dec8] bg-[#f7fcf9]'
                        : 'border-[#dce8df] bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 p-3.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-[#14231b]">{product.name}</p>
                        <p className="mt-0.5 text-xs text-[#64786c]">
                          Article composé · {components.length}{' '}
                          {components.length > 1 ? 'composants' : 'composant'}
                        </p>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="font-mono text-sm font-semibold text-[#075b35] tabular-nums">
                          {formatMoney(value)}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleComposed(product.id)}
                          aria-expanded={isOpen}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[#eaf6ef] px-2.5 text-xs font-medium text-[#075b35] transition-colors hover:bg-[#d7eee1] cursor-pointer whitespace-nowrap"
                        >
                          <span>{isOpen ? 'Masquer' : 'Saisir'}</span>
                          {isOpen ? (
                            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="border-t border-[#e2efe6] px-3.5 py-3 space-y-2.5">
                        {components.length === 0 ? (
                          <p className="text-xs text-[#5f7267]">
                            Aucun composant configuré. Ajoutez-en dans l’onglet Boutiques.
                          </p>
                        ) : (
                          components.map((comp) => {
                            const cv = getComponentValue(store, product.id, comp.id, dateIso);
                            return (
                              <div
                                key={comp.id}
                                className="flex items-center justify-between gap-3"
                              >
                                <label
                                  htmlFor={`comp-${comp.id}`}
                                  className="min-w-0 flex-1 truncate text-sm text-[#2d4135]"
                                >
                                  {comp.name}
                                </label>
                                <div className="relative w-36 shrink-0">
                                  <input
                                    id={`comp-${comp.id}`}
                                    type="number"
                                    min="0"
                                    step="1"
                                    inputMode="numeric"
                                    placeholder="0"
                                    value={cv || ''}
                                    onChange={(e) => {
                                      const n = Math.max(0, Number(e.target.value) || 0);
                                      onComponentChange(product.id, comp.id, n);
                                    }}
                                    className="min-h-[40px] w-full rounded-lg border border-[#cbd9ce] bg-white pl-3 pr-12 text-right font-mono text-sm text-[#14231b] tabular-nums focus:border-[#075b35] focus:outline-none focus:ring-2 focus:ring-[#075b35]/15"
                                  />
                                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-medium text-[#64786c]">
                                    FCFA
                                  </span>
                                </div>
                              </div>
                            );
                          })
                        )}

                        <div className="flex items-center justify-between border-t border-[#e2efe6] pt-2 text-xs font-semibold text-[#14231b]">
                          <span>Sous-total composé</span>
                          <span className="font-mono text-[#075b35] tabular-nums">
                            {formatMoney(value)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={product.id}
                  className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                    value > 0
                      ? 'border-[#b9dec8] bg-[#f7fcf9]'
                      : 'border-[#dce8df] bg-white'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <label
                      htmlFor={`prod-${product.id}`}
                      className="block truncate font-medium text-[#14231b]"
                    >
                      {product.name}
                    </label>
                    <p className="mt-0.5 text-xs text-[#64786c]">Article simple</p>
                  </div>

                  <div className="relative w-36 shrink-0">
                    <input
                      id={`prod-${product.id}`}
                      type="number"
                      min="0"
                      step="1"
                      inputMode="numeric"
                      placeholder="0"
                      value={value || ''}
                      onChange={(e) => {
                        const n = Math.max(0, Number(e.target.value) || 0);
                        onSimpleChange(product.id, n);
                      }}
                      className="min-h-[42px] w-full rounded-lg border border-[#cbd9ce] bg-white pl-3 pr-12 text-right font-mono text-sm font-medium text-[#14231b] tabular-nums focus:border-[#075b35] focus:outline-none focus:ring-2 focus:ring-[#075b35]/15"
                    />
                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-medium text-[#64786c]">
                      FCFA
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Bottom action bar */}
        <div className="mt-6 flex flex-col gap-3 border-t border-[#e8f0ea] pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onSaveNotice}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#075b35] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#064b2d] cursor-pointer whitespace-nowrap"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              Enregistrer
            </button>
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => setPdfModalOpen(true)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#eaf6ef] px-4 py-2 text-sm font-medium text-[#075b35] transition-colors hover:bg-[#d8efe2] disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <FileDown className="h-4 w-4" aria-hidden="true" />
              {exportingPdf ? 'Génération…' : 'Exporter en PDF'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmClearOpen(true)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#fff0ee] px-4 py-2 text-sm font-medium text-[#b42318] transition-colors hover:bg-[#fee2de] cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Vider le jour
            </button>
          </div>

          <p className="text-xs font-medium text-[#075b35]">{savedLabel}</p>
        </div>
      </section>

      <PdfExportModal
        open={pdfModalOpen}
        title="Exporter le rapport journalier"
        defaultName={defaultPdfName}
        exporting={exportingPdf}
        onConfirm={(filename) => void handleConfirmExportPdf(filename)}
        onClose={() => setPdfModalOpen(false)}
      />

      <ConfirmModal
        open={confirmClearOpen}
        title="Effacer les recettes de cette journée ?"
        description={`Toutes les valeurs saisies le ${formatLongDate(
          dateIso
        )} pour « ${store.name} » seront supprimées. Les autres jours et boutiques ne sont pas affectés.`}
        confirmLabel="Effacer la journée"
        destructive
        onConfirm={onClearDay}
        onClose={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}
