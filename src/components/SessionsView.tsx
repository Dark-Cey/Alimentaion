import {
  ArrowRight,
  Bell,
  CalendarClock,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  MessageCircle,
  Plus,
  Power,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import {useEffect, useMemo, useState, type FormEvent} from 'react';
import type {OwnerSessionRecord, Store} from '../types/alimentation';
import {
  COUNTRY_DIAL_CODES,
  DEVELOPER_EMAIL,
  sanitizeWhatsAppDigits,
  splitPhoneByDialCode,
} from '../utils/contactInfo';
import {generateSecurityKey, normalizeSessionCode} from '../utils/sessionCrypto';
import {
  computeUsableDays,
  getBrowserNotificationPermission,
  getSessionValidityInfo,
  requestBrowserNotificationPermission,
} from '../utils/sessionValidity';
import {ConfirmModal} from './ConfirmModal';

interface SessionsViewProps {
  sessions: OwnerSessionRecord[];
  ownerStores: Store[];
  activeSessionId: string | null;
  ownerWhatsApp: string;
  onSaveWhatsApp: (phone: string) => Promise<void>;
  onCreateSession: (params: {
    label: string;
    displayCode: string;
    securityKey: string;
    canManageProducts: boolean;
    canManageStores: boolean;
    copyFromStoreId: string;
    validFrom?: string;
    validUntil?: string;
  }) => Promise<void>;
  onOpenSession: (session: OwnerSessionRecord) => void;
  onToggleActive: (session: OwnerSessionRecord, active: boolean) => Promise<void>;
  onToggleManageProducts: (session: OwnerSessionRecord, allowed: boolean) => Promise<void>;
  onToggleManageStores: (session: OwnerSessionRecord, allowed: boolean) => Promise<void>;
  onUpdateValidity: (
    session: OwnerSessionRecord,
    validFrom?: string,
    validUntil?: string
  ) => Promise<void>;
  onRotateCredentials: (
    session: OwnerSessionRecord,
    label: string,
    displayCode: string,
    securityKey: string
  ) => Promise<void>;
  onDeleteSession: (session: OwnerSessionRecord) => Promise<void>;
}

export function SessionsView({
  sessions,
  ownerStores,
  activeSessionId,
  ownerWhatsApp,
  onSaveWhatsApp,
  onCreateSession,
  onOpenSession,
  onToggleActive,
  onToggleManageProducts,
  onToggleManageStores,
  onUpdateValidity,
  onRotateCredentials,
  onDeleteSession,
}: SessionsViewProps) {
  // WhatsApp contact state
  const [waDialCode, setWaDialCode] = useState(() => splitPhoneByDialCode(ownerWhatsApp).dialCode);
  const [waLocal, setWaLocal] = useState(() => splitPhoneByDialCode(ownerWhatsApp).localNumber);
  const [savingWa, setSavingWa] = useState(false);
  const [waStatus, setWaStatus] = useState<string | null>(null);

  useEffect(() => {
    const parsed = splitPhoneByDialCode(ownerWhatsApp);
    setWaDialCode(parsed.dialCode);
    setWaLocal(parsed.localNumber);
  }, [ownerWhatsApp]);

  // Create form state
  const [label, setLabel] = useState('');
  const [displayCode, setDisplayCode] = useState('');
  const [securityKey, setSecurityKey] = useState(() => generateSecurityKey());
  const [canManageProducts, setCanManageProducts] = useState(false);
  const [canManageStores, setCanManageStores] = useState(false);
  const [copyFromStoreId, setCopyFromStoreId] = useState('default');
  const [validFrom, setValidFrom] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // List state
  const [search, setSearch] = useState('');
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Rotate / edit credentials state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editKey, setEditKey] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  // Edit validity period state
  const [editingValidityId, setEditingValidityId] = useState<string | null>(null);
  const [editValidFrom, setEditValidFrom] = useState('');
  const [editValidUntil, setEditValidUntil] = useState('');
  const [editValidityError, setEditValidityError] = useState<string | null>(null);

  // Browser notification permission state
  const [notifPerm, setNotifPerm] = useState(() => getBrowserNotificationPermission());

  // Delete confirmation modal
  const [pendingDelete, setPendingDelete] = useState<OwnerSessionRecord | null>(null);

  const normalizedPreview = useMemo(() => normalizeSessionCode(displayCode), [displayCode]);
  const activeCount = useMemo(() => sessions.filter((s) => s.active).length, [sessions]);
  const alertCount = useMemo(
    () =>
      sessions.filter((s) => {
        const info = getSessionValidityInfo(s.validFrom, s.validUntil);
        return info.isExpiringSoon || info.state === 'expired';
      }).length,
    [sessions]
  );

  const createUsableDays = useMemo(
    () => computeUsableDays(validFrom, validUntil),
    [validFrom, validUntil]
  );
  const createDateOrderInvalid = Boolean(validFrom && validUntil && validUntil < validFrom);

  const editUsableDays = useMemo(
    () => computeUsableDays(editValidFrom, editValidUntil),
    [editValidFrom, editValidUntil]
  );
  const editDateOrderInvalid = Boolean(
    editValidFrom && editValidUntil && editValidUntil < editValidFrom
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.label.toLowerCase().includes(q) ||
        s.displayCode.toLowerCase().includes(q) ||
        s.sessionCode.toLowerCase().includes(q)
    );
  }, [sessions, search]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!label.trim()) {
      setFormError('Indiquez un nom pour la boutique / session.');
      return;
    }
    if (normalizeSessionCode(displayCode).length < 3) {
      setFormError('Le numéro de session doit contenir au moins 3 caractères.');
      return;
    }
    if (securityKey.trim().length < 4) {
      setFormError('La clé de sécurité doit contenir au moins 4 caractères.');
      return;
    }
    if (createDateOrderInvalid) {
      setFormError('La date de fin de validité doit être égale ou postérieure à la date de début.');
      return;
    }

    setCreating(true);
    try {
      await onCreateSession({
        label: label.trim(),
        displayCode: displayCode.trim(),
        securityKey: securityKey.trim(),
        canManageProducts,
        canManageStores,
        copyFromStoreId,
        validFrom: validFrom || undefined,
        validUntil: validUntil || undefined,
      });
      setFormSuccess(`Session « ${displayCode.trim()} » créée et prête à être partagée.`);
      setLabel('');
      setDisplayCode('');
      setSecurityKey(generateSecurityKey());
      setCanManageProducts(false);
      setCanManageStores(false);
      setCopyFromStoreId('default');
      setValidFrom('');
      setValidUntil('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Impossible de créer la session.');
    } finally {
      setCreating(false);
    }
  };

  const handleSaveWhatsApp = async (e: FormEvent) => {
    e.preventDefault();
    setWaStatus(null);
    const localDigits = sanitizeWhatsAppDigits(waLocal);
    if (!localDigits) {
      setSavingWa(true);
      try {
        await onSaveWhatsApp('');
        setWaStatus('Numéro WhatsApp retiré.');
      } catch (err) {
        setWaStatus(err instanceof Error ? err.message : 'Impossible d’enregistrer le numéro.');
      } finally {
        setSavingWa(false);
      }
      return;
    }

    const fullDigits = sanitizeWhatsAppDigits(
      waDialCode ? `${waDialCode}${localDigits}` : localDigits
    );
    if (fullDigits.length < 7) {
      setWaStatus('Numéro trop court. Sélectionnez un indicatif et vérifiez votre numéro.');
      return;
    }
    setSavingWa(true);
    try {
      await onSaveWhatsApp(fullDigits);
      setWaStatus('Numéro WhatsApp enregistré pour toutes vos sessions.');
    } catch (err) {
      setWaStatus(err instanceof Error ? err.message : 'Impossible d’enregistrer le numéro.');
    } finally {
      setSavingWa(false);
    }
  };

  const handleCopyCredentials = async (session: OwnerSessionRecord) => {
    const text = `Accès Alimentation — ${session.label}\nNuméro de session : ${session.displayCode}\nClé de sécurité : ${session.securityKey}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(session.id);
      window.setTimeout(() => setCopiedId((curr) => (curr === session.id ? null : curr)), 2200);
    } catch {
      // Fallback ignored in restricted contexts
    }
  };

  const startEdit = (session: OwnerSessionRecord) => {
    setEditingId(session.id);
    setEditLabel(session.label);
    setEditCode(session.displayCode);
    setEditKey(session.securityKey);
    setEditError(null);
  };

  const handleSaveEdit = async (session: OwnerSessionRecord) => {
    setEditError(null);
    if (!editLabel.trim()) {
      setEditError('Le nom ne peut pas être vide.');
      return;
    }
    if (normalizeSessionCode(editCode).length < 3) {
      setEditError('Le numéro de session doit contenir au moins 3 caractères.');
      return;
    }
    if (editKey.trim().length < 4) {
      setEditError('La clé de sécurité doit contenir au moins 4 caractères.');
      return;
    }

    setBusyId(session.id);
    try {
      await onRotateCredentials(session, editLabel.trim(), editCode.trim(), editKey.trim());
      setEditingId(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Mise à jour impossible.');
    } finally {
      setBusyId(null);
    }
  };

  const startEditValidity = (session: OwnerSessionRecord) => {
    setEditingId(null);
    setEditingValidityId(session.id);
    setEditValidFrom(session.validFrom ?? '');
    setEditValidUntil(session.validUntil ?? '');
    setEditValidityError(null);
  };

  const handleSaveValidity = async (
    session: OwnerSessionRecord,
    nextFrom?: string,
    nextUntil?: string
  ) => {
    setEditValidityError(null);
    if (nextFrom && nextUntil && nextUntil < nextFrom) {
      setEditValidityError('La date de fin doit être égale ou postérieure à la date de début.');
      return;
    }
    setBusyId(session.id);
    try {
      await onUpdateValidity(session, nextFrom || undefined, nextUntil || undefined);
      setEditingValidityId(null);
    } catch (err) {
      setEditValidityError(
        err instanceof Error ? err.message : 'Impossible de mettre à jour la période.'
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#dce8df] bg-white p-4">
          <p className="text-xs font-medium text-[#52655a]">Sessions créées</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#075b35] tabular-nums">
            {sessions.length}
          </p>
        </div>
        <div className="rounded-xl border border-[#dce8df] bg-white p-4">
          <p className="text-xs font-medium text-[#52655a]">Sessions actives</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#14231b] tabular-nums">
            {activeCount}
          </p>
        </div>
        <div
          className={`rounded-xl border p-4 ${
            alertCount > 0
              ? 'border-[#f5d08a] bg-[#fffaf0]'
              : 'border-[#dce8df] bg-white'
          }`}
        >
          <p className="text-xs font-medium text-[#52655a]">Fin proche (≤ 7 j) / expirées</p>
          <p
            className={`mt-1 font-display text-2xl font-bold tabular-nums ${
              alertCount > 0 ? 'text-[#8a5a00]' : 'text-[#14231b]'
            }`}
          >
            {alertCount}
          </p>
        </div>
      </div>

      {notifPerm === 'default' && (
        <div className="flex flex-col gap-2.5 rounded-xl border border-[#dce8df] bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs text-[#4e6156]">
            <Bell className="h-4 w-4 shrink-0 text-[#075b35]" aria-hidden="true" />
            <span>
              Activez les notifications pour être alerté 7 jours avant la fin de validité d’une session.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void requestBrowserNotificationPermission().then(setNotifPerm)}
            className="min-h-[36px] shrink-0 self-start rounded-lg bg-[#eaf6ef] px-3 text-xs font-semibold text-[#075b35] hover:bg-[#d8efe2] cursor-pointer whitespace-nowrap sm:self-auto"
          >
            Activer les alertes
          </button>
        </div>
      )}

      {/* Owner contact info shown to session holders */}
      <form
        onSubmit={handleSaveWhatsApp}
        className="rounded-xl border border-[#dce8df] bg-white p-4 space-y-2.5"
      >
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs font-semibold text-[#14231b]">
            Contact affiché dans le menu des sessions (« Contacter Lys Sarcey »)
          </p>
          <span className="inline-flex items-center gap-1.5 text-xs text-[#52655a]">
            <Mail className="h-3.5 w-3.5 text-[#075b35]" aria-hidden="true" />
            <span>{DEVELOPER_EMAIL}</span>
          </span>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="flex flex-1 flex-col gap-2 sm:flex-row">
            <select
              aria-label="Indicatif pays WhatsApp"
              value={waDialCode}
              onChange={(e) => setWaDialCode(e.target.value)}
              className="min-h-[40px] w-full shrink-0 rounded-lg border border-[#cbd9ce] bg-[#f8fbf9] px-3 text-sm text-[#14231b] focus:border-[#075b35] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#075b35]/15 sm:w-52"
            >
              <option value="">Indicatif pays…</option>
              {COUNTRY_DIAL_CODES.map((item) => (
                <option key={item.iso} value={item.dial}>
                  {item.country} ({item.dial})
                </option>
              ))}
            </select>
            <div className="relative flex-1">
              <MessageCircle
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#075b35]"
                aria-hidden="true"
              />
              <input
                type="tel"
                value={waLocal}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.trim().startsWith('+') || val.trim().startsWith('00')) {
                    const parsed = splitPhoneByDialCode(val);
                    if (parsed.dialCode) {
                      setWaDialCode(parsed.dialCode);
                      setWaLocal(parsed.localNumber);
                      return;
                    }
                  }
                  setWaLocal(val);
                }}
                placeholder="Numéro de téléphone"
                className="min-h-[40px] w-full rounded-lg border border-[#cbd9ce] bg-[#f8fbf9] pl-9 pr-3 text-sm text-[#14231b] placeholder:text-[#74877c] focus:border-[#075b35] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#075b35]/15 tabular-nums"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={savingWa}
            className="min-h-[40px] shrink-0 rounded-lg bg-[#075b35] px-4 text-xs font-semibold text-white hover:bg-[#064b2d] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {savingWa ? 'Enregistrement…' : 'Enregistrer WhatsApp'}
          </button>
        </div>
        {sanitizeWhatsAppDigits(waLocal) && (
          <p className="text-[11px] text-[#52655a] tabular-nums">
            Lien généré :{' '}
            <span className="font-mono font-semibold text-[#14231b]">
              +{sanitizeWhatsAppDigits(waDialCode ? `${waDialCode}${waLocal}` : waLocal)}
            </span>
          </p>
        )}
        {waStatus && (
          <p
            role="status"
            className={`text-xs font-medium ${
              waStatus.includes('court') || waStatus.includes('Impossible')
                ? 'text-[#b42318]'
                : 'text-[#075b35]'
            }`}
          >
            {waStatus}
          </p>
        )}
      </form>

      {/* Create session card */}
      <section className="rounded-2xl border border-[#dce8df] bg-white p-4 sm:p-6">
        <div className="border-b border-[#e8f0ea] pb-4">
          <h2 className="font-display text-xl font-bold text-[#14231b]">
            Accorder une nouvelle session
          </h2>
          <p className="mt-0.5 text-sm text-[#52655a]">
            Créez un numéro de session et une clé de sécurité pour permettre à une personne d’ouvrir sa boutique sans compte Google.
          </p>
        </div>

        <form onSubmit={handleCreate} className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label
              htmlFor="new-session-label"
              className="mb-1.5 block text-xs font-semibold text-[#33483c]"
            >
              Nom de la boutique
            </label>
            <input
              id="new-session-label"
              type="text"
              maxLength={100}
              value={label}
              onChange={(e) => {
                const next = e.target.value;
                setLabel(next);
                if (!displayCode) {
                  const suggested = normalizeSessionCode(next);
                  if (suggested) setDisplayCode(suggested);
                }
              }}
              placeholder="Ex. Alimentation Maison"
              required
              className="min-h-[42px] w-full rounded-lg border border-[#cbd9ce] bg-[#f8fbf9] px-3 text-sm text-[#14231b] placeholder:text-[#74877c] focus:border-[#075b35] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#075b35]/15"
            />
          </div>

          <div>
            <label
              htmlFor="new-session-code"
              className="mb-1.5 block text-xs font-semibold text-[#33483c]"
            >
              Numéro de session
            </label>
            <input
              id="new-session-code"
              type="text"
              maxLength={64}
              value={displayCode}
              onChange={(e) => setDisplayCode(e.target.value)}
              placeholder="Ex. Alimentation-maison"
              required
              className="min-h-[42px] w-full rounded-lg border border-[#cbd9ce] bg-[#f8fbf9] px-3 text-sm text-[#14231b] placeholder:text-[#74877c] focus:border-[#075b35] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#075b35]/15"
            />
            {displayCode.trim() && (
              <p className="mt-1 text-[11px] text-[#64786c]">
                Identifiant reconnu : <span className="font-mono font-medium">{normalizedPreview || '—'}</span>
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="new-session-key"
              className="mb-1.5 block text-xs font-semibold text-[#33483c]"
            >
              Clé de sécurité
            </label>
            <div className="flex gap-2">
              <input
                id="new-session-key"
                type="text"
                maxLength={64}
                value={securityKey}
                onChange={(e) => setSecurityKey(e.target.value)}
                placeholder="Ex. K7P9-24XQ-M3R8"
                required
                className="min-h-[42px] flex-1 rounded-lg border border-[#cbd9ce] bg-[#f8fbf9] px-3 font-mono text-sm tracking-wide text-[#14231b] focus:border-[#075b35] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#075b35]/15"
              />
              <button
                type="button"
                onClick={() => setSecurityKey(generateSecurityKey())}
                className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-lg border border-[#cbd9ce] bg-white px-3 text-xs font-semibold text-[#33483c] hover:bg-[#f4f7f4] cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Générer
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="new-session-products"
              className="mb-1.5 block text-xs font-semibold text-[#33483c]"
            >
              Articles de départ
            </label>
            <select
              id="new-session-products"
              value={copyFromStoreId}
              onChange={(e) => setCopyFromStoreId(e.target.value)}
              className="min-h-[42px] w-full rounded-lg border border-[#cbd9ce] bg-[#f8fbf9] px-3 text-sm text-[#14231b] focus:border-[#075b35] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#075b35]/15"
            >
              <option value="default">Liste par défaut (15 articles)</option>
              {ownerStores.map((s) => (
                <option key={s.id} value={s.id}>
                  Copier depuis « {s.name} » ({s.products.length} articles)
                </option>
              ))}
            </select>
          </div>

          {/* Optional validity period */}
          <div className="md:col-span-2 grid grid-cols-1 gap-3 rounded-xl border border-[#e3eee6] bg-[#f6faf7] p-3.5 sm:grid-cols-3 sm:items-end">
            <div>
              <label
                htmlFor="new-session-valid-from"
                className="mb-1.5 block text-xs font-semibold text-[#33483c]"
              >
                Début de validité <span className="font-normal text-[#6e8276]">(optionnel)</span>
              </label>
              <input
                id="new-session-valid-from"
                type="date"
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-[#cbd9ce] bg-white px-3 text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none focus:ring-2 focus:ring-[#075b35]/15 tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="new-session-valid-until"
                className="mb-1.5 block text-xs font-semibold text-[#33483c]"
              >
                Fin de validité <span className="font-normal text-[#6e8276]">(optionnel)</span>
              </label>
              <input
                id="new-session-valid-until"
                type="date"
                value={validUntil}
                min={validFrom || undefined}
                onChange={(e) => setValidUntil(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-[#cbd9ce] bg-white px-3 text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none focus:ring-2 focus:ring-[#075b35]/15 tabular-nums"
              />
            </div>

            <div className="rounded-lg border border-[#dce8df] bg-white px-3 py-2">
              <p className="text-[11px] font-medium text-[#52655a]">Jours utilisables</p>
              {createDateOrderInvalid ? (
                <p className="text-xs font-semibold text-[#b42318]">
                  Fin avant le début
                </p>
              ) : createUsableDays !== null ? (
                <p className="font-display text-base font-bold text-[#075b35] tabular-nums">
                  {createUsableDays} {createUsableDays > 1 ? 'jours' : 'jour'}
                </p>
              ) : (
                <p className="text-xs font-medium text-[#64786c]">
                  {validFrom || validUntil ? 'Ajoutez les 2 dates pour calculer' : 'Sans limite'}
                </p>
              )}
            </div>
          </div>

          <div className="md:col-span-2 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#33483c]">Autorisations de la session</p>
              <label className="flex items-center gap-2.5 text-sm text-[#33483c] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={canManageProducts}
                  onChange={(e) => setCanManageProducts(e.target.checked)}
                  className="h-4 w-4 rounded border-[#cbd9ce] accent-[#075b35]"
                />
                <span>Modifier les noms des produits et en ajouter</span>
              </label>
              <label className="flex items-center gap-2.5 text-sm text-[#33483c] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={canManageStores}
                  onChange={(e) => setCanManageStores(e.target.checked)}
                  className="h-4 w-4 rounded border-[#cbd9ce] accent-[#075b35]"
                />
                <span>Ajouter et renommer des boutiques</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 self-start rounded-lg bg-[#075b35] px-5 text-sm font-semibold text-white hover:bg-[#064b2d] disabled:opacity-60 cursor-pointer whitespace-nowrap lg:self-end"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {creating ? 'Création…' : 'Créer la session'}
            </button>
          </div>
        </form>

        {formError && (
          <p role="alert" className="mt-3 text-xs font-medium text-[#b42318]">
            {formError}
          </p>
        )}
        {formSuccess && (
          <p role="status" className="mt-3 text-xs font-medium text-[#075b35]">
            {formSuccess}
          </p>
        )}
      </section>

      {/* Existing sessions list */}
      <section className="rounded-2xl border border-[#dce8df] bg-white p-4 sm:p-6">
        <div className="flex flex-col gap-3 border-b border-[#e8f0ea] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-xl font-bold text-[#14231b]">
              Sessions enregistrées
            </h2>
            <p className="mt-0.5 text-sm text-[#52655a]">
              Ouvrez n’importe quelle session pour suivre les ventes en temps réel, modifier la clé ou suspendre l’accès.
            </p>
          </div>
        </div>

        <div className="relative mt-4">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667a6e]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher une session par nom ou numéro…"
            className="min-h-[42px] w-full rounded-lg border border-[#dce8df] bg-[#f8fbf9] pl-9 pr-3 text-sm text-[#14231b] placeholder:text-[#6e8276] focus:border-[#075b35] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#075b35]/15"
          />
        </div>

        {filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center">
            <KeyRound className="h-7 w-7 text-[#94a89c]" aria-hidden="true" />
            <p className="text-sm font-medium text-[#4e6156]">
              {sessions.length === 0
                ? 'Aucune session créée pour le moment.'
                : 'Aucune session ne correspond à votre recherche.'}
            </p>
          </div>
        ) : (
          <div className="mt-4 divide-y divide-[#edf3ee]">
            {filtered.map((session) => {
              const revealed = Boolean(revealedIds[session.id]);
              const isCopied = copiedId === session.id;
              const isBusy = busyId === session.id;
              const isEditing = editingId === session.id;
              const isEditingValidity = editingValidityId === session.id;
              const isOpen = activeSessionId === session.id;
              const validity = getSessionValidityInfo(session.validFrom, session.validUntil);

              return (
                <div key={session.id} className="py-4 space-y-3">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <p className="text-base font-bold text-[#14231b]">{session.label}</p>
                        <span
                          className={`text-xs font-semibold ${
                            session.active ? 'text-[#075b35]' : 'text-[#74877c]'
                          }`}
                        >
                          {session.active ? '● Active' : '○ Désactivée'}
                        </span>
                        {validity.state === 'expired' && (
                          <span className="rounded-md bg-[#fff0ee] px-2 py-0.5 text-[11px] font-semibold text-[#b42318]">
                            Expirée
                          </span>
                        )}
                        {validity.isExpiringSoon && (
                          <span className="rounded-md bg-[#fff8e6] px-2 py-0.5 text-[11px] font-semibold text-[#8a5a00]">
                            Fin proche (≤ 7 j)
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#52655a]">
                        <span>
                          Numéro :{' '}
                          <span className="font-mono font-semibold text-[#14231b]">
                            {session.displayCode}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          Clé :{' '}
                          <span className="font-mono font-semibold text-[#14231b]">
                            {revealed ? session.securityKey : '••••••••••'}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedIds((prev) => ({...prev, [session.id]: !prev[session.id]}))
                            }
                            aria-label={revealed ? 'Masquer la clé' : 'Afficher la clé'}
                            className="rounded p-1 text-[#52655a] hover:bg-[#edf3ee] cursor-pointer"
                          >
                            {revealed ? (
                              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </span>
                      </div>

                      {/* Owner-only validity summary */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-[#4e6156]">
                          <CalendarClock className="h-3.5 w-3.5 text-[#075b35]" aria-hidden="true" />
                          <span>{validity.periodLabel}</span>
                        </span>
                        {validity.totalDays !== null && (
                          <span className="font-semibold text-[#14231b] tabular-nums">
                            {validity.totalDays} {validity.totalDays > 1 ? 'jours' : 'jour'} utilisables
                          </span>
                        )}
                        {validity.hasPeriod && (
                          <span
                            className={`font-medium tabular-nums ${
                              validity.state === 'expired'
                                ? 'text-[#b42318]'
                                : validity.isExpiringSoon
                                  ? 'text-[#8a5a00]'
                                  : validity.state === 'upcoming'
                                    ? 'text-[#52655a]'
                                    : 'text-[#075b35]'
                            }`}
                          >
                            · {validity.statusLabel}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col gap-1.5 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs text-[#4e6156] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            disabled={isBusy}
                            checked={session.canManageProducts}
                            onChange={(e) => {
                              const next = e.target.checked;
                              setBusyId(session.id);
                              void onToggleManageProducts(session, next).finally(() =>
                                setBusyId(null)
                              );
                            }}
                            className="h-3.5 w-3.5 rounded border-[#cbd9ce] accent-[#075b35]"
                          />
                          <span>Modifier les noms des produits et en ajouter</span>
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs text-[#4e6156] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            disabled={isBusy}
                            checked={session.canManageStores}
                            onChange={(e) => {
                              const next = e.target.checked;
                              setBusyId(session.id);
                              void onToggleManageStores(session, next).finally(() =>
                                setBusyId(null)
                              );
                            }}
                            className="h-3.5 w-3.5 rounded border-[#cbd9ce] accent-[#075b35]"
                          />
                          <span>Ajouter et renommer des boutiques</span>
                        </label>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenSession(session)}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                          isOpen
                            ? 'bg-[#eaf6ef] text-[#075b35]'
                            : 'bg-[#075b35] text-white hover:bg-[#064b2d]'
                        }`}
                      >
                        <span>{isOpen ? 'Session ouverte' : 'Ouvrir'}</span>
                        {!isOpen && <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleCopyCredentials(session)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#dce8df] bg-white px-3 text-xs font-medium text-[#33483c] hover:bg-[#f4f7f4] cursor-pointer whitespace-nowrap"
                      >
                        {isCopied ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#075b35]" aria-hidden="true" />
                            <span>Copié</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Copier</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          isEditingValidity ? setEditingValidityId(null) : startEditValidity(session)
                        }
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#dce8df] bg-white px-3 text-xs font-medium text-[#33483c] hover:bg-[#f4f7f4] cursor-pointer whitespace-nowrap"
                      >
                        <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isEditingValidity ? 'Annuler' : 'Période'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setEditingValidityId(null);
                          if (isEditing) setEditingId(null);
                          else startEdit(session);
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#dce8df] bg-white px-3 text-xs font-medium text-[#33483c] hover:bg-[#f4f7f4] cursor-pointer whitespace-nowrap"
                      >
                        <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isEditing ? 'Annuler' : 'Modifier clé'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setBusyId(session.id);
                          void onToggleActive(session, !session.active).finally(() =>
                            setBusyId(null)
                          );
                        }}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                          session.active
                            ? 'border-[#f5d08a] bg-[#fff8e6] text-[#6e4700] hover:bg-[#ffefc9]'
                            : 'border-[#b9dec8] bg-[#eaf6ef] text-[#075b35] hover:bg-[#daf0e2]'
                        }`}
                      >
                        <Power className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{session.active ? 'Désactiver' : 'Réactiver'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setPendingDelete(session)}
                        aria-label={`Supprimer la session ${session.label}`}
                        className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-[#f4c7c3] bg-[#fff0ee] text-[#b42318] hover:bg-[#fee2de] cursor-pointer disabled:opacity-60"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Inline edit validity period panel */}
                  {isEditingValidity && (
                    <div className="rounded-xl border border-[#dce8df] bg-[#f8fbf9] p-4 space-y-3">
                      <p className="text-xs font-medium text-[#4e6156]">
                        Définissez la période valide de cette session. Seul vous pouvez modifier ces dates ; l’utilisateur ne les voit que dans son menu en haut à droite et reçoit une notification 7 jours avant la fin.
                      </p>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#33483c]">
                            Date de début
                          </label>
                          <input
                            type="date"
                            value={editValidFrom}
                            onChange={(e) => setEditValidFrom(e.target.value)}
                            className="min-h-[40px] w-full rounded-lg border border-[#cbd9ce] bg-white px-3 text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#33483c]">
                            Date de fin
                          </label>
                          <input
                            type="date"
                            value={editValidUntil}
                            min={editValidFrom || undefined}
                            onChange={(e) => setEditValidUntil(e.target.value)}
                            className="min-h-[40px] w-full rounded-lg border border-[#cbd9ce] bg-white px-3 text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none tabular-nums"
                          />
                        </div>
                        <div className="rounded-lg border border-[#dce8df] bg-white px-3 py-2">
                          <p className="text-[11px] font-medium text-[#52655a]">Jours utilisables</p>
                          {editDateOrderInvalid ? (
                            <p className="text-xs font-semibold text-[#b42318]">
                              Fin avant le début
                            </p>
                          ) : editUsableDays !== null ? (
                            <p className="font-display text-base font-bold text-[#075b35] tabular-nums">
                              {editUsableDays} {editUsableDays > 1 ? 'jours' : 'jour'}
                            </p>
                          ) : (
                            <p className="text-xs font-medium text-[#64786c]">
                              {editValidFrom || editValidUntil ? '2 dates requises' : 'Sans limite'}
                            </p>
                          )}
                        </div>
                      </div>
                      {editValidityError && (
                        <p role="alert" className="text-xs font-medium text-[#b42318]">
                          {editValidityError}
                        </p>
                      )}
                      <div className="flex flex-wrap justify-between gap-2">
                        <button
                          type="button"
                          disabled={isBusy || (!session.validFrom && !session.validUntil)}
                          onClick={() => void handleSaveValidity(session, undefined, undefined)}
                          className="min-h-[38px] rounded-lg border border-[#f4c7c3] bg-[#fff0ee] px-3 text-xs font-medium text-[#b42318] hover:bg-[#fee2de] disabled:opacity-40 cursor-pointer"
                        >
                          Retirer la période
                        </button>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingValidityId(null)}
                            className="min-h-[38px] rounded-lg border border-[#dce8df] bg-white px-3.5 text-xs font-medium text-[#4e6156] hover:bg-[#f4f7f4] cursor-pointer"
                          >
                            Annuler
                          </button>
                          <button
                            type="button"
                            disabled={isBusy || editDateOrderInvalid}
                            onClick={() =>
                              void handleSaveValidity(session, editValidFrom, editValidUntil)
                            }
                            className="min-h-[38px] rounded-lg bg-[#075b35] px-4 text-xs font-semibold text-white hover:bg-[#064b2d] disabled:opacity-60 cursor-pointer"
                          >
                            {isBusy ? 'Enregistrement…' : 'Enregistrer'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Inline rotate/edit credentials panel */}
                  {isEditing && (
                    <div className="rounded-xl border border-[#dce8df] bg-[#f8fbf9] p-4 space-y-3">
                      <p className="text-xs font-medium text-[#4e6156]">
                        Si vous changez le numéro ou la clé, l’ancien accès est immédiatement désactivé et toutes les ventes sont conservées automatiquement.
                      </p>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <input
                          type="text"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          placeholder="Nom"
                          className="min-h-[40px] rounded-lg border border-[#cbd9ce] bg-white px-3 text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editCode}
                          onChange={(e) => setEditCode(e.target.value)}
                          placeholder="Numéro de session"
                          className="min-h-[40px] rounded-lg border border-[#cbd9ce] bg-white px-3 text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none"
                        />
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={editKey}
                            onChange={(e) => setEditKey(e.target.value)}
                            placeholder="Nouvelle clé"
                            className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-[#cbd9ce] bg-white px-3 font-mono text-sm text-[#14231b] focus:border-[#075b35] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setEditKey(generateSecurityKey())}
                            aria-label="Générer une nouvelle clé"
                            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[#cbd9ce] bg-white text-[#33483c] hover:bg-[#f4f7f4] cursor-pointer"
                          >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      {editError && (
                        <p role="alert" className="text-xs font-medium text-[#b42318]">
                          {editError}
                        </p>
                      )}
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="min-h-[38px] rounded-lg border border-[#dce8df] bg-white px-3.5 text-xs font-medium text-[#4e6156] hover:bg-[#f4f7f4] cursor-pointer"
                        >
                          Annuler
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveEdit(session)}
                          className="min-h-[38px] rounded-lg bg-[#075b35] px-4 text-xs font-semibold text-white hover:bg-[#064b2d] disabled:opacity-60 cursor-pointer"
                        >
                          {isBusy ? 'Mise à jour…' : 'Enregistrer'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title="Supprimer cette session ?"
        description={
          pendingDelete
            ? `La session « ${pendingDelete.label} » (${pendingDelete.displayCode}) et toutes ses ventes associées seront définitivement supprimées.`
            : ''
        }
        confirmLabel="Supprimer"
        destructive
        onClose={() => setPendingDelete(null)}
        onConfirm={() => {
          if (!pendingDelete) return;
          const target = pendingDelete;
          setPendingDelete(null);
          setBusyId(target.id);
          void onDeleteSession(target).finally(() => setBusyId(null));
        }}
      />
    </div>
  );
}
