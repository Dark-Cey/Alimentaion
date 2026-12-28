const OWNER_NAME = 'Lys Sarcey';
const ALLOWED_FRAME_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\.0\.0\.1$/,
  /\.run\.app$/i,
  /\.google\.com$/i,
  /\.googleusercontent\.com$/i,
  /^alimentaion\.onrender\.com$/i,
  /\.onrender\.com$/i,
  /\.vercel\.app$/i,
  /\.pages\.dev$/i,
];

function isAllowedReferrerHost(referrer: string): boolean {
  if (!referrer) return true;
  try {
    const host = new URL(referrer).hostname;
    return ALLOWED_FRAME_HOST_PATTERNS.some((pattern) => pattern.test(host));
  } catch {
    return true;
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(target.isContentEditable || target.closest('input, textarea, select, [contenteditable="true"]'));
}

function mountCloneTrapBanner(): void {
  if (document.getElementById('alimentation-integrity-guard')) return;
  const overlay = document.createElement('div');
  overlay.id = 'alimentation-integrity-guard';
  overlay.setAttribute('role', 'alert');
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:#075b35;color:#ffffff;padding:24px;text-align:center;font-family:system-ui,-apple-system,sans-serif;';

  const card = document.createElement('div');
  card.style.cssText =
    'max-width:440px;background:#ffffff;color:#14231b;border-radius:16px;padding:28px;box-shadow:0 20px 50px rgba(0,0,0,0.3);';

  const heading = document.createElement('h1');
  heading.textContent = 'Intégration non autorisée';
  heading.style.cssText = 'margin:0 0 10px;font-size:20px;font-weight:700;color:#b42318;';

  const message = document.createElement('p');
  message.textContent = `Cette application officielle « Alimentation » appartient à ${OWNER_NAME}. Son intégration ou sa copie sur un site tiers n’est pas autorisée.`;
  message.style.cssText = 'margin:0;font-size:14px;line-height:1.5;color:#4e6156;';

  card.appendChild(heading);
  card.appendChild(message);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
}

/**
 * Installs non-destructive anti-copy deterrents, ownership watermarks,
 * console warning banner, and unauthorized iframe clone detection.
 */
export function initAppProtection(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // Ownership watermark on root element & read-only integrity marker
  document.documentElement.dataset.owner = OWNER_NAME;
  document.documentElement.dataset.app = 'Alimentation';

  try {
    Object.defineProperty(window, '__ALIMENTATION_OWNERSHIP__', {
      value: Object.freeze({
        app: 'Alimentation',
        owner: OWNER_NAME,
        notice: 'Application propriétaire — toute copie ou redistribution non autorisée est interdite.',
      }),
      writable: false,
      configurable: false,
      enumerable: false,
    });
  } catch {
    // Already defined
  }

  // Detect unauthorized third-party iframe embedding (safe for AI Studio & official hosts)
  try {
    if (window.self !== window.top && !isAllowedReferrerHost(document.referrer)) {
      mountCloneTrapBanner();
      return;
    }
  } catch {
    // Cross-origin frame access denied — rely on referrer check above
    if (!isAllowedReferrerHost(document.referrer)) {
      mountCloneTrapBanner();
      return;
    }
  }

  // Drag protection on images & icons everywhere
  document.addEventListener('dragstart', (event) => {
    if (event.target instanceof HTMLImageElement) {
      event.preventDefault();
    }
  });

  // Production-only anti-copy & casual inspect deterrents
  if (!import.meta.env.PROD) return;

  // Console deterrence banner
  try {
    console.log(
      '%cARRÊT !',
      'color:#b42318;font-size:32px;font-weight:800;'
    );
    console.log(
      `%cCette application « Alimentation » a été développée par ${OWNER_NAME}.\nToute copie, extraction ou reproduction non autorisée est interdite.`,
      'color:#14231b;font-size:13px;font-weight:600;'
    );
  } catch {
    // Ignore console restrictions
  }

  // Disable context menu outside editable inputs (preserves copy/paste in forms)
  document.addEventListener('contextmenu', (event) => {
    if (!isEditableTarget(event.target)) {
      event.preventDefault();
    }
  });

  // Block casual source/save/devtools shortcuts while keeping normal editing & print intact
  document.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    const ctrlOrMeta = event.ctrlKey || event.metaKey;

    if (key === 'f12') {
      event.preventDefault();
      return;
    }

    if (ctrlOrMeta && event.shiftKey && (key === 'i' || key === 'j' || key === 'c')) {
      event.preventDefault();
      return;
    }

    // View source (Ctrl+U) & Save page (Ctrl+S)
    if (ctrlOrMeta && !event.shiftKey && (key === 'u' || key === 's')) {
      event.preventDefault();
    }
  });
}
