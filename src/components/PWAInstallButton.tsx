import {Download, Share, PlusSquare, MonitorSmartphone, X} from 'lucide-react';
import {useState} from 'react';
import {usePWAInstall} from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setGuideOpen(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#075b35] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#064b2d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#075b35] whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">{isIOS ? 'Installer sur iOS' : 'Installer l’app'}</span>
        <span className="sm:hidden">Installer</span>
      </button>

      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
          onClick={() => setGuideOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-2xl border border-[#dce8df] bg-white p-6 shadow-xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2 id="install-guide-title" className="font-display text-xl font-bold text-[#14231b]">
                  {isIOS ? 'Installer sur iPhone ou iPad' : 'Installer Alimentation'}
                </h2>
                <p className="mt-1 text-sm text-[#4e6156]">
                  Ajoutez Alimentation à votre écran d’accueil pour saisir vos recettes même hors ligne.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#4e6156] transition-colors hover:bg-[#eaf6ef] hover:text-[#14231b] cursor-pointer"
                aria-label="Fermer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-4 border-t border-[#dce8df] pt-4 text-sm text-[#1f3328]">
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eaf6ef] text-[#075b35]">
                    <Share className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span>
                    <strong className="font-semibold">1. Appuyez sur Partager</strong> dans la barre de Safari.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eaf6ef] text-[#075b35]">
                    <PlusSquare className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span>
                    <strong className="font-semibold">2. Choisissez Sur l’écran d’accueil</strong> puis validez avec Ajouter.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-4 border-t border-[#dce8df] pt-4 text-sm text-[#1f3328]">
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eaf6ef] text-[#075b35]">
                    <MonitorSmartphone className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span>
                    <strong className="font-semibold">Chrome / Edge (Android ou ordinateur)</strong> : cliquez sur l’icône d’installation dans la barre d’adresse ou dans le menu du navigateur.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eaf6ef] text-[#075b35]">
                    <Share className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span>
                    <strong className="font-semibold">Safari (iPhone, iPad ou Mac)</strong> : appuyez sur Partager puis Sur l’écran d’accueil.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setGuideOpen(false)}
              className="mt-6 flex min-h-[44px] w-full items-center justify-center rounded-lg bg-[#075b35] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#064b2d] cursor-pointer"
            >
              Fermer
            </button>
          </div>
        </div>
      )}
    </>
  );
}
