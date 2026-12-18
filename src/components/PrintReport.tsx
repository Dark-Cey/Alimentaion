import type {Store} from '../types/alimentation';
import {
  formatLongDate,
  formatMoney,
  getComponentValue,
  getProductValue,
} from '../utils/storage';

interface PrintReportProps {
  store: Store;
  dateIso: string;
}

export function PrintReport({store, dateIso}: PrintReportProps) {
  const rows = store.products.map((product) => ({
    product,
    total: getProductValue(store, product, dateIso),
  }));
  const grandTotal = rows.reduce((sum, r) => sum + r.total, 0);

  return (
    <section className="print-only hidden p-6 text-slate-900">
      <div className="mb-6 flex items-center gap-3 border-b border-slate-300 pb-4">
        <img src="/pwa-192x192.png" alt="Alimentation" className="h-12 w-12 rounded-full" />
        <div>
          <h1 className="font-display text-2xl font-bold">Alimentation — Rapport journalier</h1>
          <p className="text-sm text-slate-600">
            Boutique : {store.name} · Date : {formatLongDate(dateIso)}
          </p>
        </div>
      </div>

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b-2 border-slate-800 text-left">
            <th className="py-2 pr-4 font-semibold">Article</th>
            <th className="py-2 text-right font-semibold">Recettes (FCFA)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({product, total}) => (
            <tr key={product.id} className="border-b border-slate-200 align-top">
              <td className="py-2 pr-4">
                <div className="font-medium">{product.name}</div>
                {product.type === 'composed' && (product.components?.length ?? 0) > 0 && (
                  <div className="mt-1 space-y-0.5 pl-3 text-xs text-slate-600">
                    {product.components?.map((c) => {
                      const cv = getComponentValue(store, product.id, c.id, dateIso);
                      return (
                        <div key={c.id}>
                          {c.name} : {formatMoney(cv)}
                        </div>
                      );
                    })}
                  </div>
                )}
              </td>
              <td className="py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                {formatMoney(total)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-6 flex items-baseline justify-between border-t-2 border-slate-900 pt-3">
        <span className="font-display text-lg font-bold">Total de la journée</span>
        <span className="font-mono text-xl font-bold tabular-nums">{formatMoney(grandTotal)}</span>
      </div>
    </section>
  );
}
