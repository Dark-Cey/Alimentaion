import {ChevronLeft, ChevronRight, Percent} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';
import type {AppSettings, Store} from '../types/alimentation';
import {formatMoney, getProductValue, getWeekDates, parseIsoDate} from '../utils/storage';

interface ProfitsViewProps {
  store: Store;
  anchorDateIso: string;
  settings: AppSettings;
  weekOffset: number;
  onShiftWeek: (delta: number) => void;
  onResetWeek: () => void;
  onUpdateProfitSettings?: (patch: {profitProductId?: string; profitPercent?: number}) => void;
}

const PCT_STORAGE_PREFIX = 'alimentation_profit_pct_v1_';
const PRODUCT_STORAGE_PREFIX = 'alimentation_profit_product_v1_';
const PRESET_PERCENTAGES = [5, 10, 15, 20, 25, 30];

function parsePercentInput(raw: string): number {
  const normalized = raw.replace(',', '.').replace(/[^0-9.]/g, '');
  if (!normalized) return 0;
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(100, num);
}

function loadSavedPercent(storeId: string): string {
  try {
    const val = window.localStorage.getItem(`${PCT_STORAGE_PREFIX}${storeId}`);
    if (val !== null && val.trim() !== '') {
      return String(parsePercentInput(val));
    }
  } catch {
    // Ignore storage access errors
  }
  return '10';
}

function savePercent(storeId: string, value: string): void {
  try {
    window.localStorage.setItem(`${PCT_STORAGE_PREFIX}${storeId}`, value);
  } catch {
    // Ignore storage access errors
  }
}

function loadSavedProductId(storeId: string): string {
  try {
    return window.localStorage.getItem(`${PRODUCT_STORAGE_PREFIX}${storeId}`) ?? '';
  } catch {
    return '';
  }
}

function saveProductId(storeId: string, productId: string): void {
  try {
    window.localStorage.setItem(`${PRODUCT_STORAGE_PREFIX}${storeId}`, productId);
  } catch {
    // Ignore storage access errors
  }
}

function resolveInitialPercent(store: Store): string {
  if (typeof store.profitPercent === 'number' && Number.isFinite(store.profitPercent)) {
    return String(Math.min(100, Math.max(0, store.profitPercent)));
  }
  return loadSavedPercent(store.id);
}

function resolveInitialProductId(store: Store): string {
  if (typeof store.profitProductId === 'string' && store.profitProductId.length > 0) {
    return store.profitProductId;
  }
  return loadSavedProductId(store.id);
}

export function ProfitsView({
  store,
  anchorDateIso,
  settings,
  weekOffset,
  onShiftWeek,
  onResetWeek,
  onUpdateProfitSettings,
}: ProfitsViewProps) {
  const [percentInput, setPercentInput] = useState<string>(() => resolveInitialPercent(store));
  const [selectedProductId, setSelectedProductId] = useState<string>(() =>
    resolveInitialProductId(store)
  );
  const isEditingPercentRef = useRef(false);

  // Reset local state when switching stores
  useEffect(() => {
    isEditingPercentRef.current = false;
    setPercentInput(resolveInitialPercent(store));
    setSelectedProductId(resolveInitialProductId(store));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.id]);

  // Keep synced with remote percentage updates when user is not actively typing
  useEffect(() => {
    if (typeof store.profitPercent !== 'number' || !Number.isFinite(store.profitPercent)) return;
    const clamped = Math.min(100, Math.max(0, store.profitPercent));
    const remoteStr = String(clamped);
    savePercent(store.id, remoteStr);
    if (!isEditingPercentRef.current) {
      setPercentInput(remoteStr);
    }
  }, [store.id, store.profitPercent]);

  // Keep synced with remote selected article updates
  useEffect(() => {
    if (typeof store.profitProductId !== 'string' || store.profitProductId.length === 0) return;
    saveProductId(store.id, store.profitProductId);
    setSelectedProductId(store.profitProductId);
  }, [store.id, store.profitProductId]);

  // Keep selectedProductId valid if products change or store has a fresh list
  const resolvedSelectedProduct = useMemo(() => {
    if (store.products.length === 0) return null;
    return store.products.find((p) => p.id === selectedProductId) ?? store.products[0];
  }, [store.products, selectedProductId]);

  const percent = useMemo(() => parsePercentInput(percentInput), [percentInput]);

  const handlePercentChange = (raw: string) => {
    const cleaned = raw.replace(/[^0-9.,]/g, '');
    const parts = cleaned.replace(',', '.').split('.');
    let next = cleaned;
    if (parts.length > 2) {
      next = `${parts[0]}.${parts.slice(1).join('')}`;
    }
    const numeric = parsePercentInput(next);
    if (numeric > 100) {
      next = '100';
    }
    setPercentInput(next);
    savePercent(store.id, next);

    const isComplete = next !== '' && !next.endsWith('.') && !next.endsWith(',');
    if (isComplete) {
      onUpdateProfitSettings?.({profitPercent: parsePercentInput(next)});
    }
  };

  const handlePercentBlur = () => {
    isEditingPercentRef.current = false;
    const numeric = parsePercentInput(percentInput);
    const normalized = String(numeric);
    setPercentInput(normalized);
    savePercent(store.id, normalized);
    onUpdateProfitSettings?.({profitPercent: numeric});
  };

  const handlePresetClick = (value: number) => {
    isEditingPercentRef.current = false;
    const str = String(value);
    setPercentInput(str);
    savePercent(store.id, str);
    onUpdateProfitSettings?.({profitPercent: value});
  };

  const handleSelectProduct = (productId: string) => {
    setSelectedProductId(productId);
    saveProductId(store.id, productId);
    onUpdateProfitSettings?.({profitProductId: productId});
  };

  const weekDates = useMemo(
    () => getWeekDates(anchorDateIso, settings.weekStart, settings.weekEnd, weekOffset),
    [anchorDateIso, settings.weekStart, settings.weekEnd, weekOffset]
  );

  const summary = useMemo(() => {
    const productTotals = store.products.map((p) => ({
      id: p.id,
      name: p.name,
      type: p.type,
      total: weekDates.reduce((sum, dateIso) => sum + getProductValue(store, p, dateIso), 0),
    }));

    const selectedEntry = resolvedSelectedProduct
      ? productTotals.find((row) => row.id === resolvedSelectedProduct.id) ?? null
      : null;

    const otherProducts = productTotals
      .filter((row) => row.id !== resolvedSelectedProduct?.id)
      .sort((a, b) => b.total - a.total);

    const selectedTotal = selectedEntry?.total ?? 0;
    const selectedProfit = Math.round((selectedTotal * percent) / 100);
    const othersTotal = otherProducts.reduce((sum, row) => sum + row.total, 0);
    const weekTotal = selectedTotal + othersTotal;

    return {
      selectedEntry,
      otherProducts,
      selectedTotal,
      selectedProfit,
      othersTotal,
      weekTotal,
    };
  }, [store, weekDates, resolvedSelectedProduct, percent]);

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

  const formattedPercent = useMemo(
    () =>
      new Intl.NumberFormat('fr-FR', {
        maximumFractionDigits: 2,
      }).format(percent),
    [percent]
  );

  return (
    <div className="space-y-5">
      {/* Header & commission calculator */}
      <section className="rounded-2xl border border-[#dce8df] bg-white p-4 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-xl font-bold text-[#14231b]">
              Calcul des bénéfices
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
          </div>
        </div>

        {store.products.length === 0 ? (
          <p className="mt-5 rounded-xl border border-dashed border-[#cbd9ce] bg-[#f8fbf9] px-4 py-6 text-center text-sm text-[#52655a]">
            Ajoutez au moins un article dans cette boutique pour calculer vos bénéfices.
          </p>
        ) : (
          <>
            {/* Article selector + commission percentage */}
            <div className="mt-4 rounded-xl border border-[#e3eee6] bg-[#f6faf7] p-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label
                    htmlFor="profit-product-select"
                    className="mb-1.5 block text-xs font-semibold text-[#33483c]"
                  >
                    Article soumis à la commission (bénéfices)
                  </label>
                  <select
                    id="profit-product-select"
                    value={resolvedSelectedProduct?.id ?? ''}
                    onChange={(e) => handleSelectProduct(e.target.value)}
                    className="min-h-[46px] w-full rounded-lg border border-[#cbd9ce] bg-white px-3.5 text-sm font-semibold text-[#14231b] focus:border-[#075b35] focus:outline-none focus:ring-2 focus:ring-[#075b35]/15"
                  >
                    {store.products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name}
                        {product.type === 'composed' ? ' (composé)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="profit-percent-input"
                    className="mb-1.5 block text-xs font-semibold text-[#33483c]"
                  >
                    Pourcentage de commission (%)
                  </label>
                  <div className="relative">
                    <input
                      id="profit-percent-input"
                      type="text"
                      inputMode="decimal"
                      value={percentInput}
                      onFocus={() => {
                        isEditingPercentRef.current = true;
                      }}
                      onBlur={handlePercentBlur}
                      onChange={(e) => handlePercentChange(e.target.value)}
                      placeholder="Ex. 10"
                      className="min-h-[46px] w-full rounded-lg border border-[#cbd9ce] bg-white pl-3.5 pr-10 font-mono text-lg font-bold text-[#14231b] placeholder:text-[#74877c] focus:border-[#075b35] focus:outline-none focus:ring-2 focus:ring-[#075b35]/15 tabular-nums"
                    />
                    <Percent
                      className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#075b35]"
                      aria-hidden="true"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs font-medium text-[#52655a]">Choix rapides</p>
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_PERCENTAGES.map((preset) => {
                    const active = percent === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handlePresetClick(preset)}
                        className={`min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                          active
                            ? 'bg-[#075b35] text-white'
                            : 'border border-[#cbd9ce] bg-white text-[#33483c] hover:bg-[#eaf6ef] hover:text-[#075b35]'
                        }`}
                      >
                        {preset} %
                      </button>
                    );
                  })}
                </div>
              </div>

              {summary.selectedEntry && (
                <p className="border-t border-[#e3eee6] pt-3 text-xs text-[#4e6156] tabular-nums">
                  Calcul sur <span className="font-semibold text-[#14231b]">{summary.selectedEntry.name}</span> :{' '}
                  <span className="font-mono font-semibold text-[#14231b]">
                    {formatMoney(summary.selectedTotal)}
                  </span>{' '}
                  ×{' '}
                  <span className="font-mono font-semibold text-[#14231b]">
                    {formattedPercent} %
                  </span>{' '}
                  ={' '}
                  <span className="font-mono font-bold text-[#075b35]">
                    {formatMoney(summary.selectedProfit)}
                  </span>
                </p>
              )}
            </div>

            {/* Summary KPI cards */}
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-[#b9dec8] bg-[#eaf6ef] p-4">
                <p className="truncate text-xs font-semibold text-[#24543a]">
                  Bénéfices · {summary.selectedEntry?.name ?? 'Article'} ({formattedPercent} %)
                </p>
                <p className="mt-1 font-display text-2xl font-bold text-[#075b35] tabular-nums">
                  {formatMoney(summary.selectedProfit)}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-[#24543a] tabular-nums">
                  Encaissé : {formatMoney(summary.selectedTotal)}
                </p>
              </div>

              <div className="rounded-xl border border-[#dce8df] bg-[#f8fbf9] p-4">
                <p className="text-xs font-medium text-[#52655a]">
                  Autres articles (encaissé)
                </p>
                <p className="mt-1 font-display text-2xl font-bold text-[#14231b] tabular-nums">
                  {formatMoney(summary.othersTotal)}
                </p>
                <p className="mt-0.5 text-[11px] text-[#64786c]">
                  {summary.otherProducts.length}{' '}
                  {summary.otherProducts.length > 1 ? 'articles sans commission' : 'article sans commission'}
                </p>
              </div>

              <div className="rounded-xl border border-[#dce8df] bg-[#f8fbf9] p-4">
                <p className="text-xs font-medium text-[#52655a]">Total encaissé (semaine)</p>
                <p className="mt-1 font-display text-2xl font-bold text-[#14231b] tabular-nums">
                  {formatMoney(summary.weekTotal)}
                </p>
                <p className="mt-0.5 text-[11px] text-[#64786c]">
                  Tous les articles confondus
                </p>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Other products: total cash collected only */}
      {summary.otherProducts.length > 0 && (
        <section className="rounded-2xl border border-[#dce8df] bg-white p-4 sm:p-6">
          <div className="mb-4">
            <h3 className="font-display text-lg font-bold text-[#14231b]">
              Autres articles — argent encaissé
            </h3>
            <p className="mt-0.5 text-xs text-[#52655a]">
              Somme totale encaissée pour chaque autre article de la semaine (sans calcul de commission).
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#dce8df] text-left text-xs text-[#52655a]">
                  <th className="pb-2.5 pr-4 font-semibold">Article</th>
                  <th className="pb-2.5 text-right font-semibold">Somme encaissée</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#edf3ee]">
                {summary.otherProducts.map((row) => (
                  <tr key={row.id}>
                    <td className="py-3 pr-4 font-medium text-[#14231b]">
                      {row.name}
                      {row.type === 'composed' && (
                        <span className="ml-2 text-[11px] font-normal text-[#a15c00]">
                          Composé
                        </span>
                      )}
                    </td>
                    <td className="py-3 text-right font-mono font-semibold text-[#14231b] tabular-nums whitespace-nowrap">
                      {formatMoney(row.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-[#dce8df] bg-[#f8fbf9]">
                  <td className="py-3 pl-2 pr-4 text-sm font-semibold text-[#14231b]">
                    Total des autres articles
                  </td>
                  <td className="py-3 pr-2 text-right font-mono text-sm font-bold text-[#075b35] tabular-nums whitespace-nowrap">
                    {formatMoney(summary.othersTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
