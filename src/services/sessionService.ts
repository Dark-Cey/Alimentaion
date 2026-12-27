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
import {isOfflineFirestoreError} from './firestoreService';
import type {
  ActiveSessionAuth,
  AppSettings,
  DaySales,
  OwnerSessionRecord,
  Product,
  Store,
} from '../types/alimentation';
import {
  computeSessionAccessHash,
  normalizeSessionCode,
} from '../utils/sessionCrypto';
import {createStore, uid as makeUid} from '../utils/storage';
import {sanitizeWhatsAppDigits} from '../utils/contactInfo';

const MAX_STORE_NAME = 100;
const MAX_PRODUCTS = 150;
const MAX_PRODUCT_NAME = 100;
const MAX_COMPONENTS = 50;
const MAX_LABEL = 100;
const MAX_SECURITY_KEY = 64;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]+$/;
const DATE_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEX64_RE = /^[a-f0-9]{64}$/;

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

export function subscribeOwnerSessions(
  ownerUid: string,
  onSessions: (sessions: OwnerSessionRecord[]) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = `users/${ownerUid}/sessions`;
  const q = query(collection(db, path), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: OwnerSessionRecord[] = snapshot.docs.map((d) => {
        const raw = d.data();
        return {
          id: d.id,
          ownerId: typeof raw.ownerId === 'string' ? raw.ownerId : ownerUid,
          sessionCode: typeof raw.sessionCode === 'string' ? raw.sessionCode : '',
          displayCode: typeof raw.displayCode === 'string' ? raw.displayCode : String(raw.sessionCode ?? ''),
          securityKey: typeof raw.securityKey === 'string' ? raw.securityKey : '',
          accessHash: typeof raw.accessHash === 'string' ? raw.accessHash : '',
          label: typeof raw.label === 'string' ? raw.label : 'Session',
          active: Boolean(raw.active),
          canManageProducts: Boolean(raw.canManageProducts),
          canManageStores: Boolean(raw.canManageStores),
          ...(typeof raw.validFrom === 'string' && DATE_ISO_RE.test(raw.validFrom)
            ? {validFrom: raw.validFrom}
            : {}),
          ...(typeof raw.validUntil === 'string' && DATE_ISO_RE.test(raw.validUntil)
            ? {validUntil: raw.validUntil}
            : {}),
        };
      });
      list.sort((a, b) => a.label.localeCompare(b.label, 'fr'));
      onSessions(list);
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

export interface CreateSessionParams {
  label: string;
  displayCode: string;
  securityKey: string;
  canManageProducts: boolean;
  canManageStores: boolean;
  ownerWhatsApp?: string;
  initialProducts?: Product[];
  weekStart?: number;
  weekEnd?: number;
  validFrom?: string;
  validUntil?: string;
}

export async function createOwnerSession(
  ownerUid: string,
  params: CreateSessionParams
): Promise<OwnerSessionRecord> {
  const cleanLabel = params.label.trim().slice(0, MAX_LABEL);
  const cleanDisplayCode = params.displayCode.trim().slice(0, 64);
  const normalizedCode = normalizeSessionCode(cleanDisplayCode);
  const cleanKey = params.securityKey.trim().slice(0, MAX_SECURITY_KEY);

  if (!cleanLabel) throw new Error('Indiquez un nom pour la boutique ou la session.');
  if (normalizedCode.length < 3) {
    throw new Error('Le numéro de session doit contenir au moins 3 caractères (lettres, chiffres ou tirets).');
  }
  if (cleanKey.length < 4) {
    throw new Error('La clé de sécurité doit contenir au moins 4 caractères.');
  }

  const accessHash = await computeSessionAccessHash(normalizedCode, cleanKey);
  const sessionId = sanitizeId(`sess-${makeUid()}`);
  const sessionPath = `users/${ownerUid}/sessions/${sessionId}`;

  const existingShared = await getDoc(doc(db, 'sharedStores', accessHash)).catch(() => null);
  if (existingShared?.exists()) {
    throw new Error('Cette combinaison numéro de session / clé existe déjà. Choisissez une autre clé.');
  }

  const baseProducts =
    params.initialProducts && params.initialProducts.length > 0
      ? sanitizeProducts(params.initialProducts)
      : sanitizeProducts(createStore(cleanLabel).products);

  const ws =
    typeof params.weekStart === 'number' && params.weekStart >= 0 && params.weekStart <= 6
      ? params.weekStart
      : 1;
  const we =
    typeof params.weekEnd === 'number' && params.weekEnd >= 0 && params.weekEnd <= 6
      ? params.weekEnd
      : 0;

  const cleanValidFrom =
    typeof params.validFrom === 'string' && DATE_ISO_RE.test(params.validFrom.trim())
      ? params.validFrom.trim()
      : undefined;
  const cleanValidUntil =
    typeof params.validUntil === 'string' && DATE_ISO_RE.test(params.validUntil.trim())
      ? params.validUntil.trim()
      : undefined;

  if (cleanValidFrom && cleanValidUntil && cleanValidUntil < cleanValidFrom) {
    throw new Error('La date de fin de validité doit être égale ou postérieure à la date de début.');
  }

  const validityFields = {
    ...(cleanValidFrom ? {validFrom: cleanValidFrom} : {}),
    ...(cleanValidUntil ? {validUntil: cleanValidUntil} : {}),
  };

  const cleanWhatsApp = sanitizeWhatsAppDigits(params.ownerWhatsApp);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', ownerUid, 'sessions', sessionId), {
      ownerId: ownerUid,
      sessionCode: normalizedCode,
      displayCode: cleanDisplayCode,
      securityKey: cleanKey,
      accessHash,
      label: cleanLabel,
      active: true,
      canManageProducts: Boolean(params.canManageProducts),
      canManageStores: Boolean(params.canManageStores),
      ...validityFields,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'sharedStores', accessHash), {
      ownerId: ownerUid,
      sessionId,
      sessionCode: normalizedCode,
      label: cleanLabel,
      name: cleanLabel,
      products: baseProducts,
      active: true,
      canManageProducts: Boolean(params.canManageProducts),
      canManageStores: Boolean(params.canManageStores),
      ...(cleanWhatsApp ? {ownerWhatsApp: cleanWhatsApp} : {}),
      weekStart: ws,
      weekEnd: we,
      ...validityFields,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      id: sessionId,
      ownerId: ownerUid,
      sessionCode: normalizedCode,
      displayCode: cleanDisplayCode,
      securityKey: cleanKey,
      accessHash,
      label: cleanLabel,
      active: true,
      canManageProducts: Boolean(params.canManageProducts),
      canManageStores: Boolean(params.canManageStores),
      ...validityFields,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, sessionPath);
  }
}

export async function toggleSessionActive(
  ownerUid: string,
  session: OwnerSessionRecord,
  active: boolean
): Promise<void> {
  const path = `users/${ownerUid}/sessions/${session.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', ownerUid, 'sessions', session.id), {
      active,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'sharedStores', session.accessHash), {
      active,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateSessionPermissions(
  ownerUid: string,
  session: OwnerSessionRecord,
  permissions: {canManageProducts?: boolean; canManageStores?: boolean}
): Promise<void> {
  const path = `users/${ownerUid}/sessions/${session.id}`;
  const patch: Record<string, unknown> = {updatedAt: serverTimestamp()};
  if (typeof permissions.canManageProducts === 'boolean') {
    patch.canManageProducts = permissions.canManageProducts;
  }
  if (typeof permissions.canManageStores === 'boolean') {
    patch.canManageStores = permissions.canManageStores;
  }
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', ownerUid, 'sessions', session.id), patch);
    batch.update(doc(db, 'sharedStores', session.accessHash), patch);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateOwnerWhatsAppNumber(
  ownerUid: string,
  sessions: OwnerSessionRecord[],
  rawPhone: string
): Promise<string> {
  const cleanDigits = sanitizeWhatsAppDigits(rawPhone);
  const path = `users/${ownerUid}`;
  try {
    await updateDoc(doc(db, 'users', ownerUid), {
      whatsappNumber: cleanDigits ? cleanDigits : deleteField(),
      updatedAt: serverTimestamp(),
    });

    const validHashes = sessions
      .map((s) => s.accessHash)
      .filter((h) => HEX64_RE.test(h));

    for (let i = 0; i < validHashes.length; i += 400) {
      const batch = writeBatch(db);
      for (const h of validHashes.slice(i, i + 400)) {
        batch.update(doc(db, 'sharedStores', h), {
          ownerWhatsApp: cleanDigits ? cleanDigits : deleteField(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    return cleanDigits;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateSessionValidity(
  ownerUid: string,
  session: OwnerSessionRecord,
  validFrom?: string,
  validUntil?: string
): Promise<void> {
  const cleanFrom =
    typeof validFrom === 'string' && DATE_ISO_RE.test(validFrom.trim())
      ? validFrom.trim()
      : undefined;
  const cleanUntil =
    typeof validUntil === 'string' && DATE_ISO_RE.test(validUntil.trim())
      ? validUntil.trim()
      : undefined;

  if (cleanFrom && cleanUntil && cleanUntil < cleanFrom) {
    throw new Error('La date de fin de validité doit être égale ou postérieure à la date de début.');
  }

  const patch = {
    validFrom: cleanFrom ?? deleteField(),
    validUntil: cleanUntil ?? deleteField(),
    updatedAt: serverTimestamp(),
  };

  const path = `users/${ownerUid}/sessions/${session.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', ownerUid, 'sessions', session.id), patch);
    batch.update(doc(db, 'sharedStores', session.accessHash), patch);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rotateSessionCredentials(
  ownerUid: string,
  session: OwnerSessionRecord,
  newLabel: string,
  newDisplayCode: string,
  newSecurityKey: string
): Promise<OwnerSessionRecord> {
  const cleanLabel = newLabel.trim().slice(0, MAX_LABEL);
  const cleanDisplayCode = newDisplayCode.trim().slice(0, 64);
  const normalizedCode = normalizeSessionCode(cleanDisplayCode);
  const cleanKey = newSecurityKey.trim().slice(0, MAX_SECURITY_KEY);

  if (!cleanLabel) throw new Error('Le nom de la session ne peut pas être vide.');
  if (normalizedCode.length < 3) {
    throw new Error('Le numéro de session doit contenir au moins 3 caractères.');
  }
  if (cleanKey.length < 4) {
    throw new Error('La clé de sécurité doit contenir au moins 4 caractères.');
  }

  const newHash = await computeSessionAccessHash(normalizedCode, cleanKey);
  const oldHash = session.accessHash;
  const path = `users/${ownerUid}/sessions/${session.id}`;

  try {
    if (newHash === oldHash) {
      // Only label/displayCode changed
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', ownerUid, 'sessions', session.id), {
        label: cleanLabel,
        displayCode: cleanDisplayCode,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'sharedStores', oldHash), {
        label: cleanLabel,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return {...session, label: cleanLabel, displayCode: cleanDisplayCode};
    }

    const oldStoreSnap = await getDoc(doc(db, 'sharedStores', oldHash));
    if (!oldStoreSnap.exists()) {
      throw new Error('Boutique de session introuvable.');
    }
    const oldData = oldStoreSnap.data();

    const oldSalesSnap = await getDocs(
      query(collection(db, `sharedStores/${oldHash}/dailySales`), limit(366))
    );
    const oldExtraStoresSnap = await getDocs(
      query(collection(db, `sharedStores/${oldHash}/extraStores`), limit(50))
    );

    const oldWhatsApp =
      typeof oldData.ownerWhatsApp === 'string' && oldData.ownerWhatsApp.trim()
        ? sanitizeWhatsAppDigits(oldData.ownerWhatsApp)
        : '';

    // 1. Create new sharedStore + copy sales in chunks
    const createBatch = writeBatch(db);
    createBatch.set(doc(db, 'sharedStores', newHash), {
      ownerId: ownerUid,
      sessionId: session.id,
      sessionCode: normalizedCode,
      label: cleanLabel,
      name: typeof oldData.name === 'string' && oldData.name.trim() ? oldData.name : cleanLabel,
      products: Array.isArray(oldData.products) ? sanitizeProducts(oldData.products as Product[]) : [],
      ...(typeof oldData.profitProductId === 'string'
        ? {profitProductId: oldData.profitProductId.slice(0, 128)}
        : {}),
      ...(typeof oldData.profitPercent === 'number' && Number.isFinite(oldData.profitPercent)
        ? {profitPercent: Math.min(100, Math.max(0, oldData.profitPercent))}
        : {}),
      active: session.active,
      canManageProducts: session.canManageProducts,
      canManageStores: session.canManageStores,
      ...(oldWhatsApp ? {ownerWhatsApp: oldWhatsApp} : {}),
      weekStart: Number.isInteger(oldData.weekStart) ? oldData.weekStart : 1,
      weekEnd: Number.isInteger(oldData.weekEnd) ? oldData.weekEnd : 0,
      ...(session.validFrom ? {validFrom: session.validFrom} : {}),
      ...(session.validUntil ? {validUntil: session.validUntil} : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await createBatch.commit();

    const saleDocs = oldSalesSnap.docs;
    for (let i = 0; i < saleDocs.length; i += 350) {
      const b = writeBatch(db);
      for (const sd of saleDocs.slice(i, i + 350)) {
        const entry = sd.data();
        if (DATE_ISO_RE.test(sd.id) && entry?.entries && typeof entry.entries === 'object') {
          b.set(doc(db, 'sharedStores', newHash, 'dailySales', sd.id), {
            ownerId: ownerUid,
            storeId: newHash,
            date: sd.id,
            entries: entry.entries,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await b.commit();
    }

    // 1b. Copy any extra stores and their daily sales
    for (const extraDoc of oldExtraStoresSnap.docs) {
      const ex = extraDoc.data();
      const extraId = sanitizeId(extraDoc.id);
      const exBatch = writeBatch(db);
      exBatch.set(doc(db, 'sharedStores', newHash, 'extraStores', extraId), {
        ownerId: ownerUid,
        name: typeof ex.name === 'string' && ex.name.trim() ? ex.name.trim().slice(0, MAX_STORE_NAME) : 'Boutique',
        products: Array.isArray(ex.products) ? sanitizeProducts(ex.products as Product[]) : [],
        ...(typeof ex.profitProductId === 'string'
          ? {profitProductId: ex.profitProductId.slice(0, 128)}
          : {}),
        ...(typeof ex.profitPercent === 'number' && Number.isFinite(ex.profitPercent)
          ? {profitPercent: Math.min(100, Math.max(0, ex.profitPercent))}
          : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await exBatch.commit();

      const exSalesSnap = await getDocs(
        query(collection(db, `sharedStores/${oldHash}/extraStores/${extraDoc.id}/dailySales`), limit(366))
      );
      for (let i = 0; i < exSalesSnap.docs.length; i += 350) {
        const sb = writeBatch(db);
        for (const sd of exSalesSnap.docs.slice(i, i + 350)) {
          const entry = sd.data();
          if (DATE_ISO_RE.test(sd.id) && entry?.entries && typeof entry.entries === 'object') {
            sb.set(doc(db, 'sharedStores', newHash, 'extraStores', extraId, 'dailySales', sd.id), {
              ownerId: ownerUid,
              storeId: extraId,
              date: sd.id,
              entries: entry.entries,
              updatedAt: serverTimestamp(),
            });
          }
        }
        await sb.commit();
      }
    }

    // 2. Immediately revoke old hash & update private session record
    const finalizeBatch = writeBatch(db);
    finalizeBatch.update(doc(db, 'sharedStores', oldHash), {
      active: false,
      updatedAt: serverTimestamp(),
    });
    finalizeBatch.update(doc(db, 'users', ownerUid, 'sessions', session.id), {
      sessionCode: normalizedCode,
      displayCode: cleanDisplayCode,
      securityKey: cleanKey,
      accessHash: newHash,
      label: cleanLabel,
      updatedAt: serverTimestamp(),
    });
    await finalizeBatch.commit();

    return {
      ...session,
      sessionCode: normalizedCode,
      displayCode: cleanDisplayCode,
      securityKey: cleanKey,
      accessHash: newHash,
      label: cleanLabel,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOwnerSession(
  ownerUid: string,
  session: OwnerSessionRecord
): Promise<void> {
  const path = `users/${ownerUid}/sessions/${session.id}`;
  try {
    const extraStoresSnap = await getDocs(
      query(collection(db, `sharedStores/${session.accessHash}/extraStores`), limit(50))
    );
    for (const extraDoc of extraStoresSnap.docs) {
      const exSalesSnap = await getDocs(
        query(collection(db, `sharedStores/${session.accessHash}/extraStores/${extraDoc.id}/dailySales`), limit(366))
      );
      for (let i = 0; i < exSalesSnap.docs.length; i += 350) {
        const b = writeBatch(db);
        for (const d of exSalesSnap.docs.slice(i, i + 350)) {
          b.delete(d.ref);
        }
        await b.commit();
      }
      await deleteDoc(extraDoc.ref);
    }
    const salesSnap = await getDocs(
      query(collection(db, `sharedStores/${session.accessHash}/dailySales`), limit(366))
    );
    const docs = salesSnap.docs;
    for (let i = 0; i < docs.length; i += 350) {
      const b = writeBatch(db);
      for (const d of docs.slice(i, i + 350)) {
        b.delete(d.ref);
      }
      await b.commit();
    }
    const finalBatch = writeBatch(db);
    finalBatch.delete(doc(db, 'sharedStores', session.accessHash));
    finalBatch.delete(doc(db, 'users', ownerUid, 'sessions', session.id));
    await finalBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export type SessionVerifyResult =
  | {status: 'active'; auth: ActiveSessionAuth}
  | {status: 'revoked'}
  | {status: 'offline'};

export async function verifySessionStatusByHash(
  accessHash: string
): Promise<SessionVerifyResult> {
  if (!HEX64_RE.test(accessHash)) return {status: 'revoked'};
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {status: 'offline'};
  }
  try {
    const snap = await getDoc(doc(db, 'sharedStores', accessHash));
    if (!snap.exists()) {
      return snap.metadata.fromCache ? {status: 'offline'} : {status: 'revoked'};
    }
    const raw = snap.data();
    if (raw.active !== true) {
      return snap.metadata.fromCache ? {status: 'offline'} : {status: 'revoked'};
    }
    return {
      status: 'active',
      auth: {
        accessHash,
        sessionCode: typeof raw.sessionCode === 'string' ? raw.sessionCode : '',
        label: typeof raw.label === 'string' ? raw.label : 'Session',
        storeName: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Boutique',
        canManageProducts: Boolean(raw.canManageProducts),
        canManageStores: Boolean(raw.canManageStores),
        ...(typeof raw.ownerWhatsApp === 'string' && raw.ownerWhatsApp.trim()
          ? {ownerWhatsApp: raw.ownerWhatsApp.trim()}
          : {}),
        weekStart: Number.isInteger(raw.weekStart) ? raw.weekStart : 1,
        weekEnd: Number.isInteger(raw.weekEnd) ? raw.weekEnd : 0,
        ...(typeof raw.validFrom === 'string' && DATE_ISO_RE.test(raw.validFrom)
          ? {validFrom: raw.validFrom}
          : {}),
        ...(typeof raw.validUntil === 'string' && DATE_ISO_RE.test(raw.validUntil)
          ? {validUntil: raw.validUntil}
          : {}),
      },
    };
  } catch (err) {
    const code = (err as {code?: string})?.code ?? '';
    if (code === 'permission-denied') return {status: 'revoked'};
    if (isOfflineFirestoreError(err)) return {status: 'offline'};
    return {status: 'offline'};
  }
}

export async function verifySessionCredentials(
  rawSessionCode: string,
  rawSecurityKey: string
): Promise<ActiveSessionAuth> {
  const normalizedCode = normalizeSessionCode(rawSessionCode);
  const cleanKey = rawSecurityKey.trim();
  if (normalizedCode.length < 3 || cleanKey.length < 4) {
    throw new Error('Entrez un numéro de session et une clé de sécurité valides.');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Une connexion internet est requise uniquement pour la première ouverture de cette session.');
  }
  const accessHash = await computeSessionAccessHash(normalizedCode, cleanKey);
  const result = await verifySessionStatusByHash(accessHash);
  if (result.status === 'active') return result.auth;
  if (result.status === 'offline') {
    throw new Error('Impossible de joindre le serveur pour vérifier la session. Vérifiez votre connexion internet.');
  }
  throw new Error('Numéro de session ou clé de sécurité invalide (ou session désactivée par le propriétaire).');
}

export interface SharedStoreSnapshot {
  ownerId: string;
  sessionCode: string;
  label: string;
  name: string;
  products: Product[];
  profitProductId?: string;
  profitPercent?: number;
  active: boolean;
  canManageProducts: boolean;
  canManageStores: boolean;
  ownerWhatsApp?: string;
  weekStart: number;
  weekEnd: number;
  validFrom?: string;
  validUntil?: string;
}

export function subscribeSharedStore(
  accessHash: string,
  onStore: (store: SharedStoreSnapshot, fromCache: boolean) => void,
  onRevoked: () => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = `sharedStores/${accessHash}`;
  return onSnapshot(
    doc(db, 'sharedStores', accessHash),
    {includeMetadataChanges: true},
    (snap) => {
      if (!snap.exists()) {
        onRevoked();
        return;
      }
      const raw = snap.data();
      if (raw.active !== true && !snap.metadata.fromCache) {
        onRevoked();
        return;
      }
      onStore(
        {
          ownerId: typeof raw.ownerId === 'string' ? raw.ownerId : '',
          sessionCode: typeof raw.sessionCode === 'string' ? raw.sessionCode : '',
          label: typeof raw.label === 'string' ? raw.label : 'Session',
          name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Boutique',
          products: Array.isArray(raw.products) ? (raw.products as Product[]) : [],
          ...(typeof raw.profitProductId === 'string'
            ? {profitProductId: raw.profitProductId}
            : {}),
          ...(typeof raw.profitPercent === 'number' && Number.isFinite(raw.profitPercent)
            ? {profitPercent: raw.profitPercent}
            : {}),
          active: raw.active === true,
          canManageProducts: Boolean(raw.canManageProducts),
          canManageStores: Boolean(raw.canManageStores),
          ...(typeof raw.ownerWhatsApp === 'string' && raw.ownerWhatsApp.trim()
            ? {ownerWhatsApp: raw.ownerWhatsApp.trim()}
            : {}),
          weekStart: Number.isInteger(raw.weekStart) ? raw.weekStart : 1,
          weekEnd: Number.isInteger(raw.weekEnd) ? raw.weekEnd : 0,
          ...(typeof raw.validFrom === 'string' && DATE_ISO_RE.test(raw.validFrom)
            ? {validFrom: raw.validFrom}
            : {}),
          ...(typeof raw.validUntil === 'string' && DATE_ISO_RE.test(raw.validUntil)
            ? {validUntil: raw.validUntil}
            : {}),
        },
        snap.metadata.fromCache
      );
    },
    (error) => {
      const code = (error as {code?: string})?.code;
      if (code === 'permission-denied') {
        onRevoked();
        return;
      }
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped);
      }
    }
  );
}

export function subscribeSharedStoreSales(
  accessHash: string,
  onSales: (sales: Record<string, DaySales>, hasPendingWrites: boolean, fromCache: boolean) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = `sharedStores/${accessHash}/dailySales`;
  const q = query(collection(db, path), where('storeId', '==', accessHash), limit(366));
  return onSnapshot(
    q,
    {includeMetadataChanges: true},
    (snapshot) => {
      const sales: Record<string, DaySales> = {};
      for (const d of snapshot.docs) {
        const entry = d.data();
        if (entry?.entries && typeof entry.entries === 'object') {
          sales[d.id] = entry.entries as DaySales;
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

export async function patchSharedSaleEntryDoc(
  ownerId: string,
  accessHash: string,
  dateIso: string,
  productId: string,
  componentId: string | null,
  amount: number
): Promise<void> {
  if (!DATE_ISO_RE.test(dateIso) || !HEX64_RE.test(accessHash)) return;
  const path = `sharedStores/${accessHash}/dailySales/${dateIso}`;
  const ref = doc(db, 'sharedStores', accessHash, 'dailySales', dateIso);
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
        exists = (await getDocFromCache(ref)).exists();
      } catch {
        offlineUnknown = true;
      }
    } else {
      try {
        exists = (await getDoc(ref)).exists();
      } catch (readErr) {
        if (isOfflineFirestoreError(readErr)) {
          try {
            exists = (await getDocFromCache(ref)).exists();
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
          ownerId,
          storeId: accessHash,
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

export async function removeProductFromSharedSaleDoc(
  accessHash: string,
  dateIso: string,
  productId: string,
  componentId: string | null
): Promise<void> {
  if (!DATE_ISO_RE.test(dateIso) || !HEX64_RE.test(accessHash)) return;
  const path = `sharedStores/${accessHash}/dailySales/${dateIso}`;
  const ref = doc(db, 'sharedStores', accessHash, 'dailySales', dateIso);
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

export async function deleteSharedDaySalesDoc(
  accessHash: string,
  dateIso: string
): Promise<void> {
  if (!DATE_ISO_RE.test(dateIso) || !HEX64_RE.test(accessHash)) return;
  const path = `sharedStores/${accessHash}/dailySales/${dateIso}`;
  try {
    await deleteDoc(doc(db, 'sharedStores', accessHash, 'dailySales', dateIso));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateSharedStoreNameDoc(
  accessHash: string,
  name: string
): Promise<void> {
  const cleanName = name.trim().slice(0, MAX_STORE_NAME) || 'Boutique';
  const path = `sharedStores/${accessHash}`;
  try {
    await updateDoc(doc(db, 'sharedStores', accessHash), {
      name: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateSharedStoreProductsDoc(
  accessHash: string,
  products: Product[]
): Promise<void> {
  const path = `sharedStores/${accessHash}`;
  try {
    await updateDoc(doc(db, 'sharedStores', accessHash), {
      products: sanitizeProducts(products),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateSharedStoreWeekSettingsDoc(
  accessHash: string,
  settings: AppSettings
): Promise<void> {
  const path = `sharedStores/${accessHash}`;
  try {
    await updateDoc(doc(db, 'sharedStores', accessHash), {
      weekStart: settings.weekStart,
      weekEnd: settings.weekEnd,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchSharedStoreSnapshotForExport(
  accessHash: string,
  storeMeta: Omit<Store, 'sales'>,
  isExtraStore = false
): Promise<Store> {
  const salesPath = isExtraStore
    ? `sharedStores/${accessHash}/extraStores/${storeMeta.id}/dailySales`
    : `sharedStores/${accessHash}/dailySales`;
  const expectedStoreId = isExtraStore ? storeMeta.id : accessHash;
  try {
    const q = query(collection(db, salesPath), where('storeId', '==', expectedStoreId), limit(366));
    const snap = await getDocs(q);
    const sales: Record<string, DaySales> = {};
    for (const d of snap.docs) {
      const entry = d.data();
      if (entry?.entries && typeof entry.entries === 'object') {
        sales[d.id] = entry.entries as DaySales;
      }
    }
    return {...storeMeta, sales};
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, salesPath);
  }
}

export async function updateSharedStoreProfitSettingsDoc(
  accessHash: string,
  patch: {profitProductId?: string; profitPercent?: number}
): Promise<void> {
  const path = `sharedStores/${accessHash}`;
  const payload: Record<string, unknown> = {updatedAt: serverTimestamp()};
  if (typeof patch.profitProductId === 'string') {
    payload.profitProductId = patch.profitProductId.slice(0, 128);
  }
  if (typeof patch.profitPercent === 'number' && Number.isFinite(patch.profitPercent)) {
    payload.profitPercent = Math.min(100, Math.max(0, patch.profitPercent));
  }
  try {
    await updateDoc(doc(db, 'sharedStores', accessHash), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeSharedExtraStores(
  accessHash: string,
  ownerId: string,
  onStores: (stores: Array<Omit<Store, 'sales'>>, fromCache: boolean) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = `sharedStores/${accessHash}/extraStores`;
  const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(50));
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

export function subscribeSharedExtraStoreSales(
  accessHash: string,
  storeId: string,
  onSales: (sales: Record<string, DaySales>, hasPendingWrites: boolean, fromCache: boolean) => void,
  onError: (err: unknown) => void
): Unsubscribe {
  const path = `sharedStores/${accessHash}/extraStores/${storeId}/dailySales`;
  const q = query(collection(db, path), where('storeId', '==', storeId), limit(366));
  return onSnapshot(
    q,
    {includeMetadataChanges: true},
    (snapshot) => {
      const sales: Record<string, DaySales> = {};
      for (const d of snapshot.docs) {
        const entry = d.data();
        if (entry?.entries && typeof entry.entries === 'object') {
          sales[d.id] = entry.entries as DaySales;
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

export async function createSharedExtraStoreDoc(
  ownerId: string,
  accessHash: string,
  store: Store
): Promise<void> {
  const cleanId = sanitizeId(store.id);
  const path = `sharedStores/${accessHash}/extraStores/${cleanId}`;
  try {
    await setDoc(doc(db, 'sharedStores', accessHash, 'extraStores', cleanId), {
      ownerId,
      name: (store.name || 'Boutique').trim().slice(0, MAX_STORE_NAME) || 'Boutique',
      products: sanitizeProducts(store.products),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSharedExtraStoreNameDoc(
  accessHash: string,
  storeId: string,
  name: string
): Promise<void> {
  const cleanName = name.trim().slice(0, MAX_STORE_NAME) || 'Boutique';
  const path = `sharedStores/${accessHash}/extraStores/${storeId}`;
  try {
    await updateDoc(doc(db, 'sharedStores', accessHash, 'extraStores', storeId), {
      name: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateSharedExtraStoreProductsDoc(
  accessHash: string,
  storeId: string,
  products: Product[]
): Promise<void> {
  const path = `sharedStores/${accessHash}/extraStores/${storeId}`;
  try {
    await updateDoc(doc(db, 'sharedStores', accessHash, 'extraStores', storeId), {
      products: sanitizeProducts(products),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateSharedExtraStoreProfitSettingsDoc(
  accessHash: string,
  storeId: string,
  patch: {profitProductId?: string; profitPercent?: number}
): Promise<void> {
  const path = `sharedStores/${accessHash}/extraStores/${storeId}`;
  const payload: Record<string, unknown> = {updatedAt: serverTimestamp()};
  if (typeof patch.profitProductId === 'string') {
    payload.profitProductId = patch.profitProductId.slice(0, 128);
  }
  if (typeof patch.profitPercent === 'number' && Number.isFinite(patch.profitPercent)) {
    payload.profitPercent = Math.min(100, Math.max(0, patch.profitPercent));
  }
  try {
    await updateDoc(doc(db, 'sharedStores', accessHash, 'extraStores', storeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSharedExtraStoreDoc(
  accessHash: string,
  storeId: string
): Promise<void> {
  const salesPath = `sharedStores/${accessHash}/extraStores/${storeId}/dailySales`;
  const storePath = `sharedStores/${accessHash}/extraStores/${storeId}`;
  try {
    const salesQuery = query(
      collection(db, salesPath),
      where('storeId', '==', storeId),
      limit(366)
    );
    const salesSnap = await getDocs(salesQuery);
    for (let i = 0; i < salesSnap.docs.length; i += 350) {
      const batch = writeBatch(db);
      for (const d of salesSnap.docs.slice(i, i + 350)) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }
    await deleteDoc(doc(db, 'sharedStores', accessHash, 'extraStores', storeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, storePath);
  }
}

export async function patchSharedExtraSaleEntryDoc(
  ownerId: string,
  accessHash: string,
  storeId: string,
  dateIso: string,
  productId: string,
  componentId: string | null,
  amount: number
): Promise<void> {
  if (!DATE_ISO_RE.test(dateIso) || !HEX64_RE.test(accessHash)) return;
  const path = `sharedStores/${accessHash}/extraStores/${storeId}/dailySales/${dateIso}`;
  const ref = doc(db, 'sharedStores', accessHash, 'extraStores', storeId, 'dailySales', dateIso);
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
        exists = (await getDocFromCache(ref)).exists();
      } catch {
        offlineUnknown = true;
      }
    } else {
      try {
        exists = (await getDoc(ref)).exists();
      } catch (readErr) {
        if (isOfflineFirestoreError(readErr)) {
          try {
            exists = (await getDocFromCache(ref)).exists();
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
          ownerId,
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

export async function removeProductFromSharedExtraSaleDoc(
  accessHash: string,
  storeId: string,
  dateIso: string,
  productId: string,
  componentId: string | null
): Promise<void> {
  if (!DATE_ISO_RE.test(dateIso) || !HEX64_RE.test(accessHash)) return;
  const path = `sharedStores/${accessHash}/extraStores/${storeId}/dailySales/${dateIso}`;
  const ref = doc(db, 'sharedStores', accessHash, 'extraStores', storeId, 'dailySales', dateIso);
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

export async function deleteSharedExtraDaySalesDoc(
  accessHash: string,
  storeId: string,
  dateIso: string
): Promise<void> {
  if (!DATE_ISO_RE.test(dateIso) || !HEX64_RE.test(accessHash)) return;
  const path = `sharedStores/${accessHash}/extraStores/${storeId}/dailySales/${dateIso}`;
  try {
    await deleteDoc(doc(db, 'sharedStores', accessHash, 'extraStores', storeId, 'dailySales', dateIso));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
