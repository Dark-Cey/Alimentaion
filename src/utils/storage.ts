import type {AlimentationData, Product, Store} from '../types/alimentation';

export const STORAGE_KEY = 'alimentation_v1';

export const DAY_NAMES = [
  'Dimanche',
  'Lundi',
  'Mardi',
  'Mercredi',
  'Jeudi',
  'Vendredi',
  'Samedi',
] as const;

export function uid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function todayIso(): string {
  const d = new Date();
  return formatIso(d);
}

export function formatIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function parseIsoDate(isoDate: string): Date {
  return new Date(`${isoDate}T12:00:00`);
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const d = parseIsoDate(isoDate);
  d.setDate(d.getDate() + deltaDays);
  return formatIso(d);
}

export function formatMoney(amount: number): string {
  return `${new Intl.NumberFormat('fr-FR', {maximumFractionDigits: 0}).format(amount || 0)} FCFA`;
}

export function formatLongDate(isoDate: string): string {
  return parseIsoDate(isoDate).toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function createStore(name: string): Store {
  return {
    id: uid(),
    name: name.trim() || 'Ma boutique',
    products: Array.from({length: 15}, (_, i) => ({
      id: uid(),
      name: `Article ${i + 1}`,
      type: 'simple' as const,
    })),
    sales: {},
  };
}

export function normalizeData(raw: unknown): AlimentationData {
  const candidate = raw as Partial<AlimentationData> | null | undefined;
  const ws = Number(candidate?.settings?.weekStart);
  const we = Number(candidate?.settings?.weekEnd);

  const settings = {
    weekStart: Number.isInteger(ws) && ws >= 0 && ws <= 6 ? ws : 1,
    weekEnd: Number.isInteger(we) && we >= 0 && we <= 6 ? we : 0,
  };

  if (!Array.isArray(candidate?.stores) || candidate.stores.length === 0) {
    return {
      version: 1,
      stores: [createStore('Ma boutique')],
      settings,
    };
  }

  const stores: Store[] = candidate.stores.map((s) => ({
    id: typeof s?.id === 'string' && s.id ? s.id : uid(),
    name: typeof s?.name === 'string' && s.name.trim() ? s.name.trim() : 'Boutique',
    sales: s?.sales && typeof s.sales === 'object' ? s.sales : {},
    products: Array.isArray(s?.products)
      ? s.products.map((p): Product => {
          const isComposed = p?.type === 'composed';
          return {
            id: typeof p?.id === 'string' && p.id ? p.id : uid(),
            name: typeof p?.name === 'string' && p.name.trim() ? p.name.trim() : 'Article',
            type: isComposed ? 'composed' : 'simple',
            ...(isComposed
              ? {
                  components: Array.isArray(p.components)
                    ? p.components.map((c) => ({
                        id: typeof c?.id === 'string' && c.id ? c.id : uid(),
                        name:
                          typeof c?.name === 'string' && c.name.trim()
                            ? c.name.trim()
                            : 'Composant',
                      }))
                    : [],
                }
              : {}),
          };
        })
      : [],
  }));

  return {
    version: 1,
    stores,
    settings,
  };
}

export function loadData(): AlimentationData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return normalizeData(JSON.parse(raw));
    }
  } catch {
    // Fallback to initial data
  }
  return normalizeData(null);
}

export function saveData(data: AlimentationData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Storage quota or unavailable
  }
}

export function getProductValue(store: Store, product: Product, dateIso: string): number {
  const entry = store.sales[dateIso]?.[product.id];
  if (product.type === 'composed') {
    const map = entry && typeof entry === 'object' ? entry : {};
    return (product.components ?? []).reduce((sum, c) => sum + Number(map[c.id] || 0), 0);
  }
  return typeof entry === 'number' ? Number(entry || 0) : 0;
}

export function getComponentValue(
  store: Store,
  productId: string,
  componentId: string,
  dateIso: string
): number {
  const entry = store.sales[dateIso]?.[productId];
  if (entry && typeof entry === 'object') {
    return Number(entry[componentId] || 0);
  }
  return 0;
}

export function getWeekDates(
  anchorDateIso: string,
  weekStart: number,
  weekEnd: number,
  weekOffset: number
): string[] {
  const d = parseIsoDate(anchorDateIso);
  const back = (d.getDay() - weekStart + 7) % 7;
  d.setDate(d.getDate() - back + weekOffset * 7);
  const count = ((weekEnd - weekStart + 7) % 7) + 1;
  return Array.from({length: count}, (_, i) => {
    const z = new Date(d);
    z.setDate(d.getDate() + i);
    return formatIso(z);
  });
}

export function countRecordedDays(data: AlimentationData): number {
  let count = 0;
  for (const store of data.stores) {
    for (const dayKey of Object.keys(store.sales)) {
      const hasValue = store.products.some((p) => getProductValue(store, p, dayKey) > 0);
      if (hasValue) count++;
    }
  }
  return count;
}
