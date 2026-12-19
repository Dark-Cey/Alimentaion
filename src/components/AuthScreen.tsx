import {signInWithPopup} from 'firebase/auth';
import {
  AlertCircle,
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogIn,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import {useEffect, useState, type FormEvent} from 'react';
import {auth, googleProvider} from '../firebase';
import {verifySessionCredentials} from '../services/sessionService';
import type {ActiveSessionAuth} from '../types/alimentation';
import {saveActiveSessionPointer} from '../utils/sessionCrypto';
import {PWAInstallButton} from './PWAInstallButton';

interface AuthScreenProps {
  notice?: string | null;
  onSessionSignedIn: (session: ActiveSessionAuth) => void;
}

const AUTH_GUARD_KEY = 'alimentation_auth_guard_v1';

interface AuthGuardState {
  fails: number;
  lockUntil: number;
}

function readAuthGuard(): AuthGuardState {
  try {
    const raw = window.localStorage.getItem(AUTH_GUARD_KEY);
    if (!raw) return {fails: 0, lockUntil: 0};
    const parsed = JSON.parse(raw) as Partial<AuthGuardState>;
    return {
      fails: typeof parsed.fails === 'number' && parsed.fails >= 0 ? Math.floor(parsed.fails) : 0,
      lockUntil: typeof parsed.lockUntil === 'number' && parsed.lockUntil >= 0 ? parsed.lockUntil : 0,
    };
  } catch {
    return {fails: 0, lockUntil: 0};
  }
}

function writeAuthGuard(state: AuthGuardState): void {
  try {
    window.localStorage.setItem(AUTH_GUARD_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function getCooldownSeconds(fails: number): number {
  if (fails < 3) return 0;
  if (fails === 3) return 5;
  if (fails === 4) return 15;
  if (fails === 5) return 30;
  if (fails === 6) return 60;
  return 120;
}

export function AuthScreen({notice, onSessionSignedIn}: AuthScreenProps) {
  const [sessionCode, setSessionCode] = useState('');
  const [securityKey, setSecurityKey] = useState('');
  const [honeypot, setHoneypot] = useState(''); // Invisible trap field for automated bots
  const [showKey, setShowKey] = useState(false);
  const [rememberDevice, setRememberDevice] = useState(true);
  const [loadingSession, setLoadingSession] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cooldownLeft, setCooldownLeft] = useState(() => {
    const guard = readAuthGuard();
    return Math.max(0, Math.ceil((guard.lockUntil - Date.now()) / 1000));
  });

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const timer = window.setInterval(() => {
      const guard = readAuthGuard();
      const left = Math.max(0, Math.ceil((guard.lockUntil - Date.now()) / 1000));
      setCooldownLeft(left);
    }, 500);
    return () => window.clearInterval(timer);
  }, [cooldownLeft]);

  const isBusy = loadingSession || loadingGoogle || cooldownLeft > 0;

  const registerFailedAttempt = () => {
    const current = readAuthGuard();
    const nextFails = current.fails + 1;
    const waitSec = getCooldownSeconds(nextFails);
    const lockUntil = waitSec > 0 ? Date.now() + waitSec * 1000 : 0;
    writeAuthGuard({fails: nextFails, lockUntil});
    if (waitSec > 0) setCooldownLeft(waitSec);
  };

  const resetAuthGuard = () => {
    writeAuthGuard({fails: 0, lockUntil: 0});
    setCooldownLeft(0);
  };

  const handleSessionLogin = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (cooldownLeft > 0) {
      setErrorMsg(`Trop de tentatives. Veuillez patienter ${cooldownLeft} secondes.`);
      return;
    }

    // Honeypot trap: automated bots fill hidden inputs; reject silently without hitting server
    if (honeypot.trim().length > 0) {
      setLoadingSession(true);
      await new Promise((resolve) => window.setTimeout(resolve, 1400));
      registerFailedAttempt();
      setLoadingSession(false);
      setErrorMsg('Identifiants invalides. Vérifiez votre saisie.');
      return;
    }

    if (!sessionCode.trim()) {
      setErrorMsg('Entrez le numéro de session fourni par le propriétaire.');
      return;
    }
    if (!securityKey.trim()) {
      setErrorMsg('Entrez la clé de sécurité fournie par le propriétaire.');
      return;
    }

    setLoadingSession(true);
    try {
      const verified = await verifySessionCredentials(sessionCode, securityKey);
      resetAuthGuard();
      if (rememberDevice) {
        saveActiveSessionPointer({
          accessHash: verified.accessHash,
          sessionCode: verified.sessionCode,
          label: verified.label,
        });
      }
      onSessionSignedIn(verified);
    } catch (err) {
      registerFailedAttempt();
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Impossible de vérifier cette session. Vérifiez votre connexion internet.';
      setErrorMsg(msg);
    } finally {
      setLoadingSession(false);
    }
  };

  const handleOwnerGoogleSignIn = async () => {
    setErrorMsg(null);
    setLoadingGoogle(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as {code?: string})?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setErrorMsg('Fenêtre de connexion fermée avant la fin. Réessayez.');
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg('Le navigateur a bloqué la fenêtre Google. Autorisez les pop-ups puis réessayez.');
      } else if (code === 'auth/unauthorized-domain') {
        setErrorMsg('La connexion Google n’est pas encore autorisée sur cette adresse.');
      } else {
        setErrorMsg('Connexion propriétaire impossible pour le moment. Vérifiez votre connexion internet.');
      }
    } finally {
      setLoadingGoogle(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#f4f7f4] text-[#14231b]">
      {/* Compact top bar with install button */}
      <header className="flex h-16 items-center justify-between px-5 sm:px-8">
        <div className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-[#075b35]">
          <img src="/pwa-192x192.png" alt="Alimentation" className="h-8 w-8 rounded-full" />
          <span>Alimentation</span>
        </div>
        <PWAInstallButton />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 pb-12 pt-4">
        <div className="grid w-full max-w-4xl overflow-hidden rounded-3xl border border-[#dce8df] bg-white shadow-sm md:grid-cols-12">
          {/* Left brand panel */}
          <div className="flex flex-col justify-between bg-gradient-to-br from-[#064b2d] to-[#0b7a4b] p-7 text-white md:col-span-5 md:p-9">
            <div>
              <img
                src="/pwa-192x192.png"
                alt="Logo Alimentation"
                className="mb-6 h-14 w-14 rounded-full border-2 border-white/25 shadow-sm"
              />
              <h1 className="font-display text-3xl font-bold leading-tight tracking-tight">
                Suivez les recettes de vos boutiques partout.
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-[#d9f0e2]">
                Saisie journalière en FCFA, articles simples et composés, bilans hebdomadaires et export PDF — synchronisés en temps réel.
              </p>
            </div>

            <ul className="mt-8 space-y-3 border-t border-white/15 pt-5 text-sm text-[#e7f6ec]">
              <li className="flex items-center gap-2.5">
                <KeyRound className="h-4 w-4 shrink-0 text-[#9ce0b5]" aria-hidden="true" />
                <span>Accès direct par numéro de session et clé</span>
              </li>
              <li className="flex items-center gap-2.5">
                <Cloud className="h-4 w-4 shrink-0 text-[#9ce0b5]" aria-hidden="true" />
                <span>Synchronisation temps réel multi-appareils</span>
              </li>
              <li className="flex items-center gap-2.5">
                <Lock className="h-4 w-4 shrink-0 text-[#9ce0b5]" aria-hidden="true" />
                <span>Accès contrôlé et révocable par le propriétaire</span>
              </li>
              <li className="flex items-center gap-2.5">
                <Smartphone className="h-4 w-4 shrink-0 text-[#9ce0b5]" aria-hidden="true" />
                <span>Application installable sur téléphone et PC</span>
              </li>
            </ul>
          </div>

          {/* Right session sign-in panel */}
          <div className="flex flex-col justify-center p-6 sm:p-8 md:col-span-7 md:p-9">
            <div>
              <h2 className="font-display text-2xl font-bold text-[#14231b]">
                Connexion à une session
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#52655a]">
                Saisissez les identifiants créés par le propriétaire pour ouvrir votre boutique.
              </p>
            </div>

            {notice && !errorMsg && (
              <div
                role="status"
                className="mt-4 flex items-start gap-2 rounded-lg border border-[#f5d08a] bg-[#fff8e6] px-3.5 py-2.5 text-xs text-[#6e4700]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{notice}</span>
              </div>
            )}

            <form onSubmit={handleSessionLogin} className="mt-6 space-y-4">
              {/* Invisible anti-bot honeypot field */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -left-[9999px] h-0 w-0 overflow-hidden opacity-0"
              >
                <label htmlFor="company-website-trap">Site web</label>
                <input
                  id="company-website-trap"
                  name="company_website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              <div>
                <label
                  htmlFor="session-code-input"
                  className="mb-1.5 block text-xs font-semibold text-[#33483c]"
                >
                  Numéro de session
                </label>
                <input
                  id="session-code-input"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={sessionCode}
                  onChange={(e) => setSessionCode(e.target.value)}
                  placeholder="Ex. Alimentation-maison"
                  required
                  className="min-h-[46px] w-full rounded-xl border border-[#cbd9ce] bg-[#f8fbf9] px-3.5 text-sm text-[#14231b] placeholder:text-[#74877c] focus:border-[#075b35] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#075b35]/15"
                />
              </div>

              <div>
                <label
                  htmlFor="security-key-input"
                  className="mb-1.5 block text-xs font-semibold text-[#33483c]"
                >
                  Clé de sécurité
                </label>
                <div className="relative">
                  <input
                    id="security-key-input"
                    type={showKey ? 'text' : 'password'}
                    autoComplete="current-password"
                    spellCheck={false}
                    value={securityKey}
                    onChange={(e) => setSecurityKey(e.target.value)}
                    placeholder="Entrez la clé de sécurité"
                    required
                    className="min-h-[46px] w-full rounded-xl border border-[#cbd9ce] bg-[#f8fbf9] pl-3.5 pr-11 font-mono text-sm tracking-wide text-[#14231b] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#74877c] focus:border-[#075b35] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#075b35]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    aria-label={showKey ? 'Masquer la clé' : 'Afficher la clé'}
                    className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#52655a] hover:bg-[#e8f0ea] cursor-pointer"
                  >
                    {showKey ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs text-[#4e6156] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="h-4 w-4 rounded border-[#cbd9ce] accent-[#075b35]"
                />
                <span>Rester connecté sur cet appareil</span>
              </label>

              <button
                type="submit"
                disabled={isBusy}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#075b35] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#064b2d] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#075b35] cursor-pointer"
              >
                <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {loadingSession
                    ? 'Vérification…'
                    : cooldownLeft > 0
                      ? `Réessayez dans ${cooldownLeft}s`
                      : 'Accéder à la session'}
                </span>
              </button>
            </form>

            {errorMsg && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-lg border border-[#f4c7c3] bg-[#fff0ee] px-3.5 py-2.5 text-xs text-[#b42318]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Quiet owner-only Google sign-in */}
            <div className="mt-7 border-t border-[#e8f0ea] pt-5">
              <p className="mb-3 flex items-center gap-1.5 text-xs font-medium text-[#5f7267]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#075b35]" aria-hidden="true" />
                <span>Espace propriétaire réservé</span>
              </p>
              <button
                type="button"
                disabled={isBusy}
                onClick={handleOwnerGoogleSignIn}
                className="flex min-h-[42px] w-full items-center justify-center gap-2.5 rounded-xl border border-[#dce8df] bg-white px-4 py-2 text-xs font-semibold text-[#33483c] transition-colors hover:bg-[#f4f7f4] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#075b35] cursor-pointer"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                <span>{loadingGoogle ? 'Connexion en cours…' : 'Accès propriétaire (Google)'}</span>
              </button>
            </div>
          </div>
        </div>
      </main>
      <footer className="pb-6 pt-2 text-center text-xs text-[#64786c]">
        Application développée par Lys Sarcey
      </footer>
    </div>
  );
}
