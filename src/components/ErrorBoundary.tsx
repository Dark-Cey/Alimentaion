import {Component, type ErrorInfo, type ReactNode} from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Une erreur inattendue est survenue.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'Une erreur de synchronisation ou d’affichage est survenue.';
      try {
        const parsed = JSON.parse(this.state.message) as {error?: string};
        if (parsed?.error?.includes('Quota exceeded')) {
          friendly =
            'Le quota quotidien Firebase a été atteint. Il sera réinitialisé automatiquement demain.';
        } else if (parsed?.error?.includes('permission') || parsed?.error?.includes('PERMISSION')) {
          friendly =
            'Accès refusé par les règles de sécurité Firebase. Vérifiez votre connexion Google et réessayez.';
        }
      } catch {
        // Keep generic friendly message
      }

      return (
        <div className="flex min-h-screen items-center justify-center bg-[#f4f7f4] p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#dce8df] bg-white p-6 text-center shadow-sm">
            <img
              src="/pwa-192x192.png"
              alt="Alimentation"
              className="mx-auto mb-4 h-12 w-12 rounded-full"
            />
            <h1 className="font-display text-xl font-bold text-[#14231b]">
              Impossible d’afficher la page
            </h1>
            <p className="mt-2 text-sm text-[#4e6156]">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex min-h-[42px] items-center justify-center rounded-lg bg-[#075b35] px-5 text-sm font-medium text-white hover:bg-[#064b2d] cursor-pointer"
            >
              Recharger l’application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
