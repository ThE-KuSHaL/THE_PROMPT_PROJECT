import React, { useEffect, useState } from 'react';
import { MarkdownView } from '../utils/markdown';

interface DocsModalProps {
  open: boolean;
  onClose: () => void;
}

export const DocsModal: React.FC<DocsModalProps> = ({ open, onClose }) => {
  const [readme, setReadme] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    window.forgeApi
      .getReadme()
      .then((content) => setReadme(content))
      .catch(() => setReadme('# Documentation\n\nUnable to read README.md from disk.'))
      .finally(() => setLoading(false));

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="UI Prompt Forge Documentation"
    >
      <div
        className="flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#1F2937] bg-[#0E141D] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#1F2937] bg-[#121821] px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              UI Prompt Forge Documentation (README.md)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[#1F2937] bg-[#0B0F14] px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white"
          >
            Close (Esc)
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-400">Loading README.md...</div>
          ) : (
            <MarkdownView content={readme} />
          )}
        </div>
      </div>
    </div>
  );
};
