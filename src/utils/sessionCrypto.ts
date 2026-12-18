import type {
  ActiveSessionAuth,
  AppSettings,
  SavedSessionPointer,
  Store,
} from '../types/alimentation';

export const ACTIVE_SESSION_STORAGE_KEY = 'alimentation_active_session_v1';

/**
 * Normalise un numéro de session saisi (ex. "Alimentation maison" -> "alimentation-maison").
 */
export function normalizeSessionCode(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
}

/**
 * Calcule le hash SHA-256 hexadécimal (64 caractères) servant de clé d'accès Firestore
 * sans jamais exposer la clé de sécurité en clair dans une requête publique.
 */
export async function computeSessionAccessHash(
  rawSessionCode: string,
  rawSecurityKey: string
): Promise<string> {
  const code = normalizeSessionCode(rawSessionCode);
  const key = rawSecurityKey.trim();
  const payload = new TextEncoder().encode(`alimentation::${code}::${key}`);
  const digest = await window.crypto.subtle.digest('SHA-256', payload);
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Génère une clé de sécurité lisible et robuste (ex. "K7P9-24XQ-M3R8").
 */
export function generateSecurityKey(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(12);
  window.crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

export function saveActiveSessionPointer(pointer: SavedSessionPointer): void {
  try {
    window.localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(pointer));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadActiveSessionPointer(): SavedSessionPointer | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSessionPointer>;
    if (
      typeof parsed?.accessHash === 'string' &&
      /^[a-f0-9]{64}$/.test(parsed.accessHash) &&
      typeof parsed?.sessionCode === 'string' &&
      typeof parsed?.label === 'string'
    ) {
      return {
        accessHash: parsed.accessHash,
        sessionCode: parsed.sessionCode,
        label: parsed.label,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearActiveSessionPointer(): void {
  try {
    window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export interface CachedSharedSession {
  auth: ActiveSessionAuth;
  ownerId: string;
  store: Store;
  settings: AppSettings;
  savedAt: string;
}

const SHARED_CACHE_PREFIX = 'alimentation_shared_cache_v1_';

export function saveSharedSessionCache(accessHash: string, payload: CachedSharedSession): void {
  if (!/^[a-f0-9]{64}$/.test(accessHash)) return;
  try {
    window.localStorage.setItem(
      `${SHARED_CACHE_PREFIX}${accessHash}`,
      JSON.stringify(payload)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSharedSessionCache(accessHash: string): CachedSharedSession | null {
  if (!/^[a-f0-9]{64}$/.test(accessHash)) return null;
  try {
    const raw = window.localStorage.getItem(`${SHARED_CACHE_PREFIX}${accessHash}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedSharedSession>;
    if (
      parsed?.auth &&
      parsed?.store &&
      Array.isArray(parsed.store.products) &&
      typeof parsed.ownerId === 'string' &&
      parsed?.settings
    ) {
      return {
        auth: parsed.auth,
        ownerId: parsed.ownerId,
        store: {
          ...parsed.store,
          sales: parsed.store.sales && typeof parsed.store.sales === 'object' ? parsed.store.sales : {},
        },
        settings: parsed.settings,
        savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearSharedSessionCache(accessHash: string): void {
  if (!/^[a-f0-9]{64}$/.test(accessHash)) return;
  try {
    window.localStorage.removeItem(`${SHARED_CACHE_PREFIX}${accessHash}`);
  } catch {
    // Ignore
  }
}
