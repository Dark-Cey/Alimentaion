import {Download, Upload, CheckCircle2, AlertCircle} from 'lucide-react';
import {useRef, useState, type ChangeEvent} from 'react';
import type {AlimentationData, BackupPayload} from '../types/alimentation';
import {countRecordedDays, normalizeData, todayIso} from '../utils/storage';
import {ConfirmModal} from './ConfirmModal';

interface BackupViewProps {
  data: AlimentationData;
  savedLabel: string;
  userEmail: string | null;
  onExport: () => Promise<AlimentationData>;
  onRestore: (restored: AlimentationData) => Promise<void>;
}

export function BackupView({data, savedLabel, userEmail, onExport, onRestore}: BackupViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState<{type: 'ok' | 'error'; text: string} | null>(null);
  const [pendingRestore, setPendingRestore] = useState<AlimentationData | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [exporting, setExporting] = useState(false);

  const totalProducts = data.stores.reduce((sum, s) => sum + s.products.length, 0);
  const recordedDays = countRecordedDays(data);

  const handleExport = async () => {
    setExporting(true);
    try {
      const fullData = await onExport();
      const payload: BackupPayload = {
        ...fullData,
        app: 'Alimentation',
        exportedAt: new Date().toISOString(),
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sauvegarde-alimentation-${todayIso()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setFeedback({
        type: 'ok',
        text: `Sauvegarde téléchargée (${fullData.stores.length} ${
          fullData.stores.length > 1 ? 'boutiques' : 'boutique'
        }).`,
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'Impossible de préparer la sauvegarde pour le moment.',
      });
    } finally {
      setExporting(false);
    }
  };

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const parsed = JSON.parse(await file.text()) as Partial<BackupPayload>;
      if (parsed?.app !== 'Alimentation' || !Array.isArray(parsed.stores) || parsed.stores.length === 0) {
        throw new Error('Ce fichier JSON ne correspond pas à une sauvegarde Alimentation.');
      }
      setPendingRestore(normalizeData(parsed));
      setFeedback(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Impossible de lire ce fichier JSON.',
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#dce8df] bg-white p-4">
          <p className="text-xs font-medium text-[#52655a]">Boutiques</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#14231b] tabular-nums">
            {data.stores.length}
          </p>
        </div>

        <div className="rounded-xl border border-[#dce8df] bg-white p-4">
          <p className="text-xs font-medium text-[#52655a]">Articles au total</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#14231b] tabular-nums">
            {totalProducts}
          </p>
        </div>

        <div className="rounded-xl border border-[#dce8df] bg-white p-4">
          <p className="text-xs font-medium text-[#52655a]">Journées saisies</p>
          <p className="mt-1 font-display text-2xl font-bold text-[#075b35] tabular-nums">
            {recordedDays}
          </p>
        </div>
      </div>

      <section className="rounded-2xl border border-[#dce8df] bg-white p-5 sm:p-6">
        <h2 className="font-display text-xl font-bold text-[#14231b]">
          Sauvegarde et restauration
        </h2>
        <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#52655a]">
          Un seul fichier JSON contient toutes vos boutiques, vos articles simples et composés, ainsi que toutes vos recettes. Le format est compatible avec vos sauvegardes existantes Alimentation.
        </p>

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExport()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#075b35] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#064b2d] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {exporting ? 'Préparation…' : 'Télécharger la sauvegarde JSON'}
          </button>

          <button
            type="button"
            disabled={restoring}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#eaf6ef] px-4 py-2 text-sm font-medium text-[#075b35] transition-colors hover:bg-[#d8efe2] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {restoring ? 'Importation…' : 'Restaurer une sauvegarde JSON'}
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileSelected}
            className="hidden"
          />
        </div>

        {feedback && (
          <div
            role="status"
            className={`mt-4 flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-sm ${
              feedback.type === 'ok'
                ? 'border-[#b9dec8] bg-[#f4faf6] text-[#075b35]'
                : 'border-[#f4c7c3] bg-[#fff0ee] text-[#b42318]'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <p className="mt-5 border-t border-[#e8f0ea] pt-4 text-xs text-[#52655a]">
          {savedLabel} · Synchronisé avec Firebase{userEmail ? ` (${userEmail})` : ''}.
        </p>
      </section>

      <ConfirmModal
        open={Boolean(pendingRestore)}
        title="Restaurer cette sauvegarde ?"
        description={
          pendingRestore
            ? `Les données de votre compte Firebase seront remplacées par ${pendingRestore.stores.length} ${
                pendingRestore.stores.length > 1 ? 'boutiques' : 'boutique'
              } et ${pendingRestore.stores.reduce((s, st) => s + st.products.length, 0)} articles.`
            : ''
        }
        confirmLabel="Remplacer les données"
        onConfirm={() => {
          if (pendingRestore) {
            setRestoring(true);
            void onRestore(pendingRestore)
              .then(() => {
                setFeedback({
                  type: 'ok',
                  text: 'Sauvegarde restaurée et synchronisée sur votre compte Firebase.',
                });
              })
              .catch(() => {
                setFeedback({
                  type: 'error',
                  text: 'Échec de l’importation vers Firebase. Veuillez réessayer.',
                });
              })
              .finally(() => setRestoring(false));
          }
        }}
        onClose={() => setPendingRestore(null)}
      />
    </div>
  );
}
