import type {User} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  FieldPath,
  getDoc,
  getDocFromCache,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {db, handleFirestoreError, OperationType} from '../firebase';
import type {
  AlimentationData,
  AppSettings,
  DaySales,
  Product,
  Store,
} from '../types/alimentation';
import {createStore} from '../utils/storage';

export const OWNER_EMAIL = 'lyssarcey@gmail.com';

export function isOfflineFirestoreError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const code = (error as {code?: string})?.code ?? '';
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('failed to fetch')
  );
}

export function isOwnerAdmin(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === OWNER_EMAIL
  );
}

const MAX_STORE_NAME = 100;
const MAX_PRODUCTS = 150;
const MAX_PRODUCT_NAME = 100;
const MAX_COMPONENTS = 50;
const MAX_EMAIL = 254;
const MAX_DISPLAY_NAME = 120;
const MAX_PHOTO_URL = 500;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]+$/;
const DATE_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
export const DEFAULT_STORE_ID = 'boutique-principale';

function sanitizeId(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return SAFE_ID_RE.test(cleaned) ? cleaned : `id-${Date.now().toString(36)}`;
}

function sanitizeProducts(products: Product[]): Product[] {
  return products.slice(0, MAX_PRODUCTS).map((p) => {
    const cleanName = (p.name || 'Article').trim().slice(0, MAX_PRODUCT_NAME) || 'Article';
    const cleanId = sanitizeId(p.id);
    if (p.type === 'composed') {
      const comps = (p.components ?? []).slice(0, MAX_COMPONENTS).map((c) => ({
        id: sanitizeId(c.id),
        name: (c.name || 'Composant').trim().slice(0, MAX_PRODUCT_NAME) || 'Composant',
      }));
      return {id: cleanId, name: cleanName, type: 'composed', components: comps};
    }
    return {id: cleanId, name: cleanName, type: 'simple'};
  });
}

function sanitizeEntries(entries: DaySales): DaySales {
  const result: DaySales = {};
  const keys = Object.keys(entries).slice(0, 200);
  for (const key of keys) {
    const val = entries[key];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      result[key] = Math.round(val);
    } else if (val && typeof val === 'object') {
      const compMap: Record<string, number> = {};
      for (const [ck, cv] of Object.entries(val)) {
        if (typeof cv === 'number' && Number.isFinite(cv) && cv > 0) {
          compMap[ck] = Math.round(cv);
        }
      }
      if (Object.keys(compMap).length > 0) {
        result[key] = compMap;
      }
    }
  }
  return result;
}

export async function ensureUserProfile(user: User): Promise<AppSettings> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const raw = snap.data();
      const ws = Number(raw.weekStart);
      const we = Number(raw.weekEnd);
      return {
        weekStart: Number.isInteger(ws) && ws >= 0 && ws <= 6 ? ws : 1,
        weekEnd: Number.isInteger(we) && we >= 0 && we <= 6 ? we : 0,
      };
    }

    const email = (user.email || '').trim().slice(0, MAX_EMAIL);
    const displayName = (user.displayName || email.split('@')[0] || 'Propriétaire')
      .trim()
      .slice(0, MAX_DISPLAY_NAME);
    const photoURL = user.photoURL ? user.photoURL.slice(0, MAX_PHOTO_URL) : undefined;

    await setDoc(ref, {
      uid: user.uid,
      email,
      displayName,
      ...(photoURL ? {photoURL} : {}),
      weekStart: 1,
      weekEnd: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {weekStart: 1, weekEnd: 0};
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureInitialStore(uid: string): Promise<Store> {
  const path = `users/${uid}/stores/${DEFAULT_STORE_ID}`;
  const ref = doc(db, 'users', uid, 'stores', DEFAULT_STORE_ID);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const sd = snap.data();
      return {
        id: snap.id,
        name: typeof sd.name === 'string' && sd.name.trim() ? sd.name.trim() : 'Ma boutique',
        products: Array.isArray(sd.products) ? (sd.products as Product[]) : [],
        sales: {},
        ...(typeof sd.profitProductId === 'string' ? {profitProductId: sd.profitProductId} : {}),
        ...(typeof sd.profitPercent === 'number' && Number.isFinite(sd.profitPercent)
          ? {profitPercent: sd.profitPercent}
          : {}),
      };
    }
    const baseStore = createStore('Ma boutique');
    const store: Store = {...baseStore, id: DEFAULT_STORE_ID};
    await setDoc(ref, {
      ownerId: uid,
      name: store.name,
      products: sanitizeProducts(store.products),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return store;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeUserProfile(
  uid: string,
  onSettings: (settings: AppSettings) => void,
  onError: (err: unknown) => void,
  onWhatsApp?: (whatsappNumber: string) => void
): Unsubscribe {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) return;
      const raw = snap.data();
      const ws = Number(raw.weekStart);
      const we = Number(raw.weekEnd);
      onSettings({
        weekStart: Number.isInteger(ws) && ws >= 0 && ws <= 6 ? ws : 1,
        weekEnd: Number.isInteger(we) && we >= 0 && we <= 6 ? we : 0,
      });
      if (onWhatsApp) {
        onWhatsApp(typeof raw.whatsappNumber === 'string' ? raw.whatsappNumber : '');
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export function subscribeStores(
  uid: string,
  onStores: (stores: Array<Omit<Store, 'sales'>>, fromCache: boolean) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/stores`;
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
  return onSnapshot(
    q,
    {includeMetadataChanges: true},
    (snapshot) => {
      const items = snapshot.docs.map((storeDoc) => {
        const sd = storeDoc.data();
        return {
          id: storeDoc.id,
          name: typeof sd.name === 'string' && sd.name.trim() ? sd.name.trim() : 'Boutique',
          products: Array.isArray(sd.products) ? (sd.products as Product[]) : [],
          ...(typeof sd.profitProductId === 'string' ? {profitProductId: sd.profitProductId} : {}),
          ...(typeof sd.profitPercent === 'number' && Number.isFinite(sd.profitPercent)
            ? {profitPercent: sd.profitPercent}
            : {}),
        };
      });
      onStores(items, snapshot.metadata.fromCache);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export function subscribeStoreSales(
  uid: string,
  storeId: string,
  onSales: (sales: Record<string, DaySales>, hasPendingWrites: boolean, fromCache: boolean) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/stores/${storeId}/dailySales`;
  const q = query(
    collection(db, path),
    where('ownerId', '==', uid),
    where('storeId', '==', storeId),
    limit(366)
  );
  return onSnapshot(
    q,
    {includeMetadataChanges: true},
    (snapshot) => {
      const sales: Record<string, DaySales> = {};
      for (const saleDoc of snapshot.docs) {
        const entry = saleDoc.data();
        if (entry?.entries && typeof entry.entries === 'object') {
          sales[saleDoc.id] = entry.entries as DaySales;
        }
      }
      onSales(sales, snapshot.metadata.hasPendingWrites, snapshot.metadata.fromCache);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export async function fetchFullDataForBackup(
  uid: string,
  settings: AppSettings,
  stores: Array<Omit<Store, 'sales'>>
): Promise<AlimentationData> {
  const result: Store[] = [];
  for (const s of stores) {
    const salesPath = `users/${uid}/stores/${s.id}/dailySales`;
    try {
      const q = query(
        collection(db, salesPath),
        where('ownerId', '==', uid),
        where('storeId', '==', s.id),
        limit(366)
      );
      const snap = await getDocs(q);
      const sales: Record<string, DaySales> = {};
      for (const d of snap.docs) {
        const entry = d.data();
        if (entry?.entries && typeof entry.entries === 'object') {
          sales[d.id] = entry.entries as DaySales;
        }
      }
      result.push({...s, sales});
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, salesPath);
    }
  }
  return {version: 1, stores: result, settings};
}

export async function updateUserWeekSettings(
  uid: string,
  settings: AppSettings
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      weekStart: settings.weekStart,
      weekEnd: settings.weekEnd,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createStoreDoc(uid: string, store: Store): Promise<void> {
  const cleanId = sanitizeId(store.id);
  const path = `users/${uid}/stores/${cleanId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'stores', cleanId), {
      ownerId: uid,
      name: (store.name || 'Boutique').trim().slice(0, MAX_STORE_NAME) || 'Boutique',
      products: sanitizeProducts(store.products),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStoreNameDoc(
  uid: string,
  storeId: string,
  name: string
): Promise<void> {
  const cleanName = name.trim().slice(0, MAX_STORE_NAME) || 'Boutique';
  const path = `users/${uid}/stores/${storeId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'stores', storeId), {
      name: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateStoreProductsDoc(
  uid: string,
  storeId: string,
  products: Product[]
): Promise<void> {
  const path = `users/${uid}/stores/${storeId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'stores', storeId), {
      products: sanitizeProducts(products),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateStoreProfitSettingsDoc(
  uid: string,
  storeId: string,
  patch: {profitProductId?: string; profitPercent?: number}
): Promise<void> {
  const path = `users/${uid}/stores/${storeId}`;
  const payload: Record<string, unknown> = {updatedAt: serverTimestamp()};
  if (typeof patch.profitProductId === 'string') {
    payload.profitProductId = patch.profitProductId.slice(0, 128);
  }
  if (typeof patch.profitPercent === 'number' && Number.isFinite(patch.profitPercent)) {
    payload.profitPercent = Math.min(100, Math.max(0, patch.profitPercent));
  }
  try {
    await updateDoc(doc(db, 'users', uid, 'stores', storeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteStoreDoc(uid: string, storeId: string): Promise<void> {
  const salesPath = `users/${uid}/stores/${storeId}/dailySales`;
  const storePath = `users/${uid}/stores/${storeId}`;
  try {
    const salesQuery = query(
      collection(db, salesPath),
      where('ownerId', '==', uid),
      where('storeId', '==', storeId),
      limit(366)
    );
    const salesSnap = await getDocs(salesQuery);
    const docs = salesSnap.docs;
    for (let i = 0; i < docs.length; i += 400) {
      const batch = writeBatch(db);
      for (const d of docs.slice(i, i + 400)) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }
    await deleteDoc(doc(db, 'users', uid, 'stores', storeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, storePath);
  }
}

/**
 * Mise à jour atomique champ par champ (FieldPath) pour éviter que deux appareils
 * modifiant deux articles différents le même jour ne s'écrasent mutuellement.
 */
export async function patchSaleEntryDoc(
  uid: string,
  storeId: string,
  dateIso: string,
  productId: string,
  componentId: string | null,
  amount: number
): Promise<void> {
  if (!DATE_ISO_RE.test(dateIso)) return;
  const path = `users/${uid}/stores/${storeId}/dailySales/${dateIso}`;
  const ref = doc(db, 'users', uid, 'stores', storeId, 'dailySales', dateIso);
  const rounded = Math.max(0, Math.round(Number(amount) || 0));
  const targetPath = componentId
    ? new FieldPath('entries', productId, componentId)
    : new FieldPath('entries', productId);
  const targetValue = rounded > 0 ? rounded : deleteField();

  let op: OperationType = OperationType.GET;
  try {
    let exists = false;
    let offlineUnknown = false;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      try {
        const cached = await getDocFromCache(ref);
        exists = cached.exists();
      } catch {
        offlineUnknown = true;
      }
    } else {
      try {
        const existing = await getDoc(ref);
        exists = existing.exists();
      } catch (readErr) {
        if (isOfflineFirestoreError(readErr)) {
          try {
            const cached = await getDocFromCache(ref);
            exists = cached.exists();
          } catch {
            offlineUnknown = true;
          }
        } else {
          throw readErr;
        }
      }
    }

    if (!exists || offlineUnknown) {
      if (rounded <= 0) return;
      op = OperationType.CREATE;
      const initialEntries: DaySales = componentId
        ? {[productId]: {[componentId]: rounded}}
        : {[productId]: rounded};
      await setDoc(
        ref,
        {
          ownerId: uid,
          storeId,
          date: dateIso,
          entries: initialEntries,
          updatedAt: serverTimestamp(),
        },
        {merge: true}
      );
      return;
    }

    op = OperationType.UPDATE;
    await updateDoc(ref, targetPath, targetValue, new FieldPath('updatedAt'), serverTimestamp());
  } catch (error) {
    if (isOfflineFirestoreError(error)) return;
    handleFirestoreError(error, op, path);
  }
}

export async function removeProductFromSaleDoc(
  uid: string,
  storeId: string,
  dateIso: string,
  productId: string,
  componentId: string | null
): Promise<void> {
  if (!DATE_ISO_RE.test(dateIso)) return;
  const path = `users/${uid}/stores/${storeId}/dailySales/${dateIso}`;
  const ref = doc(db, 'users', uid, 'stores', storeId, 'dailySales', dateIso);
  const targetPath = componentId
    ? new FieldPath('entries', productId, componentId)
    : new FieldPath('entries', productId);
  let op: OperationType = OperationType.GET;
  try {
    let exists = false;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      try {
        exists = (await getDocFromCache(ref)).exists();
      } catch {
        return;
      }
    } else {
      try {
        exists = (await getDoc(ref)).exists();
      } catch (readErr) {
        if (isOfflineFirestoreError(readErr)) {
          try {
            exists = (await getDocFromCache(ref)).exists();
          } catch {
            return;
          }
        } else {
          throw readErr;
        }
      }
    }
    if (!exists) return;
    op = OperationType.UPDATE;
    await updateDoc(ref, targetPath, deleteField(), new FieldPath('updatedAt'), serverTimestamp());
  } catch (error) {
    if (isOfflineFirestoreError(error)) return;
    handleFirestoreError(error, op, path);
  }
}

export async function deleteDaySalesDoc(
  uid: string,
  storeId: string,
  dateIso: string
): Promise<void> {
  if (!DATE_ISO_RE.test(dateIso)) return;
  const path = `users/${uid}/stores/${storeId}/dailySales/${dateIso}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'stores', storeId, 'dailySales', dateIso));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function importDataToFirestore(
  uid: string,
  payload: AlimentationData,
  existingStoreIds: string[]
): Promise<AlimentationData> {
  const path = `users/${uid}`;
  try {
    for (const oldId of existingStoreIds) {
      await deleteStoreDoc(uid, oldId);
    }

    await updateUserWeekSettings(uid, payload.settings);

    const createdStores: Store[] = [];
    for (const s of payload.stores.slice(0, 20)) {
      const cleanStoreId = sanitizeId(s.id);
      const cleanProducts = sanitizeProducts(s.products);
      const storeRef = doc(db, 'users', uid, 'stores', cleanStoreId);

      const batch = writeBatch(db);
      batch.set(storeRef, {
        ownerId: uid,
        name: (s.name || 'Boutique').trim().slice(0, MAX_STORE_NAME) || 'Boutique',
        products: cleanProducts,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const saleEntries = Object.entries(s.sales ?? {}).filter(([d]) => DATE_ISO_RE.test(d));
      const cleanSalesMap: Record<string, DaySales> = {};
      for (const [dateIso, rawDay] of saleEntries.slice(0, 350)) {
        const ce = sanitizeEntries(rawDay);
        if (Object.keys(ce).length > 0) {
          cleanSalesMap[dateIso] = ce;
          const saleRef = doc(db, 'users', uid, 'stores', cleanStoreId, 'dailySales', dateIso);
          batch.set(saleRef, {
            ownerId: uid,
            storeId: cleanStoreId,
            date: dateIso,
            entries: ce,
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();
      createdStores.push({
        id: cleanStoreId,
        name: (s.name || 'Boutique').trim().slice(0, MAX_STORE_NAME) || 'Boutique',
        products: cleanProducts,
        sales: cleanSalesMap,
      });
    }

    return {
      version: 1,
      stores: createdStores,
      settings: payload.settings,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
