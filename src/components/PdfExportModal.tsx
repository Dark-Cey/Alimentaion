import {FileDown, X} from 'lucide-react';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {sanitizePdfFilename} from '../services/pdfService';

interface PdfExportModalProps {
  open: boolean;
  title: string;
  defaultName: string;
  exporting?: boolean;
  onConfirm: (filename: string) => void;
  onClose: () => void;
}

export function PdfExportModal({
  open,
  title,
  defaultName,
  exporting = false,
  onConfirm,
  onClose,
}: PdfExportModalProps) {
  const [name, setName] = useState(defaultName);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setName(defaultName);
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
    }
  }, [open, defaultName]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, exporting, onClose]);

  if (!open) return null;

  const finalFilename = sanitizePdfFilename(name, defaultName);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (exporting) return;
    onConfirm(finalFilename);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-export-modal-title"
      onClick={() => !exporting && onClose()}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-2xl border border-[#dce8df] bg-white p-6 shadow-xl sm:rounded-2xl"
      >
        <div className="mb-3 flex items-start justify-between gap-4">
          <h2 id="pdf-export-modal-title" className="font-display text-lg font-bold text-[#14231b]">
            {title}
          </h2>
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#4e6156] hover:bg-[#eaf6ef] hover:text-[#14231b] disabled:opacity-50 cursor-pointer"
            aria-label="Fermer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label htmlFor="pdf-filename-input" className="mb-1.5 block text-sm font-medium text-[#14231b]">
          Nom du fichier PDF
        </label>
        <div className="flex min-h-[44px] items-center overflow-hidden rounded-lg border border-[#cbd9ce] bg-white focus-within:border-[#075b35] focus-within:ring-2 focus-within:ring-[#075b35]/15">
          <input
            ref={inputRef}
            id="pdf-filename-input"
            type="text"
            value={name}
            disabled={exporting}
            onChange={(e) => setName(e.target.value)}
            placeholder={defaultName}
            maxLength={100}
            className="min-w-0 flex-1 border-0 bg-transparent px-3.5 py-2 text-sm text-[#14231b] placeholder:text-[#6e8276] focus:outline-none disabled:opacity-60"
          />
          <span className="shrink-0 border-l border-[#e3eee6] bg-[#f4f7f4] px-3 py-2.5 font-mono text-xs font-medium text-[#52655a]">
            .pdf
          </span>
        </div>

        <p className="mt-2 truncate text-xs text-[#52655a]">
          Fichier : <span className="font-mono font-medium text-[#14231b]">{finalFilename}</span>
        </p>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            className="min-h-[42px] rounded-lg border border-[#cbd9ce] bg-white px-4 py-2 text-sm font-medium text-[#14231b] transition-colors hover:bg-[#f4f7f4] disabled:opacity-60 cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={exporting}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#075b35] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#064b2d] disabled:opacity-60 cursor-pointer"
          >
            <FileDown className="h-4 w-4" aria-hidden="true" />
            {exporting ? 'Génération…' : 'Télécharger le PDF'}
          </button>
        </div>
      </form>
    </div>
  );
}
