import {todayIso} from './storage';

export type SessionValidityState =
  | 'unlimited'
  | 'upcoming'
  | 'active'
  | 'expiring'
  | 'expired';

export interface SessionValidityInfo {
  hasPeriod: boolean;
  validFrom?: string;
  validUntil?: string;
  state: SessionValidityState;
  totalDays: number | null; // inclusive usable days between validFrom and validUntil
  daysRemaining: number | null; // inclusive remaining usable days (0 if expired)
  daysUntilEnd: number | null; // calendar days until validUntil (0 = last day, <0 = expired)
  daysUntilStart: number | null; // calendar days until validFrom (>0 if upcoming)
  isExpiringSoon: boolean; // true when 0 <= daysUntilEnd <= 7 (and not upcoming)
  periodLabel: string;
  statusLabel: string;
}

const DATE_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

function toUtcMidnightMs(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

export function isValidIsoDate(value?: string | null): value is string {
  return typeof value === 'string' && DATE_ISO_RE.test(value);
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  return Math.round((toUtcMidnightMs(toIso) - toUtcMidnightMs(fromIso)) / 86_400_000);
}

export function formatShortDateFr(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
  return dt.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function computeUsableDays(validFrom?: string, validUntil?: string): number | null {
  if (!isValidIsoDate(validFrom) || !isValidIsoDate(validUntil)) return null;
  if (validUntil < validFrom) return null;
  return diffDaysIso(validFrom, validUntil) + 1;
}

export function getSessionValidityInfo(
  validFrom?: string,
  validUntil?: string,
  referenceIso: string = todayIso()
): SessionValidityInfo {
  const from = isValidIsoDate(validFrom) ? validFrom : undefined;
  const until = isValidIsoDate(validUntil) ? validUntil : undefined;

  if (!from && !until) {
    return {
      hasPeriod: false,
      state: 'unlimited',
      totalDays: null,
      daysRemaining: null,
      daysUntilEnd: null,
      daysUntilStart: null,
      isExpiringSoon: false,
      periodLabel: 'Sans limite de durée',
      statusLabel: 'Illimitée',
    };
  }

  const totalDays = from && until && until >= from ? diffDaysIso(from, until) + 1 : null;
  const periodLabel =
    from && until
      ? `Du ${formatShortDateFr(from)} au ${formatShortDateFr(until)}`
      : from
        ? `À partir du ${formatShortDateFr(from)}`
        : `Jusqu’au ${formatShortDateFr(until!)}`;

  // Check not yet started
  if (from && referenceIso < from) {
    const daysUntilStart = diffDaysIso(referenceIso, from);
    const daysUntilEnd = until ? diffDaysIso(referenceIso, until) : null;
    return {
      hasPeriod: true,
      validFrom: from,
      validUntil: until,
      state: 'upcoming',
      totalDays,
      daysRemaining: totalDays,
      daysUntilEnd,
      daysUntilStart,
      isExpiringSoon: false,
      periodLabel,
      statusLabel:
        daysUntilStart === 1 ? 'Débute demain' : `Débute dans ${daysUntilStart} jours`,
    };
  }

  // Check end date
  if (until) {
    const daysUntilEnd = diffDaysIso(referenceIso, until);
    if (daysUntilEnd < 0) {
      const daysAgo = Math.abs(daysUntilEnd);
      return {
        hasPeriod: true,
        validFrom: from,
        validUntil: until,
        state: 'expired',
        totalDays,
        daysRemaining: 0,
        daysUntilEnd,
        daysUntilStart: 0,
        isExpiringSoon: false,
        periodLabel,
        statusLabel: daysAgo === 1 ? 'Expirée hier' : `Expirée depuis ${daysAgo} jours`,
      };
    }

    const daysRemaining = daysUntilEnd + 1;
    const isExpiringSoon = daysUntilEnd <= 7;
    const statusLabel =
      daysUntilEnd === 0
        ? 'Dernier jour de validité'
        : daysUntilEnd === 1
          ? 'Expire demain (2 j restants)'
          : `${daysRemaining} jours restants`;

    return {
      hasPeriod: true,
      validFrom: from,
      validUntil: until,
      state: isExpiringSoon ? 'expiring' : 'active',
      totalDays,
      daysRemaining,
      daysUntilEnd,
      daysUntilStart: 0,
      isExpiringSoon,
      periodLabel,
      statusLabel,
    };
  }

  return {
    hasPeriod: true,
    validFrom: from,
    state: 'active',
    totalDays: null,
    daysRemaining: null,
    daysUntilEnd: null,
    daysUntilStart: 0,
    isExpiringSoon: false,
    periodLabel,
    statusLabel: 'Active (sans date de fin)',
  };
}

const NOTIFY_STORAGE_PREFIX = 'alimentation_expiry_notified_v1_';

export function hasNotifiedToday(key: string, dateIso: string = todayIso()): boolean {
  try {
    return window.localStorage.getItem(`${NOTIFY_STORAGE_PREFIX}${key}`) === dateIso;
  } catch {
    return false;
  }
}

export function markNotifiedToday(key: string, dateIso: string = todayIso()): void {
  try {
    window.localStorage.setItem(`${NOTIFY_STORAGE_PREFIX}${key}`, dateIso);
  } catch {
    // Ignore storage errors
  }
}

export function tryShowBrowserNotification(title: string, body: string): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;
  try {
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
    });
    return true;
  } catch {
    return false;
  }
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}
