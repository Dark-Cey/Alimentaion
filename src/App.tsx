import {onAuthStateChanged, signOut, type User} from 'firebase/auth';
import {
  ArrowLeft,
  BarChart3,
  Bell,
  CalendarClock,
  CalendarDays,
  ClipboardList,
  HardDriveDownload,
  LogOut,
  Mail,
  MessageCircle,
  Plus,
  Store as StoreIcon,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState, type ComponentType} from 'react';
import {AuthScreen} from './components/AuthScreen';
import {BackupView} from './components/BackupView';
import {DailyView} from './components/DailyView';
import {ManageView} from './components/ManageView';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PrintReport} from './components/PrintReport';
import {ProfitsView} from './components/ProfitsView';
import {PWAInstallButton} from './components/PWAInstallButton';
import {SessionsView} from './components/SessionsView';
import {StatsView} from './components/StatsView';
import {WeeklyView} from './components/WeeklyView';
import {auth} from './firebase';
import {
  createStoreDoc,
  deleteDaySalesDoc,
  deleteStoreDoc,
  ensureInitialStore,
  ensureUserProfile,
  fetchFullDataForBackup,
  importDataToFirestore,
  isOfflineFirestoreError,
  isOwnerAdmin,
  patchSaleEntryDoc,
  removeProductFromSaleDoc,
  subscribeStores,
  subscribeStoreSales,
  subscribeUserProfile,
  updateStoreNameDoc,
  updateStoreProductsDoc,
  updateStoreProfitSettingsDoc,
  updateUserWeekSettings,
} from './services/firestoreService';
import {
  createOwnerSession,
  createSharedExtraStoreDoc,
  deleteOwnerSession,
  deleteSharedDaySalesDoc,
  deleteSharedExtraDaySalesDoc,
  deleteSharedExtraStoreDoc,
  fetchSharedStoreSnapshotForExport,
  patchSharedExtraSaleEntryDoc,
  patchSharedSaleEntryDoc,
  removeProductFromSharedExtraSaleDoc,
  removeProductFromSharedSaleDoc,
  rotateSessionCredentials,
  subscribeOwnerSessions,
  subscribeSharedExtraStores,
  subscribeSharedExtraStoreSales,
  subscribeSharedStore,
  subscribeSharedStoreSales,
  toggleSessionActive,
  updateOwnerWhatsAppNumber,
  updateSessionPermissions,
  updateSessionValidity,
  updateSharedExtraStoreNameDoc,
  updateSharedExtraStoreProductsDoc,
  updateSharedExtraStoreProfitSettingsDoc,
  updateSharedStoreNameDoc,
  updateSharedStoreProductsDoc,
  updateSharedStoreProfitSettingsDoc,
  updateSharedStoreWeekSettingsDoc,
  verifySessionStatusByHash,
} from './services/sessionService';
import {buildEmailUrl, buildWhatsAppUrl, DEVELOPER_EMAIL, DEVELOPER_NAME} from './utils/contactInfo';
import type {
  ActiveSessionAuth,
  AlimentationData,
  AppSettings,
  AppTab,
  DaySales,
  OwnerSessionRecord,
  Product,
  Store,
} from './types/alimentation';
import {
  clearActiveSessionPointer,
  clearSharedSessionCache,
  loadActiveSessionPointer,
  loadSharedSessionCache,
  saveSharedSessionCache,
} from './utils/sessionCrypto';
import {
  getBrowserNotificationPermission,
  getSessionValidityInfo,
  hasNotifiedToday,
  markNotifiedToday,
  requestBrowserNotificationPermission,
  tryShowBrowserNotification,
} from './utils/sessionValidity';
import {countRecordedDays, createStore, loadData, saveData, todayIso, uid} from './utils/storage';

const TAB_DAILY = {id: 'daily' as AppTab, label: 'Saisie', shortLabel: 'Saisie', icon: ClipboardList};
const TAB_WEEKLY = {id: 'weekly' as AppTab, label: 'Semaine', shortLabel: 'Semaine', icon: CalendarDays};
const TAB_PROFITS = {id: 'profits' as AppTab, label: 'Bénéfices', shortLabel: 'Bénéfices', icon: TrendingUp};
const TAB_STATS = {id: 'stats' as AppTab, label: 'Statistiques', shortLabel: 'Stats', icon: BarChart3};
const TAB_MANAGE = {id: 'manage' as AppTab, label: 'Boutiques', shortLabel: 'Boutiques', icon: StoreIcon};
const TAB_BACKUP = {id: 'backup' as AppTab, label: 'Sauvegarde', shortLabel: 'Backup', icon: HardDriveDownload};

interface PendingSalePatch {
  mode: 'owner' | 'shared';
  ownerId: string;
  accessHash?: string;
  storeOrHash: string;
  dateIso: string;
  productId: string;
  componentId: string | null;
  amount: number;
}

function createEmptyData(): AlimentationData {
  return {
    version: 1,
    stores: [],
    settings: {weekStart: 1, weekEnd: 0},
  };
}

function mergePendingSales(
  remoteSales: Record<string, DaySales>,
  mode: 'owner' | 'shared',
  storeOrHash: string,
  pendingPatches: Record<string, PendingSalePatch>
): Record<string, DaySales> {
  const merged: Record<string, DaySales> = {};
  for (const [dKey, entries] of Object.entries(remoteSales)) {
    merged[dKey] = {...entries};
  }

  for (const patch of Object.values(pendingPatches)) {
    if (patch.mode !== mode || patch.storeOrHash !== storeOrHash) continue;
    const dayObj: DaySales = {...(merged[patch.dateIso] ?? {})};
    if (patch.componentId) {
      const existing = dayObj[patch.productId];
      const compMap =
        existing && typeof existing === 'object' ? {...existing} : ({} as Record<string, number>);
      if (patch.amount > 0) compMap[patch.componentId] = patch.amount;
      else delete compMap[patch.componentId];
      if (Object.keys(compMap).length > 0) dayObj[patch.productId] = compMap;
      else delete dayObj[patch.productId];
    } else {
      if (patch.amount > 0) dayObj[patch.productId] = patch.amount;
      else delete dayObj[patch.productId];
    }
    merged[patch.dateIso] = dayObj;
  }

  return merged;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Owner Google Auth (single owner account = lyssarcey@gmail.com)
  const [ownerUser, setOwnerUser] = useState<User | null>(null);

  // Delegated session user (no Google account required)
  const [activeSession, setActiveSession] = useState<ActiveSessionAuth | null>(null);

  // Owner inspecting a session's live shared store
  const [inspectedSession, setInspectedSession] = useState<OwnerSessionRecord | null>(null);
  const [ownerSessions, setOwnerSessions] = useState<OwnerSessionRecord[]>([]);
  const [ownerStoresCache, setOwnerStoresCache] = useState<Store[]>([]);

  const [loadingData, setLoadingData] = useState(false);
  const [data, setData] = useState<AlimentationData>(() => createEmptyData());
  const [activeStoreId, setActiveStoreId] = useState<string>('');
  const [sharedOwnerId, setSharedOwnerId] = useState<string>('');
  const [sharedCanManageProducts, setSharedCanManageProducts] = useState<boolean>(false);
  const [sharedCanManageStores, setSharedCanManageStores] = useState<boolean>(false);
  const [sharedOwnerWhatsApp, setSharedOwnerWhatsApp] = useState<string>('');
  const [ownerWhatsApp, setOwnerWhatsApp] = useState<string>('');
  const [sharedValidFrom, setSharedValidFrom] = useState<string | undefined>(undefined);
  const [sharedValidUntil, setSharedValidUntil] = useState<string | undefined>(undefined);
  const [notifPerm, setNotifPerm] = useState(() => getBrowserNotificationPermission());

  const [activeTab, setActiveTab] = useState<AppTab>('daily');
  const [dateIso, setDateIso] = useState<string>(() => todayIso());
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [savedLabel, setSavedLabel] = useState<string>('Synchronisation en direct');
  const [toast, setToast] = useState<string | null>(null);
  const [addStoreOpen, setAddStoreOpen] = useState(false);
  const [quickStoreName, setQuickStoreName] = useState('');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [sessionsOverlayOpen, setSessionsOverlayOpen] = useState(false);
  const [localImportCandidate, setLocalImportCandidate] = useState<AlimentationData | null>(null);
  const [importingLocal, setImportingLocal] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const saleTimersRef = useRef<Record<string, number>>({});
  const pendingPatchesRef = useRef<Record<string, PendingSalePatch>>({});
  const storeNameTimersRef = useRef<Record<string, number>>({});
  const pendingStoreNamesRef = useRef<
    Record<string, {mode: 'owner' | 'shared'; ownerId: string; accessHash?: string; name: string}>
  >({});
  const storeProductsTimersRef = useRef<Record<string, number>>({});
  const pendingStoreProductsRef = useRef<
    Record<
      string,
      {mode: 'owner' | 'shared'; ownerId: string; accessHash?: string; products: Product[]}
    >
  >({});
  const storeProfitTimersRef = useRef<Record<string, number>>({});
  const pendingStoreProfitRef = useRef<
    Record<
      string,
      {
        mode: 'owner' | 'shared';
        ownerId: string;
        accessHash?: string;
        profitProductId?: string;
        profitPercent?: number;
      }
    >
  >({});
  const createdDefaultRef = useRef<string | null>(null);

  const isOwner = useMemo(() => isOwnerAdmin(ownerUser), [ownerUser]);
  const isOwnerInspectingSession = Boolean(isOwner && inspectedSession);
  const isSharedMode = Boolean(isOwnerInspectingSession || (!ownerUser && activeSession));

  const activeSharedHash = useMemo(() => {
    if (isOwnerInspectingSession && inspectedSession) return inspectedSession.accessHash;
    if (!ownerUser && activeSession) return activeSession.accessHash;
    return '';
  }, [isOwnerInspectingSession, inspectedSession, ownerUser, activeSession]);

  const canManageActiveProducts = isOwner || sharedCanManageProducts;
  const canManageActiveStores = isOwner || sharedCanManageStores;

  const canEditStructure = useMemo(() => {
    if (isOwner) return true;
    return Boolean(sharedCanManageProducts || sharedCanManageStores);
  }, [isOwner, sharedCanManageProducts, sharedCanManageStores]);

  const canAddMultipleStores = Boolean(isOwner || (isSharedMode && sharedCanManageStores));

  const navTabs = useMemo<
    Array<{id: AppTab; label: string; shortLabel: string; icon: ComponentType<{className?: string}>}>
  >(() => {
    if (isOwner) {
      return [TAB_DAILY, TAB_WEEKLY, TAB_PROFITS, TAB_STATS, TAB_MANAGE, TAB_BACKUP];
    }
    const base = [TAB_DAILY, TAB_WEEKLY, TAB_PROFITS, TAB_STATS];
    if (sharedCanManageProducts || sharedCanManageStores) base.push(TAB_MANAGE);
    return base;
  }, [isOwner, sharedCanManageProducts, sharedCanManageStores]);

  useEffect(() => {
    if (!navTabs.some((t) => t.id === activeTab)) {
      setActiveTab('daily');
    }
  }, [navTabs, activeTab]);

  useEffect(() => {
    if (!sessionsOverlayOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [sessionsOverlayOpen]);

  const activeStore = useMemo(
    () => data.stores.find((s) => s.id === activeStoreId) ?? data.stores[0],
    [data.stores, activeStoreId]
  );

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((curr) => (curr === message ? null : curr)), 2400);
  }, []);

  const markSaved = useCallback((fromOfflineQueue = false) => {
    if (fromOfflineQueue || !navigator.onLine) {
      setSavedLabel('En attente de réseau — envoi automatique dès reconnexion');
      return;
    }
    const time = new Date().toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'});
    setSavedLabel(`Synchronisé en direct · ${time}`);
  }, []);

  const reportSyncFailure = useCallback((err: unknown) => {
    if (isOfflineFirestoreError(err)) {
      setSavedLabel('Hors ligne — enregistré localement, sync auto dès reconnexion');
      return;
    }
    console.error(err);
    setSyncError('Synchronisation interrompue. Vos données restent enregistrées sur cet appareil.');
    window.setTimeout(() => setSyncError(null), 5000);
  }, []);

  const flushAllPendingWrites = useCallback(async () => {
    const saleKeys = Object.keys(pendingPatchesRef.current);
    const nameKeys = Object.keys(pendingStoreNamesRef.current);
    const prodKeys = Object.keys(pendingStoreProductsRef.current);
    const profitKeys = Object.keys(pendingStoreProfitRef.current);

    if (
      saleKeys.length === 0 &&
      nameKeys.length === 0 &&
      prodKeys.length === 0 &&
      profitKeys.length === 0
    ) {
      return;
    }

    const tasks: Array<Promise<void>> = [];

    for (const key of saleKeys) {
      const timer = saleTimersRef.current[key];
      if (timer) window.clearTimeout(timer);
      delete saleTimersRef.current[key];
      const patch = pendingPatchesRef.current[key];
      delete pendingPatchesRef.current[key];
      if (patch) {
        if (patch.mode === 'shared') {
          const isExtra = patch.accessHash && patch.storeOrHash !== patch.accessHash;
          tasks.push(
            isExtra && patch.accessHash
              ? patchSharedExtraSaleEntryDoc(
                  patch.ownerId,
                  patch.accessHash,
                  patch.storeOrHash,
                  patch.dateIso,
                  patch.productId,
                  patch.componentId,
                  patch.amount
                )
              : patchSharedSaleEntryDoc(
                  patch.ownerId,
                  patch.storeOrHash,
                  patch.dateIso,
                  patch.productId,
                  patch.componentId,
                  patch.amount
                )
          );
        } else {
          tasks.push(
            patchSaleEntryDoc(
              patch.ownerId,
              patch.storeOrHash,
              patch.dateIso,
              patch.productId,
              patch.componentId,
              patch.amount
            )
          );
        }
      }
    }

    for (const key of nameKeys) {
      const timer = storeNameTimersRef.current[key];
      if (timer) window.clearTimeout(timer);
      delete storeNameTimersRef.current[key];
      const item = pendingStoreNamesRef.current[key];
      delete pendingStoreNamesRef.current[key];
      if (item) {
        if (item.mode === 'shared') {
          const isExtra = item.accessHash && key !== item.accessHash;
          tasks.push(
            isExtra && item.accessHash
              ? updateSharedExtraStoreNameDoc(item.accessHash, key, item.name)
              : updateSharedStoreNameDoc(key, item.name)
          );
        } else {
          tasks.push(updateStoreNameDoc(item.ownerId, key, item.name));
        }
      }
    }

    for (const key of prodKeys) {
      const timer = storeProductsTimersRef.current[key];
      if (timer) window.clearTimeout(timer);
      delete storeProductsTimersRef.current[key];
      const item = pendingStoreProductsRef.current[key];
      delete pendingStoreProductsRef.current[key];
      if (item) {
        if (item.mode === 'shared') {
          const isExtra = item.accessHash && key !== item.accessHash;
          tasks.push(
            isExtra && item.accessHash
              ? updateSharedExtraStoreProductsDoc(item.accessHash, key, item.products)
              : updateSharedStoreProductsDoc(key, item.products)
          );
        } else {
          tasks.push(updateStoreProductsDoc(item.ownerId, key, item.products));
        }
      }
    }

    for (const key of profitKeys) {
      const timer = storeProfitTimersRef.current[key];
      if (timer) window.clearTimeout(timer);
      delete storeProfitTimersRef.current[key];
      const item = pendingStoreProfitRef.current[key];
      delete pendingStoreProfitRef.current[key];
      if (item) {
        const patch: {profitProductId?: string; profitPercent?: number} = {};
        if (item.profitProductId !== undefined) patch.profitProductId = item.profitProductId;
        if (item.profitPercent !== undefined) patch.profitPercent = item.profitPercent;
        if (patch.profitProductId !== undefined || patch.profitPercent !== undefined) {
          if (item.mode === 'shared') {
            const isExtra = item.accessHash && key !== item.accessHash;
            tasks.push(
              isExtra && item.accessHash
                ? updateSharedExtraStoreProfitSettingsDoc(item.accessHash, key, patch)
                : updateSharedStoreProfitSettingsDoc(key, patch)
            );
          } else {
            tasks.push(updateStoreProfitSettingsDoc(item.ownerId, key, patch));
          }
        }
      }
    }

    if (tasks.length > 0) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        // Firestore queues writes in IndexedDB immediately; don't await server ack offline
        for (const t of tasks) {
          void t.catch(() => {});
        }
        markSaved(true);
        return;
      }
      await Promise.all(tasks);
      markSaved();
    }
  }, [markSaved]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void flushAllPendingWrites().catch(reportSyncFailure);
      }
    };
    const onPageHide = () => {
      void flushAllPendingWrites().catch(() => {});
    };
    const onOnline = () => {
      void flushAllPendingWrites().catch(reportSyncFailure);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('online', onOnline);
    };
  }, [flushAllPendingWrites, reportSyncFailure]);

  // 1. Auth boot: check Google Owner account first; otherwise restore saved session pointer
  useEffect(() => {
    let cancelled = false;
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      if (currentUser) {
        if (!isOwnerAdmin(currentUser)) {
          await signOut(auth).catch(() => {});
          if (cancelled) return;
          setOwnerUser(null);
          setActiveSession(null);
          setAuthNotice(
            'Cet accès Google est réservé au propriétaire. Utilisez votre numéro de session et votre clé de sécurité pour entrer.'
          );
          setAuthReady(true);
          setLoadingData(false);
          return;
        }

        // Owner signed in cleanly — hydrate immediately from localStorage for instant offline launch
        clearActiveSessionPointer();
        setActiveSession(null);
        setAuthNotice(null);
        setOwnerUser(currentUser);
        const localOwnerData = loadData();
        if (localOwnerData && localOwnerData.stores.length > 0) {
          setData(localOwnerData);
          setActiveStoreId((curr) =>
            curr && localOwnerData.stores.some((s) => s.id === curr)
              ? curr
              : localOwnerData.stores[0].id
          );
          setLoadingData(false);
        } else {
          setLoadingData(true);
        }
        setAuthReady(true);
        void ensureUserProfile(currentUser).catch((err) => {
          if (!isOfflineFirestoreError(err)) reportSyncFailure(err);
        });
        return;
      }

      // No Google owner signed in: check if a delegated session is saved locally
      setOwnerUser(null);
      setInspectedSession(null);
      setOwnerSessions([]);
      createdDefaultRef.current = null;

      const saved = loadActiveSessionPointer();
      if (saved) {
        const cached = loadSharedSessionCache(saved.accessHash);
        if (cached) {
          // Instant offline-first boot using cached session snapshot
          setActiveSession(cached.auth);
          setSharedOwnerId(cached.ownerId);
          setSharedCanManageProducts(Boolean(cached.auth.canManageProducts));
          setSharedCanManageStores(Boolean(cached.auth.canManageStores));
          setSharedOwnerWhatsApp(cached.auth.ownerWhatsApp ?? '');
          setSharedValidFrom(cached.auth.validFrom);
          setSharedValidUntil(cached.auth.validUntil);
          setData({
            version: 1,
            settings: cached.settings,
            stores: [cached.store],
          });
          setActiveStoreId(cached.store.id);
          setLoadingData(false);
          setAuthReady(true);
        } else {
          setLoadingData(true);
        }

        const result = await verifySessionStatusByHash(saved.accessHash);
        if (cancelled) return;
        if (result.status === 'active') {
          setActiveSession(result.auth);
          setSharedCanManageProducts(Boolean(result.auth.canManageProducts));
          setSharedCanManageStores(Boolean(result.auth.canManageStores));
          setSharedOwnerWhatsApp(result.auth.ownerWhatsApp ?? '');
          setSharedValidFrom(result.auth.validFrom);
          setSharedValidUntil(result.auth.validUntil);
          setAuthReady(true);
          return;
        }
        if (result.status === 'offline') {
          if (cached) {
            markSaved(true);
            setAuthReady(true);
            return;
          }
          // No cache yet and offline: stay on login screen with clear message
          setAuthNotice('Connectez-vous une première fois à internet pour charger cette session hors ligne.');
          setLoadingData(false);
          setAuthReady(true);
          return;
        }
        // Explicitly revoked by owner
        clearActiveSessionPointer();
        clearSharedSessionCache(saved.accessHash);
        setActiveSession(null);
        setData(createEmptyData());
        setAuthNotice('Votre session a été désactivée ou modifiée par le propriétaire.');
      } else {
        setActiveSession(null);
      }
      setLoadingData(false);
      setAuthReady(true);
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [reportSyncFailure]);

  // 2. Owner sessions registry listener
  useEffect(() => {
    if (!ownerUser || !isOwner) {
      setOwnerSessions([]);
      return;
    }
    const unsub = subscribeOwnerSessions(ownerUser.uid, setOwnerSessions, reportSyncFailure);
    return () => unsub();
  }, [ownerUser, isOwner, reportSyncFailure]);

  // 3. Keep ownerStoresCache updated so "Copier depuis une boutique" works cleanly in SessionsView
  useEffect(() => {
    if (!ownerUser || !isOwner) {
      setOwnerStoresCache([]);
      return;
    }
    const unsub = subscribeStores(
      ownerUser.uid,
      (remoteStores) => {
        setOwnerStoresCache(remoteStores.map((rs) => ({...rs, sales: {}})));
      },
      reportSyncFailure
    );
    return () => unsub();
  }, [ownerUser, isOwner, reportSyncFailure]);

  // 4A. Owner personal mode: profile + stores + active store dailySales
  useEffect(() => {
    if (!ownerUser || !isOwner || isOwnerInspectingSession) return;
    setLoadingData(true);
    setSharedOwnerId('');
    setSharedCanManageProducts(true);
    setSharedCanManageStores(true);

    const ownerUid = ownerUser.uid;
    const unsubProfile = subscribeUserProfile(
      ownerUid,
      (settings) => {
        setData((prev) => {
          if (
            prev.settings.weekStart === settings.weekStart &&
            prev.settings.weekEnd === settings.weekEnd
          ) {
            return prev;
          }
          return {...prev, settings};
        });
      },
      reportSyncFailure,
      (wa) => setOwnerWhatsApp(wa)
    );

    const unsubStores = subscribeStores(
      ownerUid,
      (remoteStores, fromCache) => {
        if (remoteStores.length === 0) {
          if (!fromCache && createdDefaultRef.current !== ownerUid) {
            createdDefaultRef.current = ownerUid;
            void ensureInitialStore(ownerUid)
              .then((initial) => {
                setActiveStoreId(initial.id);
                const localExisting = loadData();
                if (countRecordedDays(localExisting) > 0) {
                  setLocalImportCandidate(localExisting);
                }
              })
              .catch(reportSyncFailure)
              .finally(() => setLoadingData(false));
          } else {
            setData((prev) => ({...prev, stores: []}));
            setActiveStoreId('');
            setLoadingData(false);
          }
          return;
        }

        setData((prev) => {
          const prevById = new Map(prev.stores.map((s) => [s.id, s]));
          const nextStores = remoteStores.map((rs) => {
            const existing = prevById.get(rs.id);
            const nameItem = pendingStoreNamesRef.current[rs.id];
            const productsItem = pendingStoreProductsRef.current[rs.id];
            const profitItem = pendingStoreProfitRef.current[rs.id];
            return {
              id: rs.id,
              name: nameItem && nameItem.mode === 'owner' ? nameItem.name : rs.name,
              products:
                productsItem && productsItem.mode === 'owner' ? productsItem.products : rs.products,
              profitProductId:
                profitItem &&
                profitItem.mode === 'owner' &&
                profitItem.profitProductId !== undefined
                  ? profitItem.profitProductId
                  : rs.profitProductId,
              profitPercent:
                profitItem && profitItem.mode === 'owner' && profitItem.profitPercent !== undefined
                  ? profitItem.profitPercent
                  : rs.profitPercent,
              sales: existing?.sales ?? {},
            };
          });
          return {...prev, stores: nextStores};
        });

        setActiveStoreId((curr) =>
          curr && remoteStores.some((s) => s.id === curr) ? curr : remoteStores[0].id
        );
        setLoadingData(false);
      },
      reportSyncFailure
    );

    return () => {
      unsubProfile();
      unsubStores();
    };
  }, [ownerUser, isOwner, isOwnerInspectingSession, reportSyncFailure]);

  useEffect(() => {
    if (!ownerUser || !isOwner || isOwnerInspectingSession || !activeStoreId) return;
    const ownerUid = ownerUser.uid;
    const storeIdCurrent = activeStoreId;

    const unsubSales = subscribeStoreSales(
      ownerUid,
      storeIdCurrent,
      (remoteSales, hasPendingWrites, fromCache) => {
        setData((prev) => ({
          ...prev,
          stores: prev.stores.map((s) =>
            s.id === storeIdCurrent
              ? {
                  ...s,
                  sales: mergePendingSales(
                    remoteSales,
                    'owner',
                    storeIdCurrent,
                    pendingPatchesRef.current
                  ),
                }
              : s
          ),
        }));

        if (hasPendingWrites || (fromCache && !navigator.onLine)) markSaved(true);
        else markSaved(false);
      },
      reportSyncFailure
    );

    return () => unsubSales();
  }, [ownerUser, isOwner, isOwnerInspectingSession, activeStoreId, markSaved, reportSyncFailure]);

  // 4B. Shared session mode (either delegated user OR owner inspecting a session)
  useEffect(() => {
    if (!isSharedMode || !activeSharedHash) return;
    const hash = activeSharedHash;
    const cached = !isOwnerInspectingSession ? loadSharedSessionCache(hash) : null;
    if (cached) {
      setSharedOwnerId(cached.ownerId);
      setSharedCanManageProducts(Boolean(cached.auth.canManageProducts));
      setSharedCanManageStores(Boolean(cached.auth.canManageStores));
      setSharedOwnerWhatsApp(cached.auth.ownerWhatsApp ?? '');
      setSharedValidFrom(cached.auth.validFrom);
      setSharedValidUntil(cached.auth.validUntil);
      setActiveStoreId((curr) => curr || hash);
      setLoadingData(false);
    } else {
      setLoadingData(true);
    }
    setLocalImportCandidate(null);

    const handleRevoked = () => {
      if (isOwnerInspectingSession) {
        setInspectedSession(null);
        setActiveTab('daily');
        setSessionsOverlayOpen(true);
        showToast('Cette session a été désactivée ou supprimée');
      } else {
        clearActiveSessionPointer();
        clearSharedSessionCache(hash);
        setActiveSession(null);
        setData(createEmptyData());
        setAuthNotice('Votre session a été désactivée ou modifiée par le propriétaire.');
      }
      setLoadingData(false);
    };

    const unsubStore = subscribeSharedStore(
      hash,
      (remote) => {
        setSharedOwnerId(remote.ownerId);
        setSharedCanManageProducts(Boolean(remote.canManageProducts));
        setSharedCanManageStores(Boolean(remote.canManageStores));
        setSharedOwnerWhatsApp(remote.ownerWhatsApp ?? '');
        setSharedValidFrom(remote.validFrom);
        setSharedValidUntil(remote.validUntil);
        setActiveStoreId((curr) => curr || hash);
        setData((prev) => {
          const existing = prev.stores.find((s) => s.id === hash);
          const extraStores = prev.stores.filter((s) => s.id !== hash);
          const nameItem = pendingStoreNamesRef.current[hash];
          const productsItem = pendingStoreProductsRef.current[hash];
          const profitItem = pendingStoreProfitRef.current[hash];
          return {
            version: 1,
            settings: {weekStart: remote.weekStart, weekEnd: remote.weekEnd},
            stores: [
              {
                id: hash,
                name: nameItem && nameItem.mode === 'shared' ? nameItem.name : remote.name,
                products:
                  productsItem && productsItem.mode === 'shared'
                    ? productsItem.products
                    : remote.products,
                profitProductId:
                  profitItem &&
                  profitItem.mode === 'shared' &&
                  profitItem.profitProductId !== undefined
                    ? profitItem.profitProductId
                    : remote.profitProductId,
                profitPercent:
                  profitItem &&
                  profitItem.mode === 'shared' &&
                  profitItem.profitPercent !== undefined
                    ? profitItem.profitPercent
                    : remote.profitPercent,
                sales: existing?.sales ?? {},
              },
              ...extraStores,
            ],
          };
        });
        setLoadingData(false);
      },
      handleRevoked,
      reportSyncFailure
    );

    const unsubSales = subscribeSharedStoreSales(
      hash,
      (remoteSales, hasPendingWrites, fromCache) => {
        setData((prev) => ({
          ...prev,
          stores: prev.stores.map((s) =>
            s.id === hash
              ? {
                  ...s,
                  sales: mergePendingSales(
                    remoteSales,
                    'shared',
                    hash,
                    pendingPatchesRef.current
                  ),
                }
              : s
          ),
        }));

        if (hasPendingWrites || (fromCache && !navigator.onLine)) markSaved(true);
        else markSaved(false);
      },
      reportSyncFailure
    );

    return () => {
      unsubStore();
      unsubSales();
    };
  }, [isSharedMode, activeSharedHash, isOwnerInspectingSession, markSaved, reportSyncFailure, showToast]);

  // 4C. Extra stores inside an authorized shared session
  useEffect(() => {
    if (!isSharedMode || !activeSharedHash || !sharedOwnerId) return;
    const hash = activeSharedHash;
    const unsubExtras = subscribeSharedExtraStores(
      hash,
      sharedOwnerId,
      (remoteExtras) => {
        setData((prev) => {
          const primary = prev.stores.find((s) => s.id === hash);
          const prevById = new Map(prev.stores.map((s) => [s.id, s]));
          const mergedExtras: Store[] = remoteExtras.map((rs) => {
            const existing = prevById.get(rs.id);
            const nameItem = pendingStoreNamesRef.current[rs.id];
            const productsItem = pendingStoreProductsRef.current[rs.id];
            const profitItem = pendingStoreProfitRef.current[rs.id];
            return {
              id: rs.id,
              name: nameItem && nameItem.mode === 'shared' ? nameItem.name : rs.name,
              products:
                productsItem && productsItem.mode === 'shared' ? productsItem.products : rs.products,
              profitProductId:
                profitItem &&
                profitItem.mode === 'shared' &&
                profitItem.profitProductId !== undefined
                  ? profitItem.profitProductId
                  : rs.profitProductId,
              profitPercent:
                profitItem &&
                profitItem.mode === 'shared' &&
                profitItem.profitPercent !== undefined
                  ? profitItem.profitPercent
                  : rs.profitPercent,
              sales: existing?.sales ?? {},
            };
          });
          const nextStores = primary ? [primary, ...mergedExtras] : mergedExtras;
          return {...prev, stores: nextStores};
        });
        setActiveStoreId((curr) =>
          curr && (curr === hash || remoteExtras.some((rs) => rs.id === curr)) ? curr : hash
        );
      },
      reportSyncFailure
    );
    return () => unsubExtras();
  }, [isSharedMode, activeSharedHash, sharedOwnerId, reportSyncFailure]);

  // 4D. Daily sales listener for currently selected extra store in shared session mode
  useEffect(() => {
    if (!isSharedMode || !activeSharedHash || !activeStoreId || activeStoreId === activeSharedHash) {
      return;
    }
    const hash = activeSharedHash;
    const storeIdCurrent = activeStoreId;
    const unsubSales = subscribeSharedExtraStoreSales(
      hash,
      storeIdCurrent,
      (remoteSales, hasPendingWrites, fromCache) => {
        setData((prev) => ({
          ...prev,
          stores: prev.stores.map((s) =>
            s.id === storeIdCurrent
              ? {
                  ...s,
                  sales: mergePendingSales(
                    remoteSales,
                    'shared',
                    storeIdCurrent,
                    pendingPatchesRef.current
                  ),
                }
              : s
          ),
        }));
        if (hasPendingWrites || (fromCache && !navigator.onLine)) markSaved(true);
        else markSaved(false);
      },
      reportSyncFailure
    );
    return () => unsubSales();
  }, [isSharedMode, activeSharedHash, activeStoreId, markSaved, reportSyncFailure]);

  // Mirror localStorage for BOTH owner's personal stores AND delegated shared session
  useEffect(() => {
    if (ownerUser && !isOwnerInspectingSession && !loadingData && data.stores.length > 0) {
      saveData(data);
    }
    if (!ownerUser && activeSession && sharedOwnerId && data.stores.length > 0) {
      const store = data.stores.find((s) => s.id === activeSession.accessHash) ?? data.stores[0];
      if (store) {
        saveSharedSessionCache(activeSession.accessHash, {
          auth: {
            ...activeSession,
            storeName: store.name,
            canManageProducts: sharedCanManageProducts,
            canManageStores: sharedCanManageStores,
            ...(sharedOwnerWhatsApp ? {ownerWhatsApp: sharedOwnerWhatsApp} : {}),
            weekStart: data.settings.weekStart,
            weekEnd: data.settings.weekEnd,
            ...(sharedValidFrom ? {validFrom: sharedValidFrom} : {}),
            ...(sharedValidUntil ? {validUntil: sharedValidUntil} : {}),
          },
          ownerId: sharedOwnerId,
          store,
          settings: data.settings,
          savedAt: new Date().toISOString(),
        });
      }
    }
  }, [
    data,
    ownerUser,
    isOwnerInspectingSession,
    loadingData,
    activeSession,
    sharedOwnerId,
    sharedCanManageProducts,
    sharedCanManageStores,
    sharedOwnerWhatsApp,
    sharedValidFrom,
    sharedValidUntil,
  ]);

  const sharedValidityInfo = useMemo(
    () => getSessionValidityInfo(sharedValidFrom, sharedValidUntil),
    [sharedValidFrom, sharedValidUntil]
  );

  const ownerAlertSessions = useMemo(
    () =>
      ownerSessions.filter((s) => {
        const info = getSessionValidityInfo(s.validFrom, s.validUntil);
        return info.isExpiringSoon || info.state === 'expired';
      }),
    [ownerSessions]
  );

  // Send 7-day expiry notifications (once per day) for delegated session user
  useEffect(() => {
    if (ownerUser || !activeSession) return;
    if (!sharedValidityInfo.isExpiringSoon && sharedValidityInfo.state !== 'expired') return;
    const dedupeKey = `session_${activeSession.accessHash}`;
    if (hasNotifiedToday(dedupeKey)) return;
    markNotifiedToday(dedupeKey);

    const title =
      sharedValidityInfo.state === 'expired'
        ? 'Session expirée'
        : 'Fin de validité proche';
    const body =
      sharedValidityInfo.state === 'expired'
        ? `La période valide de « ${activeSession.label} » est arrivée à échéance.`
        : `La période valide de « ${activeSession.label} » se termine bientôt (${sharedValidityInfo.statusLabel}).`;

    tryShowBrowserNotification(title, body);
    showToast(`${title} — ${sharedValidityInfo.statusLabel}`);
  }, [ownerUser, activeSession, sharedValidityInfo, showToast]);

  // Send 7-day expiry notifications (once per day) for owner
  useEffect(() => {
    if (!isOwner || ownerAlertSessions.length === 0) return;
    const dedupeKey = `owner_${ownerUser?.uid ?? 'admin'}`;
    if (hasNotifiedToday(dedupeKey)) return;
    markNotifiedToday(dedupeKey);

    const count = ownerAlertSessions.length;
    const title =
      count === 1
        ? '1 session arrive à échéance'
        : `${count} sessions arrivent à échéance`;
    const body =
      count === 1
        ? `Vérifiez la session « ${ownerAlertSessions[0].label} » dans votre espace Sessions.`
        : 'Ouvrez votre espace Sessions pour vérifier les périodes de validité.';

    tryShowBrowserNotification(title, body);
    showToast(title);
  }, [isOwner, ownerUser, ownerAlertSessions, showToast]);

  const scheduleSalePatch = useCallback(
    (
      storeId: string,
      dayKey: string,
      productId: string,
      componentId: string | null,
      amount: number
    ) => {
      const mode: 'owner' | 'shared' = isSharedMode ? 'shared' : 'owner';
      const resolvedOwnerId = mode === 'shared' ? sharedOwnerId : ownerUser?.uid ?? '';
      if (!resolvedOwnerId) return;

      const patchKey = `${mode}::${storeId}::${dayKey}::${productId}::${componentId ?? ''}`;
      const existing = saleTimersRef.current[patchKey];
      if (existing) window.clearTimeout(existing);

      pendingPatchesRef.current[patchKey] = {
        mode,
        ownerId: resolvedOwnerId,
        accessHash: mode === 'shared' ? activeSharedHash : undefined,
        storeOrHash: storeId,
        dateIso: dayKey,
        productId,
        componentId,
        amount,
      };
      setSavedLabel('Enregistrement en cours…');

      saleTimersRef.current[patchKey] = window.setTimeout(() => {
        delete saleTimersRef.current[patchKey];
        const pending = pendingPatchesRef.current[patchKey];
        delete pendingPatchesRef.current[patchKey];
        if (!pending) return;

        const isExtra =
          pending.mode === 'shared' &&
          pending.accessHash &&
          pending.storeOrHash !== pending.accessHash;

        const promise =
          pending.mode === 'shared'
            ? isExtra && pending.accessHash
              ? patchSharedExtraSaleEntryDoc(
                  pending.ownerId,
                  pending.accessHash,
                  pending.storeOrHash,
                  pending.dateIso,
                  pending.productId,
                  pending.componentId,
                  pending.amount
                )
              : patchSharedSaleEntryDoc(
                  pending.ownerId,
                  pending.storeOrHash,
                  pending.dateIso,
                  pending.productId,
                  pending.componentId,
                  pending.amount
                )
            : patchSaleEntryDoc(
                pending.ownerId,
                pending.storeOrHash,
                pending.dateIso,
                pending.productId,
                pending.componentId,
                pending.amount
              );

        void promise.then(() => markSaved(false)).catch(reportSyncFailure);
      }, 650);
    },
    [isSharedMode, sharedOwnerId, activeSharedHash, ownerUser, markSaved, reportSyncFailure]
  );

  const scheduleStoreNameSync = useCallback(
    (storeId: string, name: string) => {
      const mode: 'owner' | 'shared' = isSharedMode ? 'shared' : 'owner';
      const resolvedOwnerId = mode === 'shared' ? sharedOwnerId : ownerUser?.uid ?? '';
      if (!resolvedOwnerId) return;

      const existing = storeNameTimersRef.current[storeId];
      if (existing) window.clearTimeout(existing);
      pendingStoreNamesRef.current[storeId] = {
        mode,
        ownerId: resolvedOwnerId,
        accessHash: mode === 'shared' ? activeSharedHash : undefined,
        name,
      };
      setSavedLabel('Enregistrement en cours…');

      storeNameTimersRef.current[storeId] = window.setTimeout(() => {
        delete storeNameTimersRef.current[storeId];
        const item = pendingStoreNamesRef.current[storeId];
        delete pendingStoreNamesRef.current[storeId];
        if (!item) return;

        const isExtra =
          item.mode === 'shared' && item.accessHash && storeId !== item.accessHash;

        const p =
          item.mode === 'shared'
            ? isExtra && item.accessHash
              ? updateSharedExtraStoreNameDoc(item.accessHash, storeId, item.name)
              : updateSharedStoreNameDoc(storeId, item.name)
            : updateStoreNameDoc(item.ownerId, storeId, item.name);

        void p.then(() => markSaved(false)).catch(reportSyncFailure);
      }, 700);
    },
    [isSharedMode, sharedOwnerId, activeSharedHash, ownerUser, markSaved, reportSyncFailure]
  );

  const scheduleStoreProductsSync = useCallback(
    (storeId: string, products: Product[]) => {
      const mode: 'owner' | 'shared' = isSharedMode ? 'shared' : 'owner';
      const resolvedOwnerId = mode === 'shared' ? sharedOwnerId : ownerUser?.uid ?? '';
      if (!resolvedOwnerId) return;

      const existing = storeProductsTimersRef.current[storeId];
      if (existing) window.clearTimeout(existing);
      pendingStoreProductsRef.current[storeId] = {
        mode,
        ownerId: resolvedOwnerId,
        accessHash: mode === 'shared' ? activeSharedHash : undefined,
        products,
      };
      setSavedLabel('Enregistrement en cours…');

      storeProductsTimersRef.current[storeId] = window.setTimeout(() => {
        delete storeProductsTimersRef.current[storeId];
        const item = pendingStoreProductsRef.current[storeId];
        delete pendingStoreProductsRef.current[storeId];
        if (!item) return;

        const isExtra =
          item.mode === 'shared' && item.accessHash && storeId !== item.accessHash;

        const p =
          item.mode === 'shared'
            ? isExtra && item.accessHash
              ? updateSharedExtraStoreProductsDoc(item.accessHash, storeId, item.products)
              : updateSharedStoreProductsDoc(storeId, item.products)
            : updateStoreProductsDoc(item.ownerId, storeId, item.products);

        void p.then(() => markSaved(false)).catch(reportSyncFailure);
      }, 700);
    },
    [isSharedMode, sharedOwnerId, activeSharedHash, ownerUser, markSaved, reportSyncFailure]
  );

  const scheduleStoreProfitSync = useCallback(
    (storeId: string, patch: {profitProductId?: string; profitPercent?: number}) => {
      const mode: 'owner' | 'shared' = isSharedMode ? 'shared' : 'owner';
      const resolvedOwnerId = mode === 'shared' ? sharedOwnerId : ownerUser?.uid ?? '';
      if (!resolvedOwnerId) return;

      const existing = storeProfitTimersRef.current[storeId];
      if (existing) window.clearTimeout(existing);
      const prevPending = pendingStoreProfitRef.current[storeId];
      pendingStoreProfitRef.current[storeId] = {
        mode,
        ownerId: resolvedOwnerId,
        accessHash: mode === 'shared' ? activeSharedHash : undefined,
        profitProductId:
          patch.profitProductId !== undefined
            ? patch.profitProductId
            : prevPending?.mode === mode
              ? prevPending.profitProductId
              : undefined,
        profitPercent:
          patch.profitPercent !== undefined
            ? patch.profitPercent
            : prevPending?.mode === mode
              ? prevPending.profitPercent
              : undefined,
      };
      setSavedLabel('Enregistrement en cours…');

      storeProfitTimersRef.current[storeId] = window.setTimeout(() => {
        delete storeProfitTimersRef.current[storeId];
        const item = pendingStoreProfitRef.current[storeId];
        delete pendingStoreProfitRef.current[storeId];
        if (!item) return;

        const outPatch: {profitProductId?: string; profitPercent?: number} = {};
        if (item.profitProductId !== undefined) outPatch.profitProductId = item.profitProductId;
        if (item.profitPercent !== undefined) outPatch.profitPercent = item.profitPercent;
        if (outPatch.profitProductId === undefined && outPatch.profitPercent === undefined) return;

        const isExtra =
          item.mode === 'shared' && item.accessHash && storeId !== item.accessHash;

        const p =
          item.mode === 'shared'
            ? isExtra && item.accessHash
              ? updateSharedExtraStoreProfitSettingsDoc(item.accessHash, storeId, outPatch)
              : updateSharedStoreProfitSettingsDoc(storeId, outPatch)
            : updateStoreProfitSettingsDoc(item.ownerId, storeId, outPatch);

        void p.then(() => markSaved(false)).catch(reportSyncFailure);
      }, 500);
    },
    [isSharedMode, sharedOwnerId, activeSharedHash, ownerUser, markSaved, reportSyncFailure]
  );

  const updateStoreById = (
    storeId: string,
    updater: (s: AlimentationData['stores'][number]) => AlimentationData['stores'][number]
  ) => {
    setData((prev) => ({
      ...prev,
      stores: prev.stores.map((s) => (s.id === storeId ? updater(s) : s)),
    }));
  };

  const handleSimpleChange = (productId: string, amount: number) => {
    if (!activeStore) return;
    const storeId = activeStore.id;
    const prevDay = activeStore.sales[dateIso] ?? {};
    const nextDay: DaySales = {...prevDay};
    if (amount > 0) nextDay[productId] = amount;
    else delete nextDay[productId];

    updateStoreById(storeId, (s) => ({
      ...s,
      sales: {...s.sales, [dateIso]: nextDay},
    }));
    scheduleSalePatch(storeId, dateIso, productId, null, amount);
  };

  const handleComponentChange = (productId: string, componentId: string, amount: number) => {
    if (!activeStore) return;
    const storeId = activeStore.id;
    const prevDay = activeStore.sales[dateIso] ?? {};
    const existing = prevDay[productId];
    const compMap =
      existing && typeof existing === 'object' ? {...existing} : ({} as Record<string, number>);
    if (amount > 0) compMap[componentId] = amount;
    else delete compMap[componentId];

    const nextDay: DaySales = {...prevDay};
    if (Object.keys(compMap).length > 0) nextDay[productId] = compMap;
    else delete nextDay[productId];

    updateStoreById(storeId, (s) => ({
      ...s,
      sales: {...s.sales, [dateIso]: nextDay},
    }));
    scheduleSalePatch(storeId, dateIso, productId, componentId, amount);
  };

  const handleForceSaveDay = () => {
    void flushAllPendingWrites()
      .then(() => {
        markSaved(false);
        showToast('Données synchronisées sur tous les appareils');
      })
      .catch(reportSyncFailure);
  };

  const handleClearDay = () => {
    if (!activeStore) return;
    const storeId = activeStore.id;
    const mode: 'owner' | 'shared' = isSharedMode ? 'shared' : 'owner';
    for (const key of Object.keys(pendingPatchesRef.current)) {
      const p = pendingPatchesRef.current[key];
      if (p && p.mode === mode && p.storeOrHash === storeId && p.dateIso === dateIso) {
        const t = saleTimersRef.current[key];
        if (t) window.clearTimeout(t);
        delete saleTimersRef.current[key];
        delete pendingPatchesRef.current[key];
      }
    }

    updateStoreById(storeId, (s) => {
      const nextSales = {...s.sales};
      delete nextSales[dateIso];
      return {...s, sales: nextSales};
    });

    const p =
      mode === 'shared'
        ? activeSharedHash && storeId !== activeSharedHash
          ? deleteSharedExtraDaySalesDoc(activeSharedHash, storeId, dateIso)
          : deleteSharedDaySalesDoc(storeId, dateIso)
        : ownerUser
          ? deleteDaySalesDoc(ownerUser.uid, storeId, dateIso)
          : null;

    if (p) {
      void p
        .then(() => {
          markSaved(false);
          showToast('Journée effacée');
        })
        .catch(reportSyncFailure);
    }
  };

  const handleAddStore = (name: string) => {
    if (!canAddMultipleStores) return;
    const newStore = createStore(name);
    if (isSharedMode) {
      if (!activeSharedHash || !sharedOwnerId) return;
      setData((prev) => ({...prev, stores: [...prev.stores, newStore]}));
      setActiveStoreId(newStore.id);
      void createSharedExtraStoreDoc(sharedOwnerId, activeSharedHash, newStore)
        .then(() => {
          markSaved(false);
          showToast(`Boutique « ${newStore.name} » créée`);
        })
        .catch(reportSyncFailure);
      return;
    }
    if (!ownerUser) return;
    setData((prev) => ({...prev, stores: [...prev.stores, newStore]}));
    setActiveStoreId(newStore.id);
    void createStoreDoc(ownerUser.uid, newStore)
      .then(() => {
        markSaved(false);
        showToast(`Boutique « ${newStore.name} » créée`);
      })
      .catch(reportSyncFailure);
  };

  const handleQuickAddStore = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickStoreName.trim();
    if (!trimmed) return;
    handleAddStore(trimmed);
    setQuickStoreName('');
    setAddStoreOpen(false);
  };

  const handleRenameStore = (storeId: string, name: string) => {
    if (!canManageActiveStores) return;
    updateStoreById(storeId, (s) => ({...s, name}));
    scheduleStoreNameSync(storeId, name);
  };

  const handleDeleteStore = (storeId: string) => {
    if (!canAddMultipleStores || data.stores.length < 2) return;
    if (isSharedMode) {
      if (!activeSharedHash || storeId === activeSharedHash) return;
      const remaining = data.stores.filter((s) => s.id !== storeId);
      setData((prev) => ({...prev, stores: remaining}));
      if (activeStoreId === storeId || !remaining.some((s) => s.id === activeStoreId)) {
        setActiveStoreId(remaining[0].id);
      }
      void deleteSharedExtraStoreDoc(activeSharedHash, storeId)
        .then(() => {
          markSaved(false);
          showToast('Boutique supprimée');
        })
        .catch(reportSyncFailure);
      return;
    }
    if (!ownerUser) return;
    const remaining = data.stores.filter((s) => s.id !== storeId);
    setData((prev) => ({...prev, stores: remaining}));
    if (activeStoreId === storeId || !remaining.some((s) => s.id === activeStoreId)) {
      setActiveStoreId(remaining[0].id);
    }
    void deleteStoreDoc(ownerUser.uid, storeId)
      .then(() => {
        markSaved(false);
        showToast('Boutique supprimée');
      })
      .catch(reportSyncFailure);
  };

  const handleAddSimpleProduct = (name: string) => {
    if (!activeStore || !canManageActiveProducts) return;
    const storeId = activeStore.id;
    const nextProducts: Product[] = [...activeStore.products, {id: uid(), name, type: 'simple'}];
    updateStoreById(storeId, (s) => ({...s, products: nextProducts}));
    const p = isSharedMode
      ? activeSharedHash && storeId !== activeSharedHash
        ? updateSharedExtraStoreProductsDoc(activeSharedHash, storeId, nextProducts)
        : updateSharedStoreProductsDoc(storeId, nextProducts)
      : ownerUser
        ? updateStoreProductsDoc(ownerUser.uid, storeId, nextProducts)
        : null;
    if (p) {
      void p
        .then(() => {
          markSaved(false);
          showToast('Article ajouté');
        })
        .catch(reportSyncFailure);
    }
  };

  const handleAddComposedProduct = (name: string, componentNames: string[]) => {
    if (!activeStore || !canManageActiveProducts) return;
    const storeId = activeStore.id;
    const nextProducts: Product[] = [
      ...activeStore.products,
      {
        id: uid(),
        name,
        type: 'composed',
        components: componentNames.map((cn) => ({id: uid(), name: cn})),
      },
    ];
    updateStoreById(storeId, (s) => ({...s, products: nextProducts}));
    const p = isSharedMode
      ? activeSharedHash && storeId !== activeSharedHash
        ? updateSharedExtraStoreProductsDoc(activeSharedHash, storeId, nextProducts)
        : updateSharedStoreProductsDoc(storeId, nextProducts)
      : ownerUser
        ? updateStoreProductsDoc(ownerUser.uid, storeId, nextProducts)
        : null;
    if (p) {
      void p
        .then(() => {
          markSaved(false);
          showToast('Article composé ajouté');
        })
        .catch(reportSyncFailure);
    }
  };

  const handleRenameProduct = (productId: string, name: string) => {
    if (!activeStore || !canManageActiveProducts) return;
    const storeId = activeStore.id;
    const nextProducts = activeStore.products.map((p) => (p.id === productId ? {...p, name} : p));
    updateStoreById(storeId, (s) => ({...s, products: nextProducts}));
    scheduleStoreProductsSync(storeId, nextProducts);
  };

  const handleDeleteProduct = (productId: string) => {
    if (!activeStore || !canManageActiveProducts) return;
    const storeId = activeStore.id;
    const nextProducts = activeStore.products.filter((p) => p.id !== productId);
    const affectedDates: string[] = [];
    const nextSales: typeof activeStore.sales = {};

    for (const [dKey, dayObj] of Object.entries(activeStore.sales)) {
      if (productId in dayObj) {
        const copy = {...dayObj};
        delete copy[productId];
        nextSales[dKey] = copy;
        affectedDates.push(dKey);
      } else {
        nextSales[dKey] = dayObj;
      }
    }

    updateStoreById(storeId, (s) => ({...s, products: nextProducts, sales: nextSales}));
    const tasks: Array<Promise<void>> = [];
    if (isSharedMode) {
      if (activeSharedHash && storeId !== activeSharedHash) {
        tasks.push(updateSharedExtraStoreProductsDoc(activeSharedHash, storeId, nextProducts));
        for (const dKey of affectedDates) {
          tasks.push(
            removeProductFromSharedExtraSaleDoc(activeSharedHash, storeId, dKey, productId, null)
          );
        }
      } else {
        tasks.push(updateSharedStoreProductsDoc(storeId, nextProducts));
        for (const dKey of affectedDates) {
          tasks.push(removeProductFromSharedSaleDoc(storeId, dKey, productId, null));
        }
      }
    } else if (ownerUser) {
      tasks.push(updateStoreProductsDoc(ownerUser.uid, storeId, nextProducts));
      for (const dKey of affectedDates) {
        tasks.push(removeProductFromSaleDoc(ownerUser.uid, storeId, dKey, productId, null));
      }
    }
    if (tasks.length > 0) {
      void Promise.all(tasks)
        .then(() => {
          markSaved(false);
          showToast('Article retiré');
        })
        .catch(reportSyncFailure);
    }
  };

  const handleAddComponent = (productId: string, componentName: string) => {
    if (!activeStore || !canManageActiveProducts) return;
    const storeId = activeStore.id;
    const nextProducts = activeStore.products.map((p) =>
      p.id === productId
        ? {...p, components: [...(p.components ?? []), {id: uid(), name: componentName}]}
        : p
    );
    updateStoreById(storeId, (s) => ({...s, products: nextProducts}));
    const p = isSharedMode
      ? activeSharedHash && storeId !== activeSharedHash
        ? updateSharedExtraStoreProductsDoc(activeSharedHash, storeId, nextProducts)
        : updateSharedStoreProductsDoc(storeId, nextProducts)
      : ownerUser
        ? updateStoreProductsDoc(ownerUser.uid, storeId, nextProducts)
        : null;
    if (p) {
      void p.then(() => markSaved(false)).catch(reportSyncFailure);
    }
  };

  const handleRenameComponent = (productId: string, componentId: string, name: string) => {
    if (!activeStore || !canManageActiveProducts) return;
    const storeId = activeStore.id;
    const nextProducts = activeStore.products.map((p) =>
      p.id === productId
        ? {
            ...p,
            components: (p.components ?? []).map((c) => (c.id === componentId ? {...c, name} : c)),
          }
        : p
    );
    updateStoreById(storeId, (s) => ({...s, products: nextProducts}));
    scheduleStoreProductsSync(storeId, nextProducts);
  };

  const handleDeleteComponent = (productId: string, componentId: string) => {
    if (!activeStore || !canManageActiveProducts) return;
    const storeId = activeStore.id;
    const nextProducts = activeStore.products.map((p) =>
      p.id === productId
        ? {...p, components: (p.components ?? []).filter((c) => c.id !== componentId)}
        : p
    );
    const affectedDates: string[] = [];
    const nextSales: typeof activeStore.sales = {};

    for (const [dKey, dayObj] of Object.entries(activeStore.sales)) {
      const prodEntry = dayObj[productId];
      if (prodEntry && typeof prodEntry === 'object' && componentId in prodEntry) {
        const copyEntry = {...prodEntry};
        delete copyEntry[componentId];
        const nextDay: DaySales = {...dayObj};
        if (Object.keys(copyEntry).length > 0) nextDay[productId] = copyEntry;
        else delete nextDay[productId];
        nextSales[dKey] = nextDay;
        affectedDates.push(dKey);
      } else {
        nextSales[dKey] = dayObj;
      }
    }

    updateStoreById(storeId, (s) => ({...s, products: nextProducts, sales: nextSales}));
    const tasks: Array<Promise<void>> = [];
    if (isSharedMode) {
      if (activeSharedHash && storeId !== activeSharedHash) {
        tasks.push(updateSharedExtraStoreProductsDoc(activeSharedHash, storeId, nextProducts));
        for (const dKey of affectedDates) {
          tasks.push(
            removeProductFromSharedExtraSaleDoc(
              activeSharedHash,
              storeId,
              dKey,
              productId,
              componentId
            )
          );
        }
      } else {
        tasks.push(updateSharedStoreProductsDoc(storeId, nextProducts));
        for (const dKey of affectedDates) {
          tasks.push(removeProductFromSharedSaleDoc(storeId, dKey, productId, componentId));
        }
      }
    } else if (ownerUser) {
      tasks.push(updateStoreProductsDoc(ownerUser.uid, storeId, nextProducts));
      for (const dKey of affectedDates) {
        tasks.push(removeProductFromSaleDoc(ownerUser.uid, storeId, dKey, productId, componentId));
      }
    }
    if (tasks.length > 0) {
      void Promise.all(tasks).then(() => markSaved(false)).catch(reportSyncFailure);
    }
  };

  const handleDetachComponent = (productId: string, componentId: string) => {
    if (!activeStore || !canManageActiveProducts) return;
    const storeId = activeStore.id;
    const parentProduct = activeStore.products.find((p) => p.id === productId);
    const comp = parentProduct?.components?.find((c) => c.id === componentId);
    if (!parentProduct || !comp) return;

    const mode: 'owner' | 'shared' = isSharedMode ? 'shared' : 'owner';
    const resolvedOwnerId = mode === 'shared' ? sharedOwnerId : ownerUser?.uid ?? '';

    // Flush/clear any queued debounced patches for the detached component so they can't resurrect it
    for (const key of Object.keys(pendingPatchesRef.current)) {
      const pending = pendingPatchesRef.current[key];
      if (
        pending &&
        pending.mode === mode &&
        pending.storeOrHash === storeId &&
        pending.productId === productId &&
        pending.componentId === componentId
      ) {
        const timer = saleTimersRef.current[key];
        if (timer) window.clearTimeout(timer);
        delete saleTimersRef.current[key];
        delete pendingPatchesRef.current[key];
      }
    }

    const newProductId = uid();
    const newSimpleProduct: Product = {
      id: newProductId,
      name: comp.name.trim() || 'Article',
      type: 'simple',
    };

    const nextProducts: Product[] = [];
    for (const p of activeStore.products) {
      if (p.id === productId) {
        nextProducts.push({
          ...p,
          components: (p.components ?? []).filter((c) => c.id !== componentId),
        });
        nextProducts.push(newSimpleProduct);
      } else {
        nextProducts.push(p);
      }
    }

    const migratedDates: Array<{dateIso: string; amount: number; removeParent: boolean}> = [];
    const nextSales: typeof activeStore.sales = {};

    for (const [dKey, dayObj] of Object.entries(activeStore.sales)) {
      const prodEntry = dayObj[productId];
      if (prodEntry && typeof prodEntry === 'object' && componentId in prodEntry) {
        const rawVal = Number(prodEntry[componentId]);
        const amount = Number.isFinite(rawVal) && rawVal > 0 ? Math.round(rawVal) : 0;
        const copyEntry = {...prodEntry};
        delete copyEntry[componentId];
        const nextDay: DaySales = {...dayObj};
        const parentEmpty = Object.keys(copyEntry).length === 0;
        if (parentEmpty) delete nextDay[productId];
        else nextDay[productId] = copyEntry;
        if (amount > 0) {
          nextDay[newProductId] = amount;
        }
        nextSales[dKey] = nextDay;
        migratedDates.push({dateIso: dKey, amount, removeParent: parentEmpty});
      } else {
        nextSales[dKey] = dayObj;
      }
    }

    updateStoreById(storeId, (s) => ({...s, products: nextProducts, sales: nextSales}));

    const isExtra = mode === 'shared' && Boolean(activeSharedHash) && storeId !== activeSharedHash;

    const persist = async () => {
      if (mode === 'shared') {
        if (isExtra && activeSharedHash) {
          await updateSharedExtraStoreProductsDoc(activeSharedHash, storeId, nextProducts);
          for (const item of migratedDates) {
            if (item.amount > 0 && resolvedOwnerId) {
              await patchSharedExtraSaleEntryDoc(
                resolvedOwnerId,
                activeSharedHash,
                storeId,
                item.dateIso,
                newProductId,
                null,
                item.amount
              );
            }
            await removeProductFromSharedExtraSaleDoc(
              activeSharedHash,
              storeId,
              item.dateIso,
              productId,
              item.removeParent ? null : componentId
            );
          }
        } else {
          await updateSharedStoreProductsDoc(storeId, nextProducts);
          for (const item of migratedDates) {
            if (item.amount > 0 && resolvedOwnerId) {
              await patchSharedSaleEntryDoc(
                resolvedOwnerId,
                storeId,
                item.dateIso,
                newProductId,
                null,
                item.amount
              );
            }
            await removeProductFromSharedSaleDoc(
              storeId,
              item.dateIso,
              productId,
              item.removeParent ? null : componentId
            );
          }
        }
      } else if (ownerUser) {
        await updateStoreProductsDoc(ownerUser.uid, storeId, nextProducts);
        for (const item of migratedDates) {
          if (item.amount > 0) {
            await patchSaleEntryDoc(
              ownerUser.uid,
              storeId,
              item.dateIso,
              newProductId,
              null,
              item.amount
            );
          }
          await removeProductFromSaleDoc(
            ownerUser.uid,
            storeId,
            item.dateIso,
            productId,
            item.removeParent ? null : componentId
          );
        }
      }
    };

    void persist()
      .then(() => {
        markSaved(false);
        showToast(`« ${newSimpleProduct.name} » déclassé en article simple`);
      })
      .catch(reportSyncFailure);
  };

  const handleUpdateSettings = (patch: Partial<AppSettings>) => {
    const nextSettings: AppSettings = {...data.settings, ...patch};
    setData((prev) => ({...prev, settings: nextSettings}));
    setWeekOffset(0);
    if (!isOwner) return;
    const p = isOwnerInspectingSession && inspectedSession
      ? updateSharedStoreWeekSettingsDoc(inspectedSession.accessHash, nextSettings)
      : ownerUser
        ? updateUserWeekSettings(ownerUser.uid, nextSettings)
        : null;
    if (p) {
      void p.then(() => markSaved(false)).catch(reportSyncFailure);
    }
  };

  const handleExportFullBackup = async (): Promise<AlimentationData> => {
    await flushAllPendingWrites();
    if (isOwnerInspectingSession && inspectedSession && activeStore) {
      const isExtra = activeStore.id !== inspectedSession.accessHash;
      const storeFull = await fetchSharedStoreSnapshotForExport(
        inspectedSession.accessHash,
        {
          id: activeStore.id,
          name: activeStore.name,
          products: activeStore.products,
        },
        isExtra
      );
      return {version: 1, stores: [storeFull], settings: data.settings};
    }
    if (!ownerUser) return data;
    return fetchFullDataForBackup(
      ownerUser.uid,
      data.settings,
      data.stores.map(({id, name, products}) => ({id, name, products}))
    );
  };

  const handleRestore = async (restored: AlimentationData) => {
    if (!ownerUser || isOwnerInspectingSession) return;
    await flushAllPendingWrites();
    const imported = await importDataToFirestore(
      ownerUser.uid,
      restored,
      data.stores.map((s) => s.id)
    );
    setData(imported);
    setActiveStoreId(imported.stores[0]?.id ?? '');
    setWeekOffset(0);
    setLocalImportCandidate(null);
    markSaved(false);
    showToast('Sauvegarde synchronisée');
  };

  const handleImportLocal = async () => {
    if (!localImportCandidate || !ownerUser) return;
    setImportingLocal(true);
    try {
      await handleRestore(localImportCandidate);
    } catch (err) {
      reportSyncFailure(err);
    } finally {
      setImportingLocal(false);
    }
  };

  // Owner session actions
  const handleCreateSession = async (params: {
    label: string;
    displayCode: string;
    securityKey: string;
    canManageProducts: boolean;
    canManageStores: boolean;
    copyFromStoreId: string;
    validFrom?: string;
    validUntil?: string;
  }) => {
    if (!ownerUser) return;
    const sourceStore =
      params.copyFromStoreId !== 'default'
        ? ownerStoresCache.find((s) => s.id === params.copyFromStoreId)
        : undefined;
    await createOwnerSession(ownerUser.uid, {
      label: params.label,
      displayCode: params.displayCode,
      securityKey: params.securityKey,
      canManageProducts: params.canManageProducts,
      canManageStores: params.canManageStores,
      ownerWhatsApp,
      initialProducts: sourceStore?.products,
      weekStart: data.settings.weekStart,
      weekEnd: data.settings.weekEnd,
      validFrom: params.validFrom,
      validUntil: params.validUntil,
    });
    showToast('Session créée');
  };

  const handleSaveOwnerWhatsApp = async (phone: string) => {
    if (!ownerUser) return;
    const saved = await updateOwnerWhatsAppNumber(ownerUser.uid, ownerSessions, phone);
    setOwnerWhatsApp(saved);
    showToast(saved ? 'WhatsApp enregistré' : 'WhatsApp retiré');
  };

  const handleOpenSession = async (session: OwnerSessionRecord) => {
    await flushAllPendingWrites().catch(() => {});
    setInspectedSession(session);
    setActiveStoreId(session.accessHash);
    setWeekOffset(0);
    setActiveTab('daily');
    setSessionsOverlayOpen(false);
    showToast(`Session ouverte : ${session.label}`);
  };

  const handleReturnToOwnAccount = async () => {
    await flushAllPendingWrites().catch(() => {});
    setInspectedSession(null);
    setActiveStoreId('');
    setWeekOffset(0);
    setActiveTab('daily');
    setSessionsOverlayOpen(true);
  };

  const handleToggleSessionActive = async (session: OwnerSessionRecord, active: boolean) => {
    if (!ownerUser) return;
    await toggleSessionActive(ownerUser.uid, session, active);
    showToast(active ? 'Session réactivée' : 'Session désactivée');
  };

  const handleToggleSessionManageProducts = async (
    session: OwnerSessionRecord,
    allowed: boolean
  ) => {
    if (!ownerUser) return;
    await updateSessionPermissions(ownerUser.uid, session, {canManageProducts: allowed});
    showToast(allowed ? 'Gestion des produits autorisée' : 'Modification des produits retirée');
  };

  const handleToggleSessionManageStores = async (
    session: OwnerSessionRecord,
    allowed: boolean
  ) => {
    if (!ownerUser) return;
    await updateSessionPermissions(ownerUser.uid, session, {canManageStores: allowed});
    showToast(allowed ? 'Ajout de boutiques autorisé' : 'Ajout de boutiques retiré');
  };

  const handleUpdateSessionValidity = async (
    session: OwnerSessionRecord,
    validFrom?: string,
    validUntil?: string
  ) => {
    if (!ownerUser) return;
    await updateSessionValidity(ownerUser.uid, session, validFrom, validUntil);
    showToast(
      validFrom || validUntil ? 'Période de validité mise à jour' : 'Période de validité retirée'
    );
  };

  const handleRotateSession = async (
    session: OwnerSessionRecord,
    label: string,
    displayCode: string,
    securityKey: string
  ) => {
    if (!ownerUser) return;
    const updated = await rotateSessionCredentials(
      ownerUser.uid,
      session,
      label,
      displayCode,
      securityKey
    );
    if (inspectedSession?.id === session.id) {
      setInspectedSession(updated);
      setActiveStoreId(updated.accessHash);
    }
    showToast('Identifiants mis à jour');
  };

  const handleDeleteSession = async (session: OwnerSessionRecord) => {
    if (!ownerUser) return;
    await deleteOwnerSession(ownerUser.uid, session);
    if (inspectedSession?.id === session.id) {
      setInspectedSession(null);
      setActiveStoreId('');
    }
    showToast('Session supprimée');
  };

  const handleSignOut = async () => {
    setAccountMenuOpen(false);
    setSessionsOverlayOpen(false);
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      await flushAllPendingWrites().catch(() => {});
    } else {
      void flushAllPendingWrites().catch(() => {});
    }
    if (ownerUser) {
      await signOut(auth);
      setInspectedSession(null);
    } else {
      if (activeSession) {
        clearSharedSessionCache(activeSession.accessHash);
      }
      clearActiveSessionPointer();
      setActiveSession(null);
      setData(createEmptyData());
    }
    setAuthNotice(null);
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f7f4]">
        <div className="flex flex-col items-center gap-3 text-center">
          <img src="/pwa-192x192.png" alt="Alimentation" className="h-12 w-12 rounded-full" />
          <p className="text-sm font-medium text-[#4e6156]">Chargement…</p>
        </div>
      </div>
    );
  }

  if (!ownerUser && !activeSession) {
    return (
      <AuthScreen
        notice={authNotice}
        onSessionSignedIn={(session) => {
          setAuthNotice(null);
          setActiveSession(session);
          setActiveStoreId(session.accessHash);
          setActiveTab('daily');
          setLoadingData(true);
        }}
      />
    );
  }

  if (loadingData) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f7f4]">
        <div className="flex flex-col items-center gap-3 text-center">
          <img src="/pwa-192x192.png" alt="Alimentation" className="h-12 w-12 rounded-full" />
          <p className="text-sm font-medium text-[#4e6156]">Chargement des données…</p>
        </div>
      </div>
    );
  }

  const headerName = ownerUser
    ? ownerUser.displayName || 'Propriétaire'
    : activeSession?.label || 'Session';
  const headerSub = ownerUser
    ? ownerUser.email || ''
    : activeSession?.sessionCode || '';
  const headerInitial = (headerName || 'A').charAt(0).toUpperCase();

  return (
    <div className="min-h-screen bg-[#f4f7f4] text-[#14231b]">
      {activeStore && <PrintReport store={activeStore} dateIso={dateIso} />}

      <div className="no-print">
        <header className="sticky top-0 z-30 h-14 border-b border-[#dce8df] bg-white/95 pt-safe backdrop-blur-md">
          <div className="mx-auto flex h-full max-w-[1160px] items-center justify-between gap-4 px-4 sm:px-6 lg:gap-8">
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('daily');
                window.scrollTo({top: 0, behavior: 'smooth'});
              }}
              className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-[#075b35] whitespace-nowrap shrink-0"
            >
              <img src="/pwa-192x192.png" alt="" className="h-7 w-7 rounded-full shrink-0" />
              <span>Alimentation</span>
            </a>

            <nav className="hidden items-center gap-5 md:flex lg:gap-6" aria-label="Navigation principale">
              {navTabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active ? 'text-[#075b35]' : 'text-[#4e6156] hover:text-[#14231b]'
                    }`}
                  >
                    {tab.label}
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 -bottom-[17px] h-0.5 bg-[#075b35]"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="relative flex items-center shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (isOwner) {
                    setSessionsOverlayOpen(true);
                  } else {
                    setAccountMenuOpen((o) => !o);
                  }
                }}
                aria-expanded={isOwner ? sessionsOverlayOpen : accountMenuOpen}
                aria-label={isOwner ? 'Ouvrir mes sessions et mon compte' : 'Menu de la session'}
                className="relative flex min-h-[40px] items-center gap-2 rounded-full border border-[#dce8df] bg-white p-1 pr-3 text-sm font-medium text-[#14231b] transition-colors hover:bg-[#f4f7f4] cursor-pointer whitespace-nowrap"
              >
                {ownerUser?.photoURL ? (
                  <img
                    src={ownerUser.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-7 w-7 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#075b35] text-xs font-bold text-white">
                    {headerInitial}
                  </span>
                )}
                <span className="hidden max-w-[120px] truncate sm:inline">
                  {headerName.split(' ')[0]}
                </span>
                {((isOwner && ownerAlertSessions.length > 0) ||
                  (!isOwner &&
                    (sharedValidityInfo.isExpiringSoon ||
                      sharedValidityInfo.state === 'expired'))) && (
                  <span
                    className={`absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-white ${
                      (!isOwner && sharedValidityInfo.state === 'expired') ||
                      (isOwner &&
                        ownerAlertSessions.some(
                          (s) => getSessionValidityInfo(s.validFrom, s.validUntil).state === 'expired'
                        ))
                        ? 'bg-[#b42318]'
                        : 'bg-[#d97706]'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </button>

              {!isOwner && accountMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setAccountMenuOpen(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute right-0 top-12 z-50 w-72 rounded-2xl border border-[#dce8df] bg-white p-4 shadow-lg">
                    <div className="border-b border-[#e8f0ea] pb-3">
                      <p className="truncate text-sm font-semibold text-[#14231b]">{headerName}</p>
                      <p className="truncate text-xs text-[#52655a]">{headerSub}</p>
                      <p className="mt-1 text-[11px] font-medium text-[#075b35]">Session active</p>
                    </div>

                    {sharedValidityInfo.hasPeriod && (
                      <div
                        className={`mt-3 rounded-xl border p-3 ${
                          sharedValidityInfo.state === 'expired'
                            ? 'border-[#f4c7c3] bg-[#fff0ee]'
                            : sharedValidityInfo.isExpiringSoon
                              ? 'border-[#f5d08a] bg-[#fff8e6]'
                              : 'border-[#dce8df] bg-[#f6faf7]'
                        }`}
                      >
                        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#52655a]">
                          <CalendarClock className="h-3.5 w-3.5 text-[#075b35]" aria-hidden="true" />
                          <span>Période valide</span>
                        </p>
                        <p className="mt-1 text-xs font-semibold text-[#14231b]">
                          {sharedValidityInfo.periodLabel}
                        </p>
                        <p
                          className={`mt-0.5 text-xs font-medium tabular-nums ${
                            sharedValidityInfo.state === 'expired'
                              ? 'text-[#b42318]'
                              : sharedValidityInfo.isExpiringSoon
                                ? 'text-[#8a5a00]'
                                : 'text-[#075b35]'
                          }`}
                        >
                          {sharedValidityInfo.totalDays !== null && (
                            <span>
                              {sharedValidityInfo.totalDays}{' '}
                              {sharedValidityInfo.totalDays > 1 ? 'jours' : 'jour'} ·{' '}
                            </span>
                          )}
                          <span>{sharedValidityInfo.statusLabel}</span>
                        </p>
                        {notifPerm === 'default' && (
                          <button
                            type="button"
                            onClick={() =>
                              void requestBrowserNotificationPermission().then(setNotifPerm)
                            }
                            className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#075b35] hover:underline cursor-pointer"
                          >
                            <Bell className="h-3 w-3" aria-hidden="true" />
                            <span>Activer la notification à 7 jours</span>
                          </button>
                        )}
                      </div>
                    )}

                    {/* Contacter Lys Sarcey — right after Période valide */}
                    {(() => {
                      const waUrl = buildWhatsAppUrl(sharedOwnerWhatsApp, activeSession?.label);
                      const emailUrl = buildEmailUrl(activeSession?.label);
                      return (
                        <div className="mt-3 rounded-xl border border-[#dce8df] bg-[#f8fbf9] p-3">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#52655a]">
                            Contacter {DEVELOPER_NAME}
                          </p>
                          <div className="mt-2 flex flex-col gap-1.5">
                            {waUrl ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg bg-[#075b35] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#064b2d]"
                              >
                                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                WhatsApp
                              </a>
                            ) : (
                              <p className="rounded-lg border border-dashed border-[#cbd9ce] bg-white px-2.5 py-1.5 text-center text-[11px] text-[#64786c]">
                                Numéro WhatsApp non encore configuré
                              </p>
                            )}
                            <a
                              href={emailUrl}
                              className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg border border-[#cbd9ce] bg-white px-3 text-xs font-semibold text-[#14231b] transition-colors hover:bg-[#eaf6ef]"
                            >
                              <Mail className="h-3.5 w-3.5 text-[#075b35]" aria-hidden="true" />
                              Email · {DEVELOPER_EMAIL}
                            </a>
                          </div>
                        </div>
                      );
                    })()}

                    <div className="mt-3 flex flex-col gap-2">
                      <div className="flex justify-stretch [&>button]:w-full [&>button]:justify-center">
                        <PWAInstallButton />
                      </div>
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-[#f4c7c3] bg-[#fff0ee] px-3 text-sm font-medium text-[#b42318] transition-colors hover:bg-[#fee2de] cursor-pointer"
                      >
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                        Quitter la session
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main
          id="top"
          className="mx-auto max-w-[1160px] px-4 pt-5 pb-4 sm:px-6 sm:pt-7 md:pb-12"
        >
          {/* Banner when owner is inspecting a delegated session */}
          {isOwnerInspectingSession && inspectedSession && (
            <div className="mb-4 flex flex-col gap-3 rounded-xl border border-[#f5d08a] bg-[#fff8e6] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#6e4700]">
                  Vous consultez la session « {inspectedSession.label} »
                </p>
                <p className="truncate font-mono text-xs text-[#8a5a00]">
                  {inspectedSession.displayCode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleReturnToOwnAccount()}
                className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#6e4700] px-3.5 text-xs font-medium text-white hover:bg-[#563700] cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Revenir à mes sessions
              </button>
            </div>
          )}

          {localImportCandidate && isOwner && !isOwnerInspectingSession && (
            <div className="mb-4 flex flex-col gap-3 rounded-xl border border-[#b9dec8] bg-[#eaf6ef] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#075b35]">
                  Données locales détectées sur cet appareil
                </p>
                <p className="text-xs text-[#24543a]">
                  Voulez-vous importer vos {localImportCandidate.stores.length}{' '}
                  {localImportCandidate.stores.length > 1 ? 'boutiques' : 'boutique'} et{' '}
                  {countRecordedDays(localImportCandidate)} journées saisies ?
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={importingLocal}
                  onClick={handleImportLocal}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#075b35] px-3.5 text-xs font-medium text-white hover:bg-[#064b2d] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  {importingLocal ? 'Importation…' : 'Importer'}
                </button>
                <button
                  type="button"
                  onClick={() => setLocalImportCandidate(null)}
                  className="min-h-[38px] rounded-lg px-2.5 text-xs font-medium text-[#24543a] hover:bg-white/60 cursor-pointer"
                >
                  Ignorer
                </button>
              </div>
            </div>
          )}

          {syncError && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-[#f4c7c3] bg-[#fff0ee] px-4 py-3 text-sm text-[#b42318]"
            >
              {syncError}
            </div>
          )}

          <>
            <div className="mb-5 flex flex-col gap-4 rounded-2xl bg-gradient-to-br from-[#064b2d] to-[#0b7a4b] p-5 text-white sm:flex-row sm:items-center sm:justify-between sm:p-6">
                <div>
                  <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                    {activeStore && isSharedMode ? activeStore.name : 'Suivi de vos recettes'}
                  </h1>
                  <p className="mt-1 text-sm text-[#d9f0e2]">
                    {isSharedMode
                      ? 'Synchronisation temps réel avec le propriétaire.'
                      : 'Saisie journalière, observation hebdomadaire et export PDF synchronisés en temps réel.'}
                  </p>
                </div>

                {activeStore && (data.stores.length > 1 || canAddMultipleStores) && (
                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <select
                      value={activeStore.id}
                      onChange={(e) => setActiveStoreId(e.target.value)}
                      aria-label="Sélectionner la boutique"
                      className="min-h-[42px] min-w-[180px] rounded-lg border border-white/25 bg-white px-3 text-sm font-medium text-[#14231b] focus:outline-none focus:ring-2 focus:ring-white/40"
                    >
                      {data.stores.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                    {canAddMultipleStores && (
                      <button
                        type="button"
                        onClick={() => setAddStoreOpen(true)}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-white/15 px-3.5 text-sm font-medium text-white backdrop-blur-xs transition-colors hover:bg-white/25 cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        Boutique
                      </button>
                    )}
                  </div>
                )}
              </div>

              {!activeStore ? (
                <section className="rounded-2xl border border-[#dce8df] bg-white p-8 text-center">
                  <p className="font-display text-lg font-bold text-[#14231b]">
                    Aucune boutique disponible
                  </p>
                  <p className="mt-1 text-sm text-[#52655a]">
                    Créez une boutique pour commencer la saisie des recettes.
                  </p>
                  {canAddMultipleStores && (
                    <button
                      type="button"
                      onClick={() => setAddStoreOpen(true)}
                      className="mt-4 inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#075b35] px-4 text-sm font-medium text-white hover:bg-[#064b2d] cursor-pointer"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      Créer une boutique
                    </button>
                  )}
                </section>
              ) : (
                <>
                  {activeTab === 'daily' && (
                    <DailyView
                      store={activeStore}
                      dateIso={dateIso}
                      savedLabel={savedLabel}
                      onDateChange={(nextIso) => {
                        setDateIso(nextIso);
                        setWeekOffset(0);
                      }}
                      onSimpleChange={handleSimpleChange}
                      onComponentChange={handleComponentChange}
                      onSaveNotice={handleForceSaveDay}
                      onClearDay={handleClearDay}
                      onNotify={showToast}
                    />
                  )}

                  {activeTab === 'weekly' && (
                    <WeeklyView
                      store={activeStore}
                      anchorDateIso={dateIso}
                      settings={data.settings}
                      weekOffset={weekOffset}
                      onShiftWeek={(delta) => setWeekOffset((o) => o + delta)}
                      onResetWeek={() => setWeekOffset(0)}
                      onUpdateSettings={isOwner ? handleUpdateSettings : () => {}}
                      onJumpToDate={(targetIso) => {
                        setDateIso(targetIso);
                        setActiveTab('daily');
                        window.scrollTo({top: 0, behavior: 'smooth'});
                      }}
                      onNotify={showToast}
                    />
                  )}

                  {activeTab === 'profits' && (
                    <ProfitsView
                      store={activeStore}
                      anchorDateIso={dateIso}
                      settings={data.settings}
                      weekOffset={weekOffset}
                      onShiftWeek={(delta) => setWeekOffset((o) => o + delta)}
                      onResetWeek={() => setWeekOffset(0)}
                      onUpdateProfitSettings={(patch) => {
                        const storeId = activeStore.id;
                        updateStoreById(storeId, (s) => ({
                          ...s,
                          ...(patch.profitProductId !== undefined
                            ? {profitProductId: patch.profitProductId}
                            : {}),
                          ...(patch.profitPercent !== undefined
                            ? {profitPercent: patch.profitPercent}
                            : {}),
                        }));
                        scheduleStoreProfitSync(storeId, patch);
                      }}
                    />
                  )}

                  {activeTab === 'stats' && (
                    <StatsView
                      store={activeStore}
                      anchorDateIso={dateIso}
                      settings={data.settings}
                      weekOffset={weekOffset}
                      onNotify={showToast}
                    />
                  )}

                  {activeTab === 'manage' && canEditStructure && (
                    <ManageView
                      stores={data.stores}
                      activeStore={activeStore}
                      canManageStores={canManageActiveStores}
                      canManageProducts={canManageActiveProducts}
                      undeletableStoreId={isSharedMode ? activeSharedHash : undefined}
                      onSelectStore={(id) => {
                        setActiveStoreId(id);
                        showToast('Boutique sélectionnée');
                      }}
                      onAddStore={handleAddStore}
                      onRenameStore={handleRenameStore}
                      onDeleteStore={handleDeleteStore}
                      onAddSimpleProduct={handleAddSimpleProduct}
                      onAddComposedProduct={handleAddComposedProduct}
                      onRenameProduct={handleRenameProduct}
                      onDeleteProduct={handleDeleteProduct}
                      onAddComponent={handleAddComponent}
                      onRenameComponent={handleRenameComponent}
                      onDeleteComponent={handleDeleteComponent}
                      onDetachComponent={handleDetachComponent}
                    />
                  )}

                  {activeTab === 'backup' && isOwner && (
                    <BackupView
                      data={data}
                      savedLabel={savedLabel}
                      userEmail={headerSub}
                      onExport={handleExportFullBackup}
                      onRestore={handleRestore}
                    />
                  )}
                </>
              )}
          </>
        </main>

        <p className="px-4 pb-24 pt-2 text-center text-[11px] text-[#6e8276] md:hidden">
          Application développée par Lys Sarcey
        </p>

        <footer className="hidden border-t border-[#dce8df] bg-white md:block">
          <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-4 px-6 py-4 text-xs text-[#5f7267]">
            <span>Alimentation · Synchronisation multi-appareils</span>
            <span className="font-medium text-[#475b4f]">
              Application développée par Lys Sarcey
            </span>
          </div>
        </footer>

        <nav
          className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#dce8df] bg-white/95 pb-safe backdrop-blur-md md:hidden"
          aria-label="Navigation mobile"
        >
          <div
            className="grid h-[60px] items-center"
            style={{gridTemplateColumns: `repeat(${navTabs.length}, minmax(0, 1fr))`}}
          >
            {navTabs.map((tab) => {
              const IconComp = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    window.scrollTo({top: 0, behavior: 'smooth'});
                  }}
                  className={`flex min-h-[48px] flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                    active ? 'text-[#075b35]' : 'text-[#52655a]'
                  }`}
                >
                  <IconComp className="h-5 w-5" aria-hidden="true" />
                  <span className="text-[10px] font-medium leading-none">{tab.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {addStoreOpen && canAddMultipleStores && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-store-title"
            onClick={() => setAddStoreOpen(false)}
          >
            <form
              onSubmit={handleQuickAddStore}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-t-2xl border border-[#dce8df] bg-white p-6 shadow-xl sm:rounded-2xl"
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 id="quick-store-title" className="font-display text-lg font-bold text-[#14231b]">
                  Nouvelle boutique
                </h2>
                <button
                  type="button"
                  onClick={() => setAddStoreOpen(false)}
                  aria-label="Fermer"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-[#52655a] hover:bg-[#eaf6ef] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <label
                htmlFor="quick-store-name"
                className="mb-1.5 block text-sm font-medium text-[#14231b]"
              >
                Nom de la boutique
              </label>
              <input
                id="quick-store-name"
                type="text"
                autoFocus
                value={quickStoreName}
                onChange={(e) => setQuickStoreName(e.target.value)}
                placeholder="Ex. Alimentation Centre-Ville"
                className="min-h-[44px] w-full rounded-lg border border-[#cbd9ce] px-3.5 text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none focus:ring-2 focus:ring-[#075b35]/15"
              />
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddStoreOpen(false)}
                  className="min-h-[42px] rounded-lg border border-[#cbd9ce] px-4 text-sm font-medium text-[#14231b] hover:bg-[#f4f7f4] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] rounded-lg bg-[#075b35] px-4 text-sm font-medium text-white hover:bg-[#064b2d] cursor-pointer"
                >
                  Créer
                </button>
              </div>
            </form>
          </div>
        )}

        {sessionsOverlayOpen && isOwner && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center bg-[#14231b]/55 backdrop-blur-xs sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Sessions et compte propriétaire"
            onClick={() => setSessionsOverlayOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex h-[94dvh] w-full max-w-[1040px] flex-col overflow-hidden rounded-t-2xl border border-[#dce8df] bg-[#f4f7f4] shadow-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-2xl"
            >
              <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-[#dce8df] bg-white px-4 py-3.5 sm:px-6">
                <div className="flex min-w-0 items-center gap-3">
                  {ownerUser?.photoURL ? (
                    <img
                      src={ownerUser.photoURL}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-[#eaf6ef]"
                    />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#075b35] text-sm font-bold text-white">
                      {headerInitial}
                    </span>
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-display text-base font-bold text-[#14231b]">
                      {headerName}
                    </p>
                    <p className="truncate text-xs text-[#52655a]">
                      {headerSub} · Compte propriétaire
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="hidden sm:block">
                    <PWAInstallButton />
                  </div>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#f4c7c3] bg-[#fff0ee] px-3 text-xs font-medium text-[#b42318] transition-colors hover:bg-[#fee2de] cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    Se déconnecter
                  </button>
                  <button
                    type="button"
                    onClick={() => setSessionsOverlayOpen(false)}
                    aria-label="Fermer"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#dce8df] bg-white text-[#4e6156] transition-colors hover:bg-[#eaf6ef] hover:text-[#14231b] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                <div className="mb-4 sm:hidden [&>button]:w-full [&>button]:justify-center">
                  <PWAInstallButton />
                </div>
                <SessionsView
                  sessions={ownerSessions}
                  ownerStores={ownerStoresCache}
                  activeSessionId={inspectedSession?.id ?? null}
                  ownerWhatsApp={ownerWhatsApp}
                  onSaveWhatsApp={handleSaveOwnerWhatsApp}
                  onCreateSession={handleCreateSession}
                  onOpenSession={(s) => void handleOpenSession(s)}
                  onToggleActive={handleToggleSessionActive}
                  onToggleManageProducts={handleToggleSessionManageProducts}
                  onToggleManageStores={handleToggleSessionManageStores}
                  onUpdateValidity={handleUpdateSessionValidity}
                  onRotateCredentials={handleRotateSession}
                  onDeleteSession={handleDeleteSession}
                />
              </div>
            </div>
          </div>
        )}

        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-[#14231b] px-4 py-2.5 text-sm font-medium text-white shadow-lg md:bottom-6"
          >
            {toast}
          </div>
        )}

        <OfflineIndicator />
      </div>
    </div>
  );
}
