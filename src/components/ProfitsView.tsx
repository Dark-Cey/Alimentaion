import {ChevronLeft, ChevronRight, Percent} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import type {AppSettings, Store} from '../types/alimentation';
import {formatMoney, getProductValue, getWeekDates, parseIsoDate} from '../utils/storage';

interface ProfitsViewProps {
  store: Store;
  anchorDateIso: string;
  settings: AppSettings;
  weekOffset: number;
  onShiftWeek: (delta: number) => void;
  onResetWeek: () => void;
}

const STORAGE_PREFIX = 'alimentation_profit_pct_v1_';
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
    const val = window.localStorage.getItem(`${STORAGE_PREFIX}${storeId}`);
    if (val !== null && val.trim() !== '') {
      const parsed = parsePercentInput(val);
      return String(parsed);
    }
  } catch {
    // Ignore storage access errors
  }
  return '10';
}

function savePercent(storeId: string, value: string): void {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${storeId}`, value);
  } catch {
    // Ignore storage access errors
  }
}

export function ProfitsView({
  store,
  anchorDateIso,
  settings,
  weekOffset,
  onShiftWeek,
  onResetWeek,
}: ProfitsViewProps) {
  const [percentInput, setPercentInput] = useState<string>(() => loadSavedPercent(store.id));

  useEffect(() => {
    setPercentInput(loadSavedPercent(store.id));
  }, [store.id]);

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
  };

  const handlePresetClick = (value: number) => {
    const str = String(value);
    setPercentInput(str);
    savePercent(store.id, str);
  };

  const weekDates = useMemo(
    () => getWeekDates(anchorDateIso, settings.weekStart, settings.weekEnd, weekOffset),
    [anchorDateIso, settings.weekStart, settings.weekEnd, weekOffset]
  );

  const summary = useMemo(() => {
    const weekTotal = weekDates.reduce(
      (weekSum, dateIso) =>
        weekSum + store.products.reduce((sum, p) => sum + getProductValue(store, p, dateIso), 0),
      0
    );
    const weekProfit = Math.round((weekTotal * percent) / 100);
    const weekRest = weekTotal - weekProfit;

    return {weekTotal, weekProfit, weekRest};
  }, [store, weekDates, percent]);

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
      {/* Header & percentage calculator */}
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

        {/* Percentage input block */}
        <div className="mt-4 rounded-xl border border-[#e3eee6] bg-[#f6faf7] p-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="w-full max-w-xs">
              <label
                htmlFor="profit-percent-input"
                className="mb-1.5 block text-xs font-semibold text-[#33483c]"
              >
                Pourcentage des bénéfices (%)
              </label>
              <div className="relative">
                <input
                  id="profit-percent-input"
                  type="text"
                  inputMode="decimal"
                  value={percentInput}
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

            <div className="space-y-2">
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
          </div>

          <p className="mt-3 border-t border-[#e3eee6] pt-3 text-xs text-[#4e6156] tabular-nums">
            Formule :{' '}
            <span className="font-mono font-semibold text-[#14231b]">
              {formatMoney(summary.weekTotal)}
            </span>{' '}
            ×{' '}
            <span className="font-mono font-semibold text-[#14231b]">
              {formattedPercent} %
            </span>{' '}
            ={' '}
            <span className="font-mono font-bold text-[#075b35]">
              {formatMoney(summary.weekProfit)}
            </span>
          </p>
        </div>

        {/* Summary KPI cards */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-[#dce8df] bg-[#f8fbf9] p-4">
            <p className="text-xs font-medium text-[#52655a]">Total de la semaine</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#14231b] tabular-nums">
              {formatMoney(summary.weekTotal)}
            </p>
          </div>

          <div className="rounded-xl border border-[#b9dec8] bg-[#eaf6ef] p-4">
            <p className="text-xs font-semibold text-[#24543a]">
              Bénéfices ({formattedPercent} %)
            </p>
            <p className="mt-1 font-display text-2xl font-bold text-[#075b35] tabular-nums">
              {formatMoney(summary.weekProfit)}
            </p>
          </div>

          <div className="rounded-xl border border-[#dce8df] bg-[#f8fbf9] p-4">
            <p className="text-xs font-medium text-[#52655a]">Reste (hors bénéfices)</p>
            <p className="mt-1 font-display text-2xl font-bold text-[#14231b] tabular-nums">
              {formatMoney(summary.weekRest)}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
