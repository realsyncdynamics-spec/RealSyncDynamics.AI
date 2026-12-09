import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import '../../styles/workspace-layout.css';

/** Native dialog supplies focus trapping, Escape and focus restoration. */
export function WorkspaceSidePanel({ open, onClose, title, children }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className="sync-side-panel" aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="sync-side-panel__surface">
        <header><div><small>SEITEN-OS</small><h2 id={titleId}>{title}</h2></div>
          <button type="button" className="sync-button" aria-label={`${title} schließen`} onClick={onClose}><X size={18} /></button>
        </header>
        <div className="sync-side-panel__body">{children}</div>
      </div>
    </dialog>
  );
}
